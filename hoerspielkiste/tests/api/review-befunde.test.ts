/**
 * Regressionstests zu den Review-Befunden (PR #4):
 *  B1 – get_active_queue liefert bei gruppierten Lautsprechern eine fremde Queue → 403, kein Befehl dorthin.
 *  B2 – SSE-Maskierung darf Zahlen und Server-Zeitstempel nicht zerstören (PIN-Ziffern), Texte bleiben maskiert.
 *  B3 – "Zuletzt gehört" verschluckt MA-Fehler beim Nachladen nicht mehr.
 * Alle Namen, IDs und Geheimnisse sind erfunden.
 */
import { describe, expect, it } from "vitest";
import { maskiereTyptreu, erzeugeMaskierer } from "../../src/server/maskierung.ts";
import { INSTANZ_A, PLAYER_A, PLAYER_B, TEST_ADMIN_TOKEN, TEST_TOKEN_A, TEST_TOKEN_B, tick } from "../ma/mock-ma.ts";
import { aufbau, element, TESTNAME_A } from "./hilfen.ts";

const GRUPPEN_QUEUE = "testlautsprecher-gruppe";
const FREMDE_QUEUE_TEXT = `Der Lautsprecher von ${TESTNAME_A} spielt gerade zusammen mit einem anderen Lautsprecher. Bitte die Gruppe in Music Assistant auflösen.`;

/** Kind 1 ist in einer Gruppe: die aktive Queue gehört einem anderen Player. */
const gruppiert = (c: string, a: Record<string, unknown>) =>
  c === "player_queues/get_active_queue" && a.player_id === PLAYER_A
    ? { ergebnis: { queue_id: GRUPPEN_QUEUE, state: "playing", current_item: { name: "fremd", duration: 100 } } }
    : undefined;

const QUEUE_BEFEHLE = ["play_media", "autoplay", "play_pause", "next", "previous", "seek", "stop", "items"].map((b) => `player_queues/${b}`);

describe("B1: fremde (Gruppen-)Queue wird nie gesteuert", () => {
  it("Abspielen und Steuerung → 403 mit Klartext, kein Queue-Befehl an die fremde Queue", async () => {
    const t = await aufbau({ antworten: gruppiert });
    const vorher = t.befehle().length;
    const abspielen = await t.post("/api/kinder/0/abspielen", { uri: `${INSTANZ_A}://album/a1` });
    expect(abspielen.res.status).toBe(403);
    expect(abspielen.json()).toEqual({ fehler: { code: "VERBOTEN", nachricht: FREMDE_QUEUE_TEXT } });
    for (const aktion of [{ aktion: "play_pause" }, { aktion: "weiter" }, { aktion: "springen", positionSekunden: 5 }]) {
      const r = await t.post("/api/kinder/0/steuerung", aktion);
      expect(r.res.status).toBe(403);
      expect(r.json().fehler).not.toHaveProperty("detail");
    }
    const neu = t.befehle().slice(vorher);
    expect(neu.filter((b) => QUEUE_BEFEHLE.includes(b.command))).toEqual([]);
    expect(neu.some((b) => b.args.queue_id === GRUPPEN_QUEUE)).toBe(false);
  });

  it("mitgesendete fremde Queue-ID → 403, auch wenn MA sie als aktive Queue meldet", async () => {
    const t = await aufbau({ antworten: gruppiert });
    const vorher = t.befehle().length;
    const r = await t.post("/api/kinder/0/steuerung", { aktion: "play_pause", queue_id: GRUPPEN_QUEUE });
    expect(r.res.status).toBe(403);
    expect(t.befehle().length).toBe(vorher);
  });

  it("eigene Queue (Queue-ID = player_id) wird weiterhin gesteuert, auch mit mitgesendeter eigener Queue-ID", async () => {
    const t = await aufbau();
    const r = await t.post("/api/kinder/0/steuerung", { aktion: "play_pause", queue_id: PLAYER_A });
    expect(r.res.status).toBe(200);
    expect(t.befehle().filter((b) => b.command === "player_queues/play_pause").map((b) => b.args.queue_id)).toEqual([PLAYER_A]);
  });

  it("Jetzt läuft liest die fremde Queue nicht aus", async () => {
    const t = await aufbau({ antworten: gruppiert });
    const vorher = t.befehle().length;
    const r = await t.anfrage("/api/kinder/0/jetzt-laeuft");
    expect(r.res.status).toBe(200);
    expect(r.text).not.toContain("fremd");
    expect(t.befehle().slice(vorher).some((b) => b.command === "player_queues/items")).toBe(false);
  });

  it("Not-Stopp stoppt keine fremde Queue und meldet Kind 1 als nicht gestoppt, Kind 2 als gestoppt", async () => {
    const t = await aufbau({ antworten: gruppiert });
    const { headers } = await t.elternCookie();
    const r = await t.anfrage("/api/eltern/not-stopp", { method: "POST", headers });
    expect(r.res.status).toBe(200);
    const ergebnisse = r.json().ergebnisse as { kind: number; gestoppt: boolean }[];
    expect(ergebnisse.find((e) => e.kind === 0)?.gestoppt).toBe(false);
    expect(ergebnisse.find((e) => e.kind === 1)?.gestoppt).toBe(true);
    expect(t.befehle().filter((b) => b.command === "player_queues/stop").map((b) => b.args.queue_id)).toEqual([PLAYER_B]);
  });
});

