import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MA_BEFEHLE } from "../../src/server/ma/befehle.ts";
import {
  fuehreDiagnoseAus,
  PRUEFUNG_FILTER,
  PRUEFUNG_IN_LIBRARY,
  PRUEFUNG_QUEUE_ID,
  PRUEFUNG_VERBINDUNG,
} from "../../src/server/ma/diagnose.ts";
import type { DiagnoseZeile } from "../../src/server/ma/diagnose.ts";
import { erzeugeMaClients } from "../../src/server/ma/fabrik.ts";
import { MaVerbindung } from "../../src/server/ma/verbindung.ts";
import {
  FakeZeitgeber,
  fangLogger,
  findeGeheimnisse,
  INSTANZ_A,
  INSTANZ_B,
  MockMaServer,
  PLAYER_A,
  PLAYER_B,
  TEST_KONFIG,
  TEST_PIN,
  TEST_TOKEN_A,
  tick,
} from "./mock-ma.ts";
import type { Antwort } from "./mock-ma.ts";

const el = (id: string, mappings: { provider_instance: string; in_library?: boolean }[]) => ({
  item_id: id,
  provider: "library",
  name: `Testreihe ${id}`,
  uri: `library://album/${id}`,
  media_type: "album",
  provider_mappings: mappings,
});

const UNTERSCHIEDLICH = [
  el("haferhorde-test", [{ provider_instance: INSTANZ_B, in_library: true }]),
  el("pferdehof-test", [
    { provider_instance: INSTANZ_A, in_library: true },
    { provider_instance: INSTANZ_B, in_library: true },
  ]),
];
const IDENTISCH = [UNTERSCHIEDLICH[1]!];

interface Szenario {
  bibliothek?: unknown[];
  queueId?: (playerId: string) => string;
  fehlerBei?: string;
}

function antworten(s: Szenario) {
  return (command: string, args: Record<string, unknown>): Antwort => {
    if (command === s.fehlerBei) return { fehler: { code: 999, details: `Testfehler mit ${TEST_TOKEN_A} und PIN ${TEST_PIN}` } };
    switch (command) {
      case MA_BEFEHLE.playerAlle:
        return { ergebnis: [{ player_id: PLAYER_A, volume_level: 20 }, { player_id: PLAYER_B, volume_level: 30 }] };
      case MA_BEFEHLE.playerHolen:
        return { ergebnis: { player_id: args.player_id, volume_level: 20 } };
      case MA_BEFEHLE.aktiveQueue: {
        const pid = String(args.player_id);
        return { ergebnis: { queue_id: s.queueId ? s.queueId(pid) : pid } };
      }
      case MA_BEFEHLE.bibliothekAlben:
      case MA_BEFEHLE.bibliothekInterpreten:
        return { ergebnis: s.bibliothek ?? UNTERSCHIEDLICH };
      case MA_BEFEHLE.suche:
        return { ergebnis: { albums: [{ ...UNTERSCHIEDLICH[1]!, uri: `${INSTANZ_A}://album/x` }] } };
      case MA_BEFEHLE.elementPerUri:
        return { ergebnis: UNTERSCHIEDLICH[1] };
      default:
        return { ergebnis: [] };
    }
  };
}

async function diagnose(s: Szenario, optionen: Parameters<typeof fuehreDiagnoseAus>[1] = {}) {
  const server = new MockMaServer({ antworten: antworten(s) });
  const { logger, ausgaben } = fangLogger();
  const clients = erzeugeMaClients(TEST_KONFIG, { socketFabrik: server.fabrik, zeitgeber: new FakeZeitgeber(), logger });
  clients.starteAlle();
  await tick();
  const zeilen = await fuehreDiagnoseAus(clients, optionen);
  return { zeilen, server, ausgaben };
}

const finde = (zeilen: DiagnoseZeile[], befehl: string, bereich: string) => zeilen.find((z) => z.befehl === befehl && z.bereich === bereich);

const LESEND = [
  MA_BEFEHLE.playerAlle,
  MA_BEFEHLE.playerHolen,
  MA_BEFEHLE.aktiveQueue,
  MA_BEFEHLE.queueHolen,
  MA_BEFEHLE.queueElemente,
  MA_BEFEHLE.bibliothekInterpreten,
  MA_BEFEHLE.bibliothekAlben,
  MA_BEFEHLE.bibliothekHoerbuecher,
  MA_BEFEHLE.albenEinesInterpreten,
  MA_BEFEHLE.titelEinesAlbums,
  MA_BEFEHLE.suche,
  MA_BEFEHLE.elementPerUri,
  MA_BEFEHLE.zuletztGespielt,
  MA_BEFEHLE.inBearbeitung,
];
const STEUERND = [
  MA_BEFEHLE.lautstaerkeSetzen,
  MA_BEFEHLE.autoplay210,
  MA_BEFEHLE.abspielen,
  MA_BEFEHLE.springen,
  MA_BEFEHLE.playPause,
  MA_BEFEHLE.stopp,
  MA_BEFEHLE.weiter,
  MA_BEFEHLE.zurueck,
  MA_BEFEHLE.favoritSetzen,
  MA_BEFEHLE.favoritEntfernen,
];

