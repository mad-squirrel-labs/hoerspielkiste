import { describe, expect, it } from "vitest";
import { erkenneFotoTyp, MAX_FOTO_BYTES } from "../../src/server/fotos.ts";
import { aufbau } from "./hilfen.ts";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const WEBP = new Uint8Array([...new TextEncoder().encode("RIFF"), 4, 0, 0, 0, ...new TextEncoder().encode("WEBP")]);

describe("Fototyp an den Bytes", () => {
  it("erkennt JPEG, PNG und WebP, sonst nichts", () => {
    expect(erkenneFotoTyp(JPEG)).toBe("image/jpeg");
    expect(erkenneFotoTyp(PNG)).toBe("image/png");
    expect(erkenneFotoTyp(WEBP)).toBe("image/webp");
    expect(erkenneFotoTyp(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeUndefined();
    expect(erkenneFotoTyp(new Uint8Array())).toBeUndefined();
  });
});

describe("Kinderfotos: Hochladen (Elternbereich), Ausliefern, Löschen", () => {
  const hochladen = (t: Awaited<ReturnType<typeof aufbau>>, pfad: string, daten: Uint8Array, typ: string, headers: Record<string, string>) =>
    t.anfrage(pfad, { method: "POST", headers: { "content-type": typ, ...headers }, body: daten });

  it("ohne Foto: keine fotoUrl, GET 404", async () => {
    const t = await aufbau();
    const konf = (await t.anfrage("/api/konfiguration")).json();
    expect(konf.kinder.every((k: Record<string, unknown>) => !("fotoUrl" in k))).toBe(true);
    expect((await t.anfrage("/api/kinder/0/foto")).res.status).toBe(404);
  });

  it("Hochladen nur mit PIN-Sitzung; danach Foto-URL in Konfiguration und Auslieferung mit Typ", async () => {
    const t = await aufbau();
    expect((await hochladen(t, "/api/eltern/foto/0", JPEG, "image/jpeg", {})).res.status).toBe(401);

    const { headers } = await t.elternCookie();
    const ok = await hochladen(t, "/api/eltern/foto/0", JPEG, "image/jpeg", headers);
    expect(ok.res.status).toBe(200);
    expect(ok.json().fotoUrl).toMatch(/^\/api\/kinder\/0\/foto\?v=\d+$/);

    const konf = (await t.anfrage("/api/konfiguration")).json();
    expect(konf.kinder[0].fotoUrl).toBe(ok.json().fotoUrl);
    expect(konf.kinder[1].fotoUrl).toBeUndefined();
    expect((await t.anfrage("/api/kinder")).json().kinder[0].fotoUrl).toBe(ok.json().fotoUrl);

    const foto = await t.app.request(ok.json().fotoUrl);
    expect(foto.status).toBe(200);
    expect(foto.headers.get("content-type")).toBe("image/jpeg");
    expect(foto.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await foto.arrayBuffer())).toEqual(JPEG);
  });

  it("lehnt Nicht-Bilder, falschen Typ, zu große Dateien, fremde Herkunft und unbekannte Kinder ab", async () => {
    const t = await aufbau();
    const { headers } = await t.elternCookie();
    const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>");
    expect((await hochladen(t, "/api/eltern/foto/0", svg, "image/jpeg", headers)).res.status).toBe(400);
    expect((await hochladen(t, "/api/eltern/foto/0", JPEG, "image/svg+xml", headers)).res.status).toBe(400);
    expect((await hochladen(t, "/api/eltern/foto/0", new Uint8Array(), "image/jpeg", headers)).res.status).toBe(400);
    const riesig = new Uint8Array(MAX_FOTO_BYTES + 1);
    riesig.set(JPEG);
    expect((await hochladen(t, "/api/eltern/foto/0", riesig, "image/jpeg", headers)).res.status).toBe(400);
    expect((await hochladen(t, "/api/eltern/foto/0", JPEG, "image/jpeg", { ...headers, origin: "http://fremde.example" })).res.status).toBe(403);
    expect((await hochladen(t, "/api/eltern/foto/7", JPEG, "image/jpeg", headers)).res.status).toBe(404);
    expect((await t.anfrage("/api/kinder/7/foto")).res.status).toBe(404);
    expect((await t.anfrage("/api/kinder/0/foto")).res.status).toBe(404);
  });

  it("ersetzt ein Foto (neue Version) und löscht es wieder", async () => {
    const t = await aufbau();
    const { headers } = await t.elternCookie();
    await hochladen(t, "/api/eltern/foto/1", JPEG, "image/jpeg", headers);
    const zweit = await hochladen(t, "/api/eltern/foto/1", PNG, "image/png", headers);
    const foto = await t.app.request(zweit.json().fotoUrl);
    expect(foto.headers.get("content-type")).toBe("image/png");

    expect((await t.anfrage("/api/eltern/foto/1/loeschen", { method: "POST" })).res.status).toBe(401);
    const weg = await t.anfrage("/api/eltern/foto/1/loeschen", { method: "POST", headers });
    expect(weg.res.status).toBe(200);
    expect(weg.json()).toEqual({ kind: 1 });
    expect((await t.anfrage("/api/kinder/1/foto")).res.status).toBe(404);
    expect((await t.anfrage("/api/konfiguration")).json().kinder[1].fotoUrl).toBeUndefined();
  });

  it("übrige /api-Anfragen bleiben auf kleine Körper begrenzt", async () => {
    const t = await aufbau();
    const gross = "x".repeat(20 * 1024);
    expect((await t.post("/api/eltern/anmelden", { pin: gross })).res.status).toBe(400);
  });
});