/** Liest SSE-Nachrichten, bis `anzahl` Ereignisse da sind. */
async function leseEreignisse(reader: ReadableStreamDefaultReader<Uint8Array>, anzahl: number) {
  const dec = new TextDecoder();
  const ereignisse: Record<string, any>[] = [];
  let puffer = "";
  const roh: string[] = [];
  while (ereignisse.length < anzahl) {
    const { value, done } = await reader.read();
    if (done) break;
    const text = dec.decode(value);
    roh.push(text);
    puffer += text;
    const teile = puffer.split("\n\n");
    puffer = teile.pop() ?? "";
    for (const t of teile) {
      const daten = /^data: (.*)$/m.exec(t)?.[1];
      if (daten) ereignisse.push(JSON.parse(daten));
    }
  }
  return { ereignisse, roh: roh.join("") };
}

describe("B2: SSE-Maskierung ist typtreu", () => {
  it("PIN-Ziffern zerstören weder Lautstärke, Fortschritt noch Zeitstempel; Tokens in Texten bleiben maskiert", async () => {
    // Erfundene PIN, die in Zahl (19) und Zeitstempel (1970-…) vorkommt.
    const t = await aufbau({ konfig: { adminPin: "19" } });
    const res = await t.app.request("/api/kinder/0/ereignisse");
    const reader = res.body!.getReader();
    await leseEreignisse(reader, 1);
    await tick(20); // Queue-Auflösung beim Verbinden
    const socketA = t.socketVon(TEST_TOKEN_A);
    socketA.sende({ event: "player_updated", object_id: PLAYER_A, data: { player_id: PLAYER_A, available: true, volume_level: 19 } });
    socketA.sende({ event: "queue_time_updated", object_id: PLAYER_A, data: 1919 });
    socketA.sende({
      event: "queue_updated",
      object_id: PLAYER_A,
      data: { queue_id: PLAYER_A, state: "playing", elapsed_time: 3, current_item: { name: `Titel ${TEST_TOKEN_A}`, duration: 100 } },
    });
    const { ereignisse, roh } = await leseEreignisse(reader, 4);
    expect(ereignisse[1]).toEqual({ typ: "lautstaerke", kind: 0, lautstaerke: 19, maxLautstaerke: 60 });
    expect(ereignisse[2]).toMatchObject({ typ: "fortschritt", kind: 0, fortschrittSekunden: 1919 });
    expect(ereignisse[2]!.stand).toBe(new Date(t.uhr.t).toISOString());
    expect(ereignisse[3]!.typ).toBe("jetzt_laeuft");
    expect(roh).not.toContain(TEST_TOKEN_A);
    await reader.cancel();
  });

  it("maskiereTyptreu: geheime Feldnamen und Geheimnisse in Texten bleiben maskiert", () => {
    const m = erzeugeMaskierer(["19", "tok-geheim-xyz"]);
    const aus = maskiereTyptreu(m, { zahl: 19, text: "a tok-geheim-xyz b", stand: "1970-01-01", token: "x", liste: [19, "19"] }, new Set(["stand"]));
    expect(aus).toEqual({ zahl: 19, text: "a *** b", stand: "1970-01-01", token: "***", liste: [19, "***"] });
  });
});