describe("AK18 Diagnose", () => {
  it("liefert alle benötigten Befehle je Kind mit Status; fehlerhafter Befehl hat Fehlertext ohne Geheimnisse", async () => {
    const { zeilen, server, ausgaben } = await diagnose({ fehlerBei: MA_BEFEHLE.queueElemente });
    for (const bereich of ["Kind 1", "Kind 2"]) {
      for (const befehl of [...LESEND, ...STEUERND, PRUEFUNG_QUEUE_ID, PRUEFUNG_IN_LIBRARY, PRUEFUNG_VERBINDUNG]) {
        const z = finde(zeilen, befehl, bereich);
        expect(z, `${befehl} / ${bereich}`).toBeDefined();
        expect(["OK", "Fehler", "übersprungen"]).toContain(z!.status);
      }
    }
    expect(finde(zeilen, MA_BEFEHLE.abgleich, "Admin")).toBeDefined();
    expect(finde(zeilen, PRUEFUNG_FILTER, "allgemein")).toBeDefined();

    const fehler = finde(zeilen, MA_BEFEHLE.queueElemente, "Kind 1")!;
    expect(fehler.status).toBe("Fehler");
    expect(fehler.fehlertext).toContain("Testfehler");
    for (const b of LESEND.filter((b) => b !== MA_BEFEHLE.queueElemente)) {
      expect(finde(zeilen, b, "Kind 1")!.status, b).toBe("OK");
    }
    // Standard: steuernde Befehle übersprungen und nicht gesendet
    for (const b of STEUERND) expect(finde(zeilen, b, "Kind 1")!.status, b).toBe("übersprungen");
    expect(finde(zeilen, MA_BEFEHLE.abgleich, "Admin")!.status).toBe("übersprungen");
    const gesendet = new Set(server.befehle.map((b) => b.command));
    for (const b of [...STEUERND, MA_BEFEHLE.abgleich]) expect(gesendet.has(b), b).toBe(false);

    expect(findeGeheimnisse([JSON.stringify(zeilen), ...ausgaben])).toEqual([]);
  });

  it("Queue-ID passt → OK; weicht ab → Fehler", async () => {
    const ok = await diagnose({});
    expect(finde(ok.zeilen, PRUEFUNG_QUEUE_ID, "Kind 1")!.status).toBe("OK");
    expect(finde(ok.zeilen, PRUEFUNG_QUEUE_ID, "Kind 2")!.status).toBe("OK");
    const ab = await diagnose({ queueId: (p) => `${p}-anders` });
    const z = finde(ab.zeilen, PRUEFUNG_QUEUE_ID, "Kind 1")!;
    expect(z.status).toBe("Fehler");
    expect(z.fehlertext).toMatch(/weicht/);
  });

  it("Bibliotheksfilter unterscheidet Kinder: unterschiedlich → OK, identisch → Fehler", async () => {
    const ok = await diagnose({ bibliothek: UNTERSCHIEDLICH });
    expect(finde(ok.zeilen, PRUEFUNG_FILTER, "allgemein")!.status).toBe("OK");
    const gleich = await diagnose({ bibliothek: IDENTISCH });
    const z = finde(gleich.zeilen, PRUEFUNG_FILTER, "allgemein")!;
    expect(z.status).toBe("Fehler");
    expect(z.fehlertext).toMatch(/identisch/);
  });

  it("O3: fehlt in_library in den provider_mappings, meldet die Diagnose einen Fehler", async () => {
    const { zeilen } = await diagnose({ bibliothek: [el("ohne", [{ provider_instance: INSTANZ_A }])] });
    expect(finde(zeilen, PRUEFUNG_IN_LIBRARY, "Kind 1")!.status).toBe("Fehler");
    expect(finde(zeilen, PRUEFUNG_IN_LIBRARY, "Kind 1")!.fehlertext).toMatch(/in_library/);
  });

  it("Opt-in führt steuernde Befehle aus (Lautstärke unverändert, Autoplay aus, Abspieltest, sync)", async () => {
    const { zeilen, server } = await diagnose({}, { steuerndeBefehle: true, testMedienUri: `${INSTANZ_A}://album/test` });
    for (const b of [MA_BEFEHLE.lautstaerkeSetzen, MA_BEFEHLE.autoplay210, MA_BEFEHLE.abspielen, MA_BEFEHLE.springen, MA_BEFEHLE.playPause, MA_BEFEHLE.stopp]) {
      expect(finde(zeilen, b, "Kind 1")!.status, b).toBe("OK");
    }
    expect(finde(zeilen, MA_BEFEHLE.abgleich, "Admin")!.status).toBe("OK");
    expect(server.befehle.find((b) => b.command === MA_BEFEHLE.lautstaerkeSetzen)!.args).toEqual({ player_id: PLAYER_A, volume_level: 20 });
    // weiter/zurück und Favoriten bleiben auch im Opt-in übersprungen
    for (const b of [MA_BEFEHLE.weiter, MA_BEFEHLE.zurueck, MA_BEFEHLE.favoritSetzen]) {
      expect(finde(zeilen, b, "Kind 1")!.status).toBe("übersprungen");
    }
  });

  it("nicht verbundene Kinder ergeben Fehlerzeilen statt Absturz", async () => {
    const clients = erzeugeMaClients(TEST_KONFIG, { socketFabrik: new MockMaServer().fabrik, zeitgeber: new FakeZeitgeber() });
    const zeilen = await fuehreDiagnoseAus(clients);
    expect(finde(zeilen, PRUEFUNG_VERBINDUNG, "Kind 1")!.status).toBe("Fehler");
    expect(finde(zeilen, MA_BEFEHLE.playerAlle, "Kind 1")!.fehlertext).toMatch(/nicht verbunden/);
    expect(finde(zeilen, PRUEFUNG_FILTER, "allgemein")!.status).toBe("Fehler");
  });
});

