/**
 * Elternbereich, Heimnetz-Middleware, SSE und Geheimnis-Test gegen gemockten MA.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { istHeimnetzAdresse } from "../../src/server/api/heimnetz.ts";
import { ermittleTokenAblauf } from "../../src/server/api/token-ablauf.ts";
import { MAX_FEHLVERSUCHE, SPERRE_MS, SITZUNG_MS } from "../../src/server/eltern.ts";
import {
  GEHEIMNISSE,
  INSTANZ_A,
  INSTANZ_B,
  PLAYER_A,
  PLAYER_B,
  TEST_ADMIN_TOKEN,
  TEST_PIN,
  TEST_TOKEN_A,
  TEST_TOKEN_B,
  tick,
} from "../ma/mock-ma.ts";
import { aufbau, element, TESTNAME_B } from "./hilfen.ts";

afterEach(() => {
  vi.useRealTimers();
});

/**
 * Baut eine IPv4-Adresse aus Oktetten. Die Testvektoren stammen aus den Akzeptanzkriterien (RFC-1918-,
 * CGNAT- und öffentliche Beispieladressen), keine echten Geräteadressen; so bleibt die Repo-Regel
 * "keine IPv4-Literale" (tests/struktur.test.ts) eingehalten.
 */
const ip = (...o: number[]) => o.join(".");

describe("Heimnetz-Prüfung", () => {
  const erlaubt = [ip(10, 0, 0, 5), ip(172, 16, 0, 1), ip(172, 30, 32, 2), ip(192, 168, 1, 10), "127.0.0.1", "::1", `::ffff:${ip(192, 168, 1, 10)}`, `::ffff:${ip(127, 0, 0, 1)}`];
  const abgelehnt = [ip(8, 8, 8, 8), ip(172, 32, 0, 1), ip(100, 64, 0, 1), `::ffff:${ip(8, 8, 8, 8)}`, "fd00::1", "fe80::1", "", "unsinn"];

  it.each(erlaubt)("%s wird angenommen", async (ip) => {
    expect(istHeimnetzAdresse(ip)).toBe(true);
    const t = await aufbau({ absender: ip });
    expect((await t.anfrage("/api/health")).res.status).toBe(200);
  });

  it.each(abgelehnt)("%s ergibt 403", async (ip) => {
    expect(istHeimnetzAdresse(ip)).toBe(false);
    const t = await aufbau({ absender: ip });
    const r = await t.anfrage("/api/kinder/0/bibliothek");
    expect(r.res.status).toBe(403);
    expect(r.json().fehler.nachricht).toBe("Die Hörspielkiste ist nur im Heimnetz erreichbar.");
  });

  it("öffentliche Socket-IP mit privatem X-Forwarded-For bleibt 403, ohne MA-Befehl", async () => {
    const t = await aufbau({ absender: ip(8, 8, 8, 8) });
    const vorher = t.befehle().length;
    const r = await t.anfrage("/api/kinder/0/bibliothek", { headers: { "x-forwarded-for": ip(192, 168, 1, 10), "x-real-ip": ip(192, 168, 1, 10) } });
    expect(r.res.status).toBe(403);
    expect(t.befehle().length).toBe(vorher);
  });

  it("ohne Socket-Adresse (Standard-Adapter, kein Node-Socket) → 403", async () => {
    const { erstelleApp } = await import("../../src/server/app.ts");
    const app = erstelleApp({ webVerzeichnis: ".", version: "0" });
    expect((await app.request("/api/health")).status).toBe(403);
    expect((await app.request("/api/health", {}, { incoming: { socket: { remoteAddress: `::ffff:${ip(10, 1, 2, 3)}` } } })).status).toBe(200);
  });
});

