import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ELTERN_COOKIE_NAME } from "../shared/api-typen.ts";
import { erstelleApp } from "./app.ts";
import { MAX_FEHLVERSUCHE } from "./eltern.ts";
import type { Konfiguration } from "./konfiguration.ts";

const fixture = fileURLToPath(new URL("../../tests/fixtures/web", import.meta.url));
const TEST_PIN = "test-pin-4711";
const TEST_TOKEN = "test-token-kind-1";

function konfig(teil: Partial<Konfiguration> = {}): Konfiguration {
  return {
    maUrl: "http://127.0.0.1:8095",
    kinder: [
      { name: "Kind 1", farbe: "#3366CC", maToken: TEST_TOKEN, playerId: "p1", providerInstance: "deezer--a" },
      { name: "Kind 2", farbe: "#CC6633", maToken: TEST_TOKEN, playerId: "p2", providerInstance: "deezer--b" },
    ],
    maxLautstaerke: 60,
    adminPin: TEST_PIN,
    maAdminToken: undefined,
    ...teil,
  };
}

function app(teil: Partial<Konfiguration> = {}, uhr = { t: 1_000_000 }) {
  return erstelleApp({ webVerzeichnis: fixture, version: "0.1.0", konfiguration: konfig(teil), jetzt: () => uhr.t, absender: () => "127.0.0.1" });
}

/** Sitzungs-Cookie aus Set-Cookie als Cookie-Header (Vertrag: HttpOnly-Cookie statt Header). */
function cookieAus(res: Response): { cookie: string } {
  const kopf = res.headers.get("set-cookie") ?? "";
  const wert = new RegExp(`${ELTERN_COOKIE_NAME}=([^;]+)`).exec(kopf)?.[1] ?? "";
  return { cookie: `${ELTERN_COOKIE_NAME}=${wert}` };
}

async function anmelden(a: ReturnType<typeof app>, pin: string) {
  return a.request("/api/eltern/anmelden", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ pin }),
  });
}

describe("GET /api/konfiguration und /api/kinder", () => {
  it("liefert Kinder, Maximum und Fähigkeiten ohne Geheimnisse", async () => {
    const res = await app().request("/api/konfiguration");
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({
      kinder: [
        { id: 0, name: "Kind 1", farbe: "#3366CC" },
        { id: 1, name: "Kind 2", farbe: "#CC6633" },
      ],
      maxLautstaerke: 60,
      favoritenSchreibenVerfuegbar: false,
      abgleichVerfuegbar: false,
      abgleichHinweis: expect.stringContaining("ma_admin_token"),
    });
    expect(text).not.toContain(TEST_TOKEN);
    expect(text).not.toContain(TEST_PIN);
    expect(text).not.toMatch(/deezer--|"p1"/);
  });

  it("meldet den Abgleich mit ma_admin_token als verfügbar", async () => {
    const body = (await (await app({ maAdminToken: "x" }).request("/api/konfiguration")).json()) as Record<string, unknown>;
    expect(body.abgleichVerfuegbar).toBe(true);
    expect(body).not.toHaveProperty("abgleichHinweis");
  });

  it("GET /api/kinder liefert die öffentliche Liste", async () => {
    const body = (await (await app().request("/api/kinder")).json()) as { kinder: unknown[] };
    expect(body.kinder).toHaveLength(2);
  });
});

describe("Elternbereich – PIN und Zugangsschlüssel", () => {
  it("ohne Schlüssel lehnen alle geschützten Endpunkte mit 401 ab", async () => {
    const a = app();
    for (const [methode, pfad] of [
      ["GET", "/api/eltern/status"],
      ["GET", "/api/eltern/diagnose"],
      ["POST", "/api/eltern/abgleich"],
      ["POST", "/api/eltern/not-stopp"],
    ] as const) {
      const res = await a.request(pfad, { method: methode, headers: { cookie: `${ELTERN_COOKIE_NAME}=falsch` } });
      expect(res.status, pfad).toBe(401);
      expect(((await res.json()) as { fehler: { code: string } }).fehler.code).toBe("PIN_ERFORDERLICH");
    }
  });

  it("falsche PIN: 401 PIN_FALSCH, kein Schlüssel", async () => {
    const res = await anmelden(app(), "0000");
    expect(res.status).toBe(401);
    const text = await res.text();
    expect(JSON.parse(text).fehler.code).toBe("PIN_FALSCH");
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("richtige PIN setzt ein HttpOnly-Cookie, das 15 Minuten gilt und Zugriff gewährt", async () => {
    const uhr = { t: 1_000_000 };
    const a = app({}, uhr);
    const res = await anmelden(a, TEST_PIN);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(TEST_PIN);
    const body = JSON.parse(text) as { angemeldet: boolean; gueltigBis: string };
    expect(body.angemeldet).toBe(true);
    expect(new Date(body.gueltigBis).getTime()).toBe(uhr.t + 15 * 60_000);
    const kopf = res.headers.get("set-cookie") ?? "";
    expect(kopf).toMatch(/HttpOnly/i);
    expect(kopf).toMatch(/SameSite=Strict/i);
    const wert = cookieAus(res).cookie.split("=")[1]!;
    expect(wert.length).toBeGreaterThanOrEqual(24);
    expect(text).not.toContain(wert);

    const mit = { headers: cookieAus(res) };
    expect((await a.request("/api/eltern/status", mit)).status).toBe(200);
    expect(await (await a.request("/api/eltern/sitzung", mit)).json()).toEqual({
      pinErforderlich: true,
      angemeldet: true,
      gueltigBis: body.gueltigBis,
    });

    uhr.t += 15 * 60_000;
    expect((await a.request("/api/eltern/status", mit)).status).toBe(401);
  });

  it("Abmelden verwirft die Sitzung", async () => {
    const a = app();
    const mit = { headers: cookieAus(await anmelden(a, TEST_PIN)) };
    await a.request("/api/eltern/abmelden", { method: "POST", ...mit });
    expect((await a.request("/api/eltern/status", mit)).status).toBe(401);
  });

  it("sperrt nach zu vielen Fehlversuchen mit 429", async () => {
    const a = app();
    for (let i = 0; i < MAX_FEHLVERSUCHE; i++) await anmelden(a, "1111");
    const res = await anmelden(a, TEST_PIN);
    expect(res.status).toBe(429);
  });

  it("ungültige Anfrage: 400", async () => {
    const res = await app().request("/api/eltern/anmelden", { method: "POST", body: "kein json" });
    expect(res.status).toBe(400);
  });

  it("ohne PIN ist der Elternbereich ohne Sitzung offen (Auftrag 4.3), Anmelden meldet PIN_NICHT_GESETZT", async () => {
    const a = app({ adminPin: undefined });
    expect(await (await a.request("/api/eltern/sitzung")).json()).toEqual({ pinErforderlich: false, angemeldet: false });
    expect((await a.request("/api/eltern/status")).status).toBe(200);
    expect((await a.request("/api/eltern/diagnose")).status).toBe(200);
    expect((await anmelden(a, "1234")).status).toBe(403);
  });
});
