/**
 * Maskierung erfolgreicher JSON-Antworten unter /api/ (Review-Befund PR #4).
 * Gemockter MA-WebSocket; alle Werte erfunden.
 */
import { describe, expect, it } from "vitest";
import { PLATZHALTER } from "../../src/server/maskierung.ts";
import { aufbau, element } from "./hilfen.ts";
import { INSTANZ_A } from "../ma/mock-ma.ts";

const TOKEN = "test-token-abc123";

function sucheMit(name: string) {
  return (c: string) =>
    c === "music/search"
      ? { ergebnis: { albums: [element("a1", { [INSTANZ_A]: true }, { name })], tracks: [], artists: [], audiobooks: [] } }
      : undefined;
}

describe("Maskierung erfolgreicher API-Antworten", () => {
  it("ma_token im MA-Namen (eingebettet) wird maskiert, Rest bleibt", async () => {
    const t = await aufbau({
      konfig: { kinder: [{ name: "Kind 1", farbe: "#3366CC", maToken: TOKEN, playerId: "p1", providerInstance: INSTANZ_A }, { name: "Kind 2", farbe: "#CC6633", maToken: "x-b-token-999", playerId: "p2", providerInstance: "deezer--b" }] },
      antworten: sucheMit(`Folge ${TOKEN} Ende`),
    });
    const r = await t.anfrage("/api/kinder/0/suche?q=Test");
    expect(r.res.status).toBe(200);
    expect(r.text).not.toContain(TOKEN);
    expect(r.text).toContain(`Folge ${PLATZHALTER} Ende`);
    expect(Number(r.res.headers.get("content-length") ?? r.text.length)).toBe(r.text.length);
  });

  it("ma_admin_token und admin_pin erscheinen nicht im Klartext (auch verschachtelt)", async () => {
    const t = await aufbau({
      konfig: { maAdminToken: "admin-token-xyz789", adminPin: "pin-4711-geheim" },
      antworten: sucheMit("A admin-token-xyz789 B pin-4711-geheim C"),
    });
    const r = await t.anfrage("/api/kinder/0/suche?q=Test");
    expect(r.res.status).toBe(200);
    expect(r.text).not.toContain("admin-token-xyz789");
    expect(r.text).not.toContain("pin-4711-geheim");
    expect(r.text).toContain(`A ${PLATZHALTER} B ${PLATZHALTER} C`);
  });

  it("leere admin_pin: Antwort unverändert, Titel ohne Geheimnis bleibt gleich", async () => {
    const mitPin = await aufbau({ antworten: sucheMit("Testhörspiel Folge 1") });
    const ohnePin = await aufbau({ konfig: { adminPin: "", maAdminToken: "" }, antworten: sucheMit("Testhörspiel Folge 1") });
    const a = (await mitPin.anfrage("/api/kinder/0/suche?q=Test")).json();
    const b = (await ohnePin.anfrage("/api/kinder/0/suche?q=Test")).json();
    expect(b).toEqual(a);
    expect(JSON.stringify(b)).toContain("Testhörspiel Folge 1");
    expect(JSON.stringify(b)).not.toContain(PLATZHALTER);
  });

  it("Fehlerstatus und Nicht-JSON bleiben unverändert; doppelte Maskierung zerstört nichts", async () => {
    const t = await aufbau({ antworten: sucheMit(`${PLATZHALTER} Titel`) });
    const r = await t.anfrage("/api/kinder/0/suche?q=Test");
    expect(r.text).toContain(`${PLATZHALTER} Titel`);
    expect((await t.anfrage("/api/gibt-es-nicht")).res.status).toBe(404);
    const health = await t.anfrage("/api/health");
    expect(health.res.status).toBe(200);
    expect(health.json().status).toBe("ok");
    const seite = await t.app.request("/");
    expect(seite.headers.get("content-type") ?? "").not.toContain("json");
  });

  it("kurzes Geheimnis (admin_pin '1') wird ebenfalls maskiert", async () => {
    const t = await aufbau({ konfig: { adminPin: "1" }, antworten: sucheMit("Testhörspiel Folge 1 und 11") });
    const r = await t.anfrage("/api/kinder/0/suche?q=Test");
    expect(r.res.status).toBe(200);
    expect(r.text).not.toContain("1");
  });
});