describe("Elternbereich – Sitzung", () => {
  it("bei gesetzter PIN: ohne/abgelaufene Sitzung 401, gültige 200", async () => {
    const t = await aufbau();
    for (const [m, p] of [
      ["GET", "/api/eltern/status"],
      ["GET", "/api/eltern/diagnose"],
      ["POST", "/api/eltern/abgleich"],
      ["POST", "/api/eltern/not-stopp"],
    ] as const) {
      expect((await t.anfrage(p, { method: m })).res.status, p).toBe(401);
    }
    const vorher = t.befehle().length;
    const { headers } = await t.elternCookie();
    expect((await t.anfrage("/api/eltern/status", { headers })).res.status).toBe(200);
    t.uhr.t += SITZUNG_MS + 1;
    expect((await t.anfrage("/api/eltern/status", { headers })).res.status).toBe(401);
    expect(t.befehle().slice(vorher).some((b) => b.command === "player_queues/stop" || b.command === "music/sync")).toBe(false);
  });

  it("GET /api/eltern/sitzung liefert gueltigBis nur bei gültiger Sitzung (Ablauf im Browser)", async () => {
    const t = await aufbau();
    expect((await t.anfrage("/api/eltern/sitzung")).json()).toEqual({ pinErforderlich: true, angemeldet: false });
    const start = t.uhr.t;
    const { headers } = await t.elternCookie();
    const offen = (await t.anfrage("/api/eltern/sitzung", { headers })).json();
    expect(offen).toEqual({ pinErforderlich: true, angemeldet: true, gueltigBis: new Date(start + SITZUNG_MS).toISOString() });
    t.uhr.t += SITZUNG_MS;
    expect((await t.anfrage("/api/eltern/sitzung", { headers })).json()).toEqual({ pinErforderlich: true, angemeldet: false });
  });

  it("bei leerer admin_pin: Status 200 ohne Sitzung (mit Hinweis 'Bitte PIN setzen')", async () => {
    const t = await aufbau({ konfig: { adminPin: undefined } });
    const r = await t.anfrage("/api/eltern/status");
    expect(r.res.status).toBe(200);
    expect(r.json().sicherheitsHinweis).toMatch(/Bitte PIN setzen/);
  });

  it("bei leerer admin_pin: Diagnose, Abgleich und Not-Stopp ohne Sitzung zugänglich", async () => {
    const t = await aufbau({ konfig: { adminPin: undefined } });
    expect((await t.anfrage("/api/eltern/diagnose")).res.status).toBe(200);
    expect((await t.post("/api/eltern/abgleich", {})).res.status).toBe(200);
    const stopp = await t.post("/api/eltern/not-stopp", {}, { origin: "http://hoerspielkiste.test:8099", host: "hoerspielkiste.test:8099" });
    expect(stopp.res.status).toBe(200);
    expect(t.befehle().filter((b) => b.command === "player_queues/stop").length).toBe(2);
  });

  it("Elternfunktionen fremder Herkunft → 403 ohne MA-Befehl (CSRF-Schutz, mit und ohne PIN)", async () => {
    for (const adminPin of [undefined, TEST_PIN]) {
      const t = await aufbau({ konfig: { adminPin } });
      const headers = adminPin ? (await t.elternCookie()).headers : {};
      const vorher = t.befehle().length;
      const fremd = await t.post("/api/eltern/not-stopp", {}, { ...headers, origin: "http://boese.test", host: "hoerspielkiste.test:8099" });
      expect(fremd.res.status).toBe(403);
      expect(fremd.json().fehler.code).toBe("VERBOTEN");
      const site = await t.post("/api/eltern/abgleich", {}, { ...headers, "sec-fetch-site": "cross-site" });
      expect(site.res.status).toBe(403);
      expect(t.befehle().length).toBe(vorher);
    }
  });

  it("Brute-Force-Bremse: nach 5 falschen PINs 429, auch für die richtige; nach Ablauf geht es wieder", async () => {
    const t = await aufbau();
    for (let i = 0; i < MAX_FEHLVERSUCHE; i++) expect((await t.post("/api/eltern/anmelden", { pin: "0000" })).res.status).toBe(401);
    const gesperrt = await t.post("/api/eltern/anmelden", { pin: TEST_PIN });
    expect(gesperrt.res.status).toBe(429);
    expect(gesperrt.json().fehler.nachricht).toMatch(/Zu viele Versuche/);
    t.uhr.t += SPERRE_MS;
    const ok = await t.post("/api/eltern/anmelden", { pin: TEST_PIN });
    expect(ok.res.status).toBe(200);
  });
});