describe("B3: Zuletzt gehört verschluckt keine MA-Fehler", () => {
  const ohneMappings = { ergebnis: [{ item_id: "z9", media_type: "album", uri: `${INSTANZ_A}://album/z9` }] };

  it("MA nicht erreichbar beim Nachladen → kindgerechte Meldung statt stillem Leer-Ergebnis", async () => {
    const t = await aufbau({
      antworten: (c) => (c === "music/recently_played_items" ? ohneMappings : c === "music/item_by_uri" ? "still" : undefined),
    });
    const laufend = t.anfrage("/api/kinder/0/zuletzt");
    await tick(20);
    t.zeit.vorspulen(31_000);
    const r = await laufend;
    expect(r.res.status).toBe(503);
    expect(r.json()).toEqual({ fehler: { code: "MA_NICHT_ERREICHBAR", nachricht: "Music Assistant ist gerade nicht erreichbar." } });
  });

  it("MA kennt den Eintrag nicht → Eintrag übersprungen und protokolliert (ohne Geheimnis)", async () => {
    const t = await aufbau({
      antworten: (c) =>
        c === "music/recently_played_items"
          ? ohneMappings
          : c === "music/item_by_uri"
            ? { fehler: { code: 404, details: `unbekannt ${TEST_TOKEN_A}` } }
            : undefined,
    });
    const r = await t.anfrage("/api/kinder/0/zuletzt");
    expect(r.res.status).toBe(200);
    expect(r.json().eintraege).toEqual([]);
    const log = t.ausgaben.join("\n");
    expect(log).toContain("Zuletzt gehört: Eintrag für Kind 1 übersprungen");
    expect(log).not.toContain(TEST_TOKEN_A);
  });
});

describe("R2-1: Erfolgreiche Medienantworten sind geheimnisfrei", () => {
  const mitGeheimnis = (c: string) => {
    const album = element("g1", { [INSTANZ_A]: true }, { name: `Album ${TEST_TOKEN_A}`, artists: [{ name: `Reihe ${TEST_TOKEN_B}` }] });
    const leckUri = element(TEST_TOKEN_B, { [INSTANZ_A]: true });
    const sauber = element("g3", { [INSTANZ_A]: true });
    if (c === "music/albums/library_items") return { ergebnis: [album, leckUri, sauber] };
    if (c === "music/audiobooks/library_items" || c === "music/artists/library_items") return { ergebnis: [] };
    if (c === "music/search") return { ergebnis: { albums: [album, leckUri], artists: [], tracks: [], audiobooks: [] } };
    if (c === "music/recently_played_items") return { ergebnis: [album, leckUri] };
    return undefined;
  };

  it("Bibliothek, Suche, Zuletzt: Geheimnisse in Titeln maskiert, Elemente mit Geheimnis in der URI ausgelassen", async () => {
    const t = await aufbau({ antworten: mitGeheimnis });
    const bib = await t.anfrage("/api/kinder/0/bibliothek");
    expect(bib.res.status).toBe(200);
    const eintraege = bib.json().eintraege as { titel: string; uri: string }[];
    expect(eintraege.map((e) => e.uri)).toEqual([`${INSTANZ_A}://album/${INSTANZ_A}-g1`, `${INSTANZ_A}://album/${INSTANZ_A}-g3`]);
    expect(eintraege[0]!.titel).toBe("Album ***");
    const such = await t.anfrage("/api/kinder/0/suche?q=Album");
    expect(such.res.status).toBe(200);
    expect(such.json().alben.map((e: { uri: string }) => e.uri)).toEqual([`${INSTANZ_A}://album/${INSTANZ_A}-g1`]);
    await t.anfrage("/api/kinder/0/zuletzt");
    for (const text of [bib.text, such.text, ...t.antworten]) {
      for (const g of [TEST_TOKEN_A, TEST_TOKEN_B, TEST_ADMIN_TOKEN]) expect(text).not.toContain(g);
    }
    expect(t.ausgaben.join("\n")).not.toContain(TEST_TOKEN_A);
  });
});