describe("AK17 keine Geheimnisse in Logs und Fehlermeldungen", () => {
  it("Auth-Fehler, Befehlsfehler, Reconnect und Diagnose geben weder Token noch PIN aus", async () => {
    const texte: string[] = [];
    // Auth-Fehler + Reconnect
    const server = new MockMaServer({ auth: "fehler" });
    const zeit = new FakeZeitgeber();
    const { logger, ausgaben } = fangLogger();
    const clients = erzeugeMaClients(TEST_KONFIG, { socketFabrik: server.fabrik, zeitgeber: zeit, logger });
    clients.starteAlle();
    await tick();
    zeit.vorspulen(60_000);
    await tick();
    for (const k of clients.kinder) texte.push(JSON.stringify(k.verbindung.status()));
    texte.push(JSON.stringify(clients.adminVerbindung!.status()));
    await clients.kinder[0]!.client.wiedergabe.player().catch((e: Error) => texte.push(e.message));
    texte.push(...ausgaben);
    // Befehlsfehler und Diagnose (mit Logger und Debug-Ausgabe des auth)
    const d = await diagnose({ fehlerBei: MA_BEFEHLE.playerHolen });
    texte.push(JSON.stringify(d.zeilen), ...d.ausgaben);
    // Das ausgehende auth wurde geloggt – aber maskiert
    expect(d.ausgaben.some((a) => a.includes('"command":"auth"') && a.includes("***"))).toBe(true);
    expect(texte.length).toBeGreaterThan(5);
    expect(findeGeheimnisse(texte)).toEqual([]);
  });

  it("die Verbindung maskiert ihren eigenen Token auch ohne zentralen Maskierer", async () => {
    const server = new MockMaServer({ auth: "fehler" });
    const { logger, ausgaben } = fangLogger();
    const v = new MaVerbindung({ name: "Kind 1", url: "ws://x/ws", token: TEST_TOKEN_A, socketFabrik: server.fabrik, zeitgeber: new FakeZeitgeber(), logger });
    v.starte();
    await tick();
    expect(findeGeheimnisse([...ausgaben, JSON.stringify(v.status())])).toEqual([]);
  });
});

describe("AK19 Befehlsnamen nur in befehle.ts", () => {
  it("kein MA-Befehlsstring außerhalb von src/server/ma/befehle.ts", () => {
    const ordner = join(import.meta.dirname, "../../src/server/ma");
    const muster = /["'`](auth|music\/[a-z_/]+|players\/[a-z_/]+|player_queues\/[a-z_/]+|config\/[a-z_/]+)["'`]/;
    const funde = readdirSync(ordner)
      .filter((d) => d.endsWith(".ts") && d !== "befehle.ts")
      .flatMap((d) =>
        readFileSync(join(ordner, d), "utf8")
          .split("\n")
          .map((zeile, i) => ({ d, i: i + 1, zeile }))
          .filter(({ zeile }) => muster.test(zeile)),
      );
    expect(funde).toEqual([]);
  });

  it("jeder Eintrag in befehle.ts hat einen Kommentar mit Sicherheitsgrad und Quelle", () => {
    const text = readFileSync(join(import.meta.dirname, "../../src/server/ma/befehle.ts"), "utf8");
    const block = text.slice(text.indexOf("export const MA_BEFEHLE"), text.indexOf("} as const"));
    const eintraege = [...block.matchAll(/\n\s*([a-zA-Z0-9]+): "([^"]+)",/g)];
    expect(eintraege.length).toBe(Object.keys(MA_BEFEHLE).length);
    for (const e of eintraege) {
      const davor = block.slice(0, e.index);
      const kommentar = davor.slice(davor.lastIndexOf("/**"));
      expect(kommentar, e[1]).toMatch(/\[(V|Z|\?)\]/);
      expect(kommentar, e[1]).toMatch(/client|Anhang A|models/);
    }
  });
});