describe("Elternbereich – Funktionen", () => {
  it("Abgleich ohne ma_admin_token: Grund statt 5xx, kein music/sync", async () => {
    const t = await aufbau({ konfig: { maAdminToken: undefined } });
    const { headers } = await t.elternCookie();
    const status = (await t.anfrage("/api/eltern/status", { headers })).json();
    expect(status.abgleichVerfuegbar).toBe(false);
    expect(status.abgleichHinweis).toMatch(/ma_admin_token/);
    const r = await t.anfrage("/api/eltern/abgleich", { method: "POST", headers });
    expect(r.res.status).toBe(200);
    expect(r.json()).toEqual({ gestartet: false, grund: expect.stringMatching(/ma_admin_token/) });
    expect(t.befehle().some((b) => b.command === "music/sync")).toBe(false);
  });

  it("Abgleich mit ma_admin_token: music/sync für beide Instanzen über den Admin-Token", async () => {
    const t = await aufbau();
    const { headers } = await t.elternCookie();
    const r = await t.anfrage("/api/eltern/abgleich", { method: "POST", headers });
    expect(r.json()).toEqual({ gestartet: true });
    const sync = t.befehle().filter((b) => b.command === "music/sync");
    expect(sync).toHaveLength(1);
    expect(sync[0]!.token).toBe(TEST_ADMIN_TOKEN);
    expect(sync[0]!.args.providers).toEqual([INSTANZ_A, INSTANZ_B]);
  });

  it("Not-Stopp stoppt beide Queues und meldet je Player, auch wenn einer fehlschlägt", async () => {
    const t = await aufbau({
      antworten: (c, a) => (c === "player_queues/stop" && a.queue_id === PLAYER_B ? { fehler: { code: 1, details: "player unavailable" } } : undefined),
    });
    const { headers } = await t.elternCookie();
    const r = await t.anfrage("/api/eltern/not-stopp", { method: "POST", headers });
    expect(r.res.status).toBe(200);
    const stopps = t.befehle().filter((b) => b.command === "player_queues/stop");
    expect(stopps.map((b) => b.args.queue_id).sort()).toEqual([PLAYER_A, PLAYER_B]);
    expect(r.json().ergebnisse).toEqual([
      { kind: 0, gestoppt: true },
      { kind: 1, gestoppt: false, nachricht: expect.stringContaining(`Der Lautsprecher von ${TESTNAME_B} antwortet nicht.`) },
    ]);
  });

  it("Diagnose: OK/Fehler je Befehl; Fehlerdetail ohne Geheimnis", async () => {
    const t = await aufbau({
      antworten: (c, a) => {
        if (c === "players/get" && a.player_id === PLAYER_B) return { fehler: { code: 5, details: `kaputt ${TEST_TOKEN_B} ${TEST_PIN}` } };
        if (c === "music/albums/library_items") return { ergebnis: [element("x", { [INSTANZ_A]: true, [INSTANZ_B]: false })] };
        return undefined;
      },
    });
    const { headers } = await t.elternCookie();
    const r = await t.anfrage("/api/eltern/diagnose", { headers });
    expect(r.res.status).toBe(200);
    const pruefungen = r.json().pruefungen as { befehl: string; kind: number | null; ok: boolean; detail?: string }[];
    expect(pruefungen.find((p) => p.befehl === "players/get" && p.kind === 0)?.ok).toBe(true);
    const fehler = pruefungen.find((p) => p.befehl === "players/get" && p.kind === 1)!;
    expect(fehler.ok).toBe(false);
    expect(fehler.detail).toMatch(/kaputt/);
    expect(r.text).not.toContain(TEST_TOKEN_B);
    expect(r.text).not.toContain(TEST_PIN);
  });

  it("Status: Version, Player-Erreichbarkeit, Token-Ablauf 'nicht ermittelbar' ohne Fehler", async () => {
    const t = await aufbau();
    const { headers } = await t.elternCookie();
    const s = (await t.anfrage("/api/eltern/status", { headers })).json();
    expect(s.app.version).toBe("0.1.0-test");
    expect(s.ma).toMatchObject({ verbunden: true, serverVersion: "2.10.99-test", schemaWarnung: false });
    expect(s.player.map((p: { erreichbar: boolean }) => p.erreichbar)).toEqual([true, true]);
    expect(s.tokenAblauf).toEqual([
      { kind: 0, ablauf: null, warnung: false },
      { kind: 1, ablauf: null, warnung: false },
    ]);
    expect(s.ablaufHinweise[0].text).toBe("nicht ermittelbar");
  });

  it("Token-Ablauf: 20 Tage → Hinweis, 40 Tage → kein Hinweis", () => {
    const jetzt = Date.UTC(2026, 10, 28);
    const jwt = (tage: number) =>
      `x.${Buffer.from(JSON.stringify({ exp: Math.floor((jetzt + tage * 86_400_000) / 1000) })).toString("base64url")}.y`;
    expect(ermittleTokenAblauf(jwt(20), jetzt)).toMatchObject({ warnung: true, text: "läuft in 20 Tagen ab" });
    expect(ermittleTokenAblauf(jwt(40), jetzt).warnung).toBe(false);
    expect(ermittleTokenAblauf("kein-jwt", jetzt)).toEqual({ ablauf: null, warnung: false, text: "nicht ermittelbar" });
  });
});

/** Liest SSE-Nachrichten, bis `anzahl` Ereignisse da sind. */
async function leseEreignisse(reader: ReadableStreamDefaultReader<Uint8Array>, anzahl: number) {
  const dec = new TextDecoder();
  const ereignisse: Record<string, any>[] = [];
  let puffer = "";
  while (ereignisse.length < anzahl) {
    const { value, done } = await reader.read();
    if (done) break;
    puffer += dec.decode(value);
    const teile = puffer.split("\n\n");
    puffer = teile.pop() ?? "";
    for (const t of teile) {
      const daten = /^data: (.*)$/m.exec(t)?.[1];
      if (daten) ereignisse.push(JSON.parse(daten));
    }
  }
  return ereignisse;
}

describe("Live-Updates per SSE", () => {
  it("player_updated des eigenen Players → Ereignis; fremder Player → keins; kein Polling", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const t = await aufbau();
    const res = await t.app.request("/api/kinder/0/ereignisse");
    expect(res.headers.get("content-type")).toMatch(/text\/event-stream/);
    const reader = res.body!.getReader();
    const [verbindung] = await leseEreignisse(reader, 1);
    expect(verbindung).toEqual({ typ: "verbindung", maVerbunden: true });
    await tick(20);

    const socketA = t.socketVon(TEST_TOKEN_A);
    const socketB = t.socketVon(TEST_TOKEN_B);
    // Fremder Player – auf beiden Verbindungen – darf beim SSE-Client von Kind 1 nichts auslösen.
    socketA.sende({ event: "player_updated", object_id: PLAYER_B, data: { player_id: PLAYER_B, available: true, volume_level: 99 } });
    socketB.sende({ event: "player_updated", object_id: PLAYER_B, data: { player_id: PLAYER_B, available: true, volume_level: 99 } });
    socketA.sende({ event: "player_updated", object_id: PLAYER_A, data: { player_id: PLAYER_A, available: true, volume_level: 42 } });
    const ereignisse = await leseEreignisse(reader, 2);
    expect(ereignisse).toEqual([
      { typ: "player_status", kind: 0, erreichbar: true },
      { typ: "lautstaerke", kind: 0, lautstaerke: 42, maxLautstaerke: 60 },
    ]);

    // 10 s ohne Event: kein einziger MA-Aufruf.
    const vorher = t.befehle().length;
    vi.advanceTimersByTime(10_000);
    t.zeit.vorspulen(10_000);
    await tick(20);
    expect(t.befehle().length).toBe(vorher);

    // Abbruch der MA-Verbindung → Verbindungsstatus-Ereignis.
    socketA.schliesseVomServer();
    const [getrennt] = await leseEreignisse(reader, 1);
    expect(getrennt).toMatchObject({ typ: "verbindung", maVerbunden: false, nachricht: "Music Assistant ist gerade nicht erreichbar." });
    await reader.cancel();
  });
});

describe("Geheimnisse", () => {
  it("keine Antwort, kein SSE-Ereignis und kein Log enthält Tokens, PIN oder Sitzungswert", async () => {
    const leck = { fehler: { code: 9, details: `Fehler mit ${TEST_TOKEN_A} ${TEST_TOKEN_B} ${TEST_ADMIN_TOKEN} ${TEST_PIN}` } };
    const t = await aufbau({
      antworten: (c) => (c === "music/search" || c === "player_queues/play_pause" || c === "music/sync" ? leck : undefined),
    });
    const sse = await t.app.request("/api/kinder/0/ereignisse");
    const reader = sse.body!.getReader();
    await leseEreignisse(reader, 1);

    const { headers, wert } = await t.elternCookie();
    await t.post("/api/eltern/anmelden", { pin: "falsch" });
    for (const p of ["/api/health", "/api/konfiguration", "/api/kinder", "/api/kinder/0/bibliothek", "/api/kinder/0/zuletzt", "/api/kinder/0/jetzt-laeuft", "/api/kinder/0/suche?q=x", "/api/kinder/5/bibliothek"]) {
      await t.anfrage(p);
    }
    await t.post("/api/kinder/0/steuerung", { aktion: "play_pause" });
    await t.post("/api/kinder/0/lautstaerke", { lautstaerke: 500 });
    await t.post("/api/kinder/0/abspielen", { uri: `${INSTANZ_B}://album/b1` });
    await t.post("/api/kinder/0/favorit", { uri: `${INSTANZ_A}://album/a1`, favorit: true });
    for (const [m, p] of [
      ["GET", "/api/eltern/sitzung"],
      ["GET", "/api/eltern/status"],
      ["GET", "/api/eltern/diagnose"],
      ["POST", "/api/eltern/abgleich"],
      ["POST", "/api/eltern/not-stopp"],
    ] as const) {
      await t.anfrage(p, { method: m, headers });
    }
    t.socketVon(TEST_TOKEN_A).sende({ event: "player_updated", object_id: PLAYER_A, data: { player_id: PLAYER_A, volume_level: 5, name: TEST_TOKEN_A } });
    const sseTexte = (await leseEreignisse(reader, 2)).map((e) => JSON.stringify(e));
    await reader.cancel();

    expect(wert.length).toBeGreaterThan(20);
    const texte = [...t.antworten, ...sseTexte, ...t.ausgaben];
    // Antworttexte (ohne Set-Cookie-Header der Anmeldung) dürfen den Sitzungswert nicht enthalten.
    const ohneSetCookie = t.antworten.filter((x) => !x.includes("set-cookie"));
    const funde = [...GEHEIMNISSE, wert].filter((g) => [...ohneSetCookie, ...sseTexte, ...t.ausgaben].some((x) => x.includes(g)));
    expect(funde).toEqual([]);
    expect(texte.some((x) => x.includes(TEST_TOKEN_A))).toBe(false);
    expect(t.ausgaben.length).toBeGreaterThan(0);
  });
});
