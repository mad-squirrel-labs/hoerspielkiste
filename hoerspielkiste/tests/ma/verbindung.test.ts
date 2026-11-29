import { describe, expect, it } from "vitest";
import { MA_BEFEHLE } from "../../src/server/ma/befehle.ts";
import {
  MaBefehlsFehler,
  MaNichtVerbundenFehler,
  MaVerbindungAbgebrochenFehler,
  MaZeitueberschreitungFehler,
} from "../../src/server/ma/fehler.ts";
import type { MaEreignis } from "../../src/server/ma/typen.ts";
import { MaVerbindung, pruefeSchema } from "../../src/server/ma/verbindung.ts";
import type { VerbindungsOptionen } from "../../src/server/ma/verbindung.ts";
import { erzeugeMaskierer } from "../../src/server/maskierung.ts";
import {
  FakeZeitgeber,
  fangLogger,
  findeGeheimnisse,
  GEHEIMNISSE,
  MockMaServer,
  STANDARD_SERVER_INFO,
  TEST_TOKEN_A,
  tick,
} from "./mock-ma.ts";
import type { MockOptionen } from "./mock-ma.ts";

const BACKOFF = { startMs: 100, faktor: 2, maxMs: 800 };

function aufbau(mock: MockOptionen = {}, extra: Partial<VerbindungsOptionen> = {}) {
  const server = new MockMaServer(mock);
  const zeit = new FakeZeitgeber();
  const { logger, ausgaben } = fangLogger();
  const verbindung = new MaVerbindung({
    name: "Kind 1",
    url: "ws://ma-testhost:8095/ws",
    token: TEST_TOKEN_A,
    socketFabrik: server.fabrik,
    zeitgeber: zeit,
    logger,
    maskierer: erzeugeMaskierer(GEHEIMNISSE),
    backoff: BACKOFF,
    zeitlimits: { handshakeMs: 5_000, authMs: 5_000, anfrageMs: 10_000 },
    ...extra,
  });
  return { server, zeit, verbindung, ausgaben };
}

async function bereit(mock: MockOptionen = {}, extra: Partial<VerbindungsOptionen> = {}) {
  const a = aufbau(mock, extra);
  a.verbindung.starte();
  await tick();
  expect(a.verbindung.status().zustand).toBe("bereit");
  return a;
}

describe("AK1 Handshake und Auth", () => {
  it("liest die Server-Info, sendet zuerst auth mit dem Token und wird bereit", async () => {
    const { server, verbindung } = aufbau();
    const zustaende: string[] = [];
    verbindung.beiStatusAenderung((s) => zustaende.push(s.zustand));
    verbindung.starte();
    expect(verbindung.status().zustand).toBe("verbinde");
    await tick();
    const erste = server.letzter.gesendet[0]!;
    expect(server.letzter.gesendet).toHaveLength(1);
    expect(erste.command).toBe("auth");
    // AK1: {message_id, command:'auth', args:{token}} – MA 2.10 verlangt message_id auch hier.
    expect(erste).toEqual({ message_id: "auth", command: "auth", args: { token: TEST_TOKEN_A } });
    expect(Object.keys(erste).sort()).toEqual(["args", "command", "message_id"]);
    const status = verbindung.status();
    expect(status.zustand).toBe("bereit");
    expect(status.serverInfo).toEqual({ serverVersion: "2.10.99-test", schemaVersion: 40, minSupportedSchemaVersion: 24 });
    expect(status.schemaWarnung).toBeNull();
    expect(zustaende).toEqual(["verbinde", "authentifiziere", "bereit"]);
  });

  it("akzeptiert auch ein nacktes {authenticated:true} ohne message_id", async () => {
    await bereit({ authOhneId: true });
  });

  it("weist Anfragen vor der Bereitschaft sofort mit MaNichtVerbundenFehler ab, ohne zu senden", async () => {
    const { server, verbindung } = aufbau({ auth: "still" });
    await expect(verbindung.sende(MA_BEFEHLE.playerAlle)).rejects.toBeInstanceOf(MaNichtVerbundenFehler);
    verbindung.starte();
    await tick();
    expect(verbindung.status().zustand).toBe("authentifiziere");
    await expect(verbindung.sende(MA_BEFEHLE.playerAlle)).rejects.toThrow(/nicht verbunden/);
    expect(server.befehle).toHaveLength(0);
  });
});

describe("AK2 Auth-Fehler", () => {
  it.each(["fehler", "abgelehnt"] as const)("Auth %s → Status auth-fehler, Text ohne Token, maximaler Backoff", async (art) => {
    const { verbindung, zeit, ausgaben } = aufbau({ auth: art });
    verbindung.starte();
    await tick();
    const status = verbindung.status();
    expect(status.zustand).toBe("auth-fehler");
    expect(status.letzterFehler).toMatch(/Anmeldung bei Music Assistant fehlgeschlagen/);
    expect(status.letzterFehler).not.toContain(TEST_TOKEN_A);
    expect(status.naechsterVersuch).toBe(zeit.jetzt() + BACKOFF.maxMs);
    expect(zeit.geplant.at(-1)).toBe(BACKOFF.maxMs);
    expect(findeGeheimnisse([...ausgaben, JSON.stringify(status)])).toEqual([]);
  });

  it("erkennt eine Auth-Fehlerantwort ohne message_id sofort (nicht erst per Zeitlimit)", async () => {
    const { verbindung, zeit, server } = aufbau({ auth: "still" });
    verbindung.starte();
    await tick();
    expect(verbindung.status().zustand).toBe("authentifiziere");
    server.letzter.sende({ error_code: 20, details: "Ungültiger Token" });
    await tick();
    const status = verbindung.status();
    expect(status.zustand).toBe("auth-fehler");
    expect(status.letzterFehler).toMatch(/Anmeldung bei Music Assistant fehlgeschlagen.*Ungültiger Token/);
    expect(status.letzterFehler).not.toMatch(/Zeitüberschreitung/);
    expect(status.naechsterVersuch).toBe(zeit.jetzt() + BACKOFF.maxMs);
    expect(zeit.geplant.at(-1)).toBe(BACKOFF.maxMs);
  });

  it("ignoriert Ereignisse während der Anmeldung und bleibt in authentifiziere", async () => {
    const { verbindung, server } = aufbau({ auth: "still" });
    verbindung.starte();
    await tick();
    server.letzter.sende({ event: "player_updated", object_id: "p1", data: {} });
    await tick();
    expect(verbindung.status().zustand).toBe("authentifiziere");
  });

  it("verbindet nach Auth-Fehler nicht in schneller Schleife", async () => {
    const { verbindung, zeit, server } = aufbau({ auth: "fehler" });
    verbindung.starte();
    await tick();
    zeit.vorspulen(BACKOFF.maxMs - 1);
    await tick();
    expect(server.sockets).toHaveLength(1);
    zeit.vorspulen(1);
    await tick();
    expect(server.sockets).toHaveLength(2);
    expect(verbindung.status().zustand).toBe("auth-fehler");
    expect(zeit.geplant.filter((ms) => ms === BACKOFF.maxMs).length).toBeGreaterThanOrEqual(2);
  });
});

describe("AK3 partial-Ergebnisse", () => {
  it("fügt 500+500+123 Elemente in Reihenfolge zusammen und vermischt parallele Anfragen nicht", async () => {
    const zahlen = Array.from({ length: 1123 }, (_, i) => ({ nr: i }));
    const { verbindung } = await bereit({
      antworten: (command) =>
        command === MA_BEFEHLE.bibliothekAlben
          ? { teile: [zahlen.slice(0, 500), zahlen.slice(500, 1000), zahlen.slice(1000)] }
          : { teile: [[{ x: "b1" }], [{ x: "b2" }]] },
    });
    const [a, b] = await Promise.all([
      verbindung.sende<{ nr: number }[]>(MA_BEFEHLE.bibliothekAlben),
      verbindung.sende<{ x: string }[]>(MA_BEFEHLE.bibliothekInterpreten),
    ]);
    expect(a).toHaveLength(1123);
    expect(a.map((e) => e.nr)).toEqual(zahlen.map((e) => e.nr));
    expect(b).toEqual([{ x: "b1" }, { x: "b2" }]);
  });

  it("verschränkte Teile zweier Anfragen werden nach message_id getrennt", async () => {
    const { verbindung, server } = await bereit({ antworten: () => "still" });
    const p1 = verbindung.sende<number[]>(MA_BEFEHLE.bibliothekAlben);
    const p2 = verbindung.sende<number[]>(MA_BEFEHLE.bibliothekHoerbuecher);
    const [m1, m2] = server.befehle.map((n) => n.message_id);
    const s = server.letzter;
    s.sende({ message_id: m1, result: [1, 2], partial: true });
    s.sende({ message_id: m2, result: [10], partial: true });
    s.sende({ message_id: m1, result: [3], partial: false });
    s.sende({ message_id: m2, result: [11] });
    expect(await p1).toEqual([1, 2, 3]);
    expect(await p2).toEqual([10, 11]);
  });

  it("message_ids sind eindeutig", async () => {
    const { verbindung, server } = await bereit({ antworten: () => ({ ergebnis: [] }) });
    await Promise.all([1, 2, 3, 4].map(() => verbindung.sende(MA_BEFEHLE.playerAlle)));
    const ids = server.alleGesendet.map((n) => n.message_id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("AK4 Fehlerbehandlung", () => {
  it("überführt {error_code, details} in MaBefehlsFehler", async () => {
    const { verbindung } = await bereit({ antworten: () => ({ fehler: { code: 999, details: "Testfehler" } }) });
    const fehler = await verbindung.sende(MA_BEFEHLE.playerHolen, { player_id: "x" }).catch((e: unknown) => e);
    expect(fehler).toBeInstanceOf(MaBefehlsFehler);
    const f = fehler as MaBefehlsFehler;
    expect(f.errorCode).toBe(999);
    expect(f.command).toBe(MA_BEFEHLE.playerHolen);
    expect(f.details).toContain("Testfehler");
    expect(f.message).toContain("Testfehler");
  });

  it("maskiert Geheimnisse in details", async () => {
    const { verbindung } = await bereit({
      antworten: () => ({ fehler: { code: 5, details: `kaputt mit ${TEST_TOKEN_A}` } }),
    });
    const f = (await verbindung.sende(MA_BEFEHLE.playerAlle).catch((e: unknown) => e)) as MaBefehlsFehler;
    expect(f.message).not.toContain(TEST_TOKEN_A);
    expect(f.details).not.toContain(TEST_TOKEN_A);
  });
});

describe("AK5 Event-Verteilung", () => {
  it("verteilt alle vier Events, Abmelden wirkt, werfender Listener stört andere nicht", async () => {
    const { verbindung, server, ausgaben } = await bereit();
    const empfangen: MaEreignis[] = [];
    const namen = ["player_updated", "queue_updated", "queue_time_updated", "queue_items_updated"];
    const abmelder = namen.map((n) => verbindung.beiEreignis(n, (e) => empfangen.push(e)));
    namen.forEach((n, i) => server.letzter.sende({ event: n, object_id: `obj-${i}`, data: { wert: i } }));
    expect(empfangen.map((e) => [e.event, e.object_id, e.data])).toEqual(
      namen.map((n, i) => [n, `obj-${i}`, { wert: i }]),
    );

    abmelder.forEach((ab) => ab());
    server.letzter.sende({ event: "player_updated", object_id: "obj-x", data: {} });
    expect(empfangen).toHaveLength(4);

    const zweiter: string[] = [];
    verbindung.beiEreignis("queue_updated", () => {
      throw new Error("Listener kaputt");
    });
    verbindung.beiEreignis("queue_updated", (e) => zweiter.push(String(e.object_id)));
    server.letzter.sende({ event: "queue_updated", object_id: "obj-y", data: null });
    expect(zweiter).toEqual(["obj-y"]);
    expect(ausgaben.some((a) => a.includes("Listener kaputt"))).toBe(true);
  });

  it("andere Events erreichen nur ihre eigenen Listener", async () => {
    const { verbindung, server } = await bereit();
    const queue: string[] = [];
    verbindung.beiEreignis("queue_updated", (e) => queue.push(e.event));
    server.letzter.sende({ event: "player_updated", object_id: "p", data: {} });
    expect(queue).toEqual([]);
  });
});

describe("AK6/AK7 Reconnect und offene Anfragen", () => {
  it("lehnt offene Anfragen bei Abbruch sofort mit verständlichem Fehler ab", async () => {
    const { verbindung, server } = await bereit({ antworten: () => "still" });
    const offen = verbindung.sende(MA_BEFEHLE.queueHolen, { queue_id: "q" });
    server.letzter.schliesseVomServer();
    const fehler = await offen.catch((e: unknown) => e);
    expect(fehler).toBeInstanceOf(MaVerbindungAbgebrochenFehler);
    expect((fehler as Error).message).toContain("Verbindung zu Music Assistant unterbrochen");
    expect((fehler as Error).message).toContain(MA_BEFEHLE.queueHolen);
  });

  it("Abbruch offener Anfragen und Reconnect-Meldungen enthalten keine Geheimnisse", async () => {
    const { verbindung, server, zeit, ausgaben } = await bereit({ antworten: () => "still" });
    const offen = verbindung.sende(MA_BEFEHLE.queueHolen, { queue_id: "q" });
    // Ein (fehlerhafter) Server spiegelt Geheimnisse im Schließgrund zurück.
    server.letzter.schliesseVomServer(`Code 4001 ${GEHEIMNISSE.join(" ")} token=${TEST_TOKEN_A}`);
    const fehler = (await offen.catch((e: unknown) => e)) as Error;
    expect(fehler).toBeInstanceOf(MaVerbindungAbgebrochenFehler);
    expect(fehler.message).toContain("Verbindung zu Music Assistant unterbrochen");
    zeit.vorspulen(BACKOFF.maxMs);
    await tick();
    expect(findeGeheimnisse([fehler.message, String(fehler.stack), JSON.stringify(verbindung.status()), ...ausgaben])).toEqual([]);
  });

  it("verbindet mit steigendem Backoff neu, authentifiziert neu und setzt den Backoff zurück", async () => {
    const { verbindung, server, zeit } = await bereit();
    server.letzter.schliesseVomServer();
    expect(verbindung.status().zustand).toBe("getrennt");
    const wartezeiten: number[] = [zeit.geplant.at(-1)!];
    expect(verbindung.status().naechsterVersuch).toBe(zeit.jetzt() + wartezeiten[0]!);

    server.optionen = { ...server.optionen, verbindungScheitert: true };
    for (let i = 0; i < 3; i++) {
      zeit.vorspulen(wartezeiten.at(-1)!);
      await tick();
      wartezeiten.push(zeit.geplant.filter((ms) => ms !== 5_000).at(-1)!);
    }
    // Wartezeiten nach dem Abbruch und drei Fehlversuchen: 100, 200, 400, 800 (Obergrenze)
    expect(wartezeiten).toEqual([100, 200, 400, 800]);
    for (let i = 1; i < wartezeiten.length; i++) expect(wartezeiten[i]!).toBeGreaterThan(wartezeiten[i - 1]!);
    expect(verbindung.status().fehlversuche).toBe(4);

    server.optionen = { ...server.optionen, verbindungScheitert: false };
    zeit.vorspulen(800);
    await tick();
    expect(verbindung.status().zustand).toBe("bereit");
    expect(verbindung.status().fehlversuche).toBe(0);
    expect(verbindung.status().naechsterVersuch).toBeNull();
    expect(server.letzter.gesendet[0]!.command).toBe("auth");
    expect(server.sockets.filter((s) => s.gesendet.some((n) => n.command === "auth"))).toHaveLength(2);

    server.letzter.schliesseVomServer();
    expect(zeit.geplant.at(-1)).toBe(BACKOFF.startMs);
  });

  it("ein verspätetes close eines alten Sockets wird ignoriert (Generations-ID)", async () => {
    const { verbindung, server, zeit } = await bereit({ antworten: () => "still" });
    const alt = server.letzter;
    alt.schliesseVomServer();
    zeit.vorspulen(100);
    await tick();
    expect(server.sockets).toHaveLength(2);
    expect(verbindung.status().zustand).toBe("bereit");
    const offen = verbindung.sende(MA_BEFEHLE.playerAlle);
    alt.handler.beiSchliessen("Code 1006");
    alt.handler.beiNachricht(JSON.stringify({ event: "player_updated", object_id: "alt", data: {} }));
    expect(verbindung.status().zustand).toBe("bereit");
    const id = server.letzter.befehle[0]!.message_id;
    server.letzter.sende({ message_id: id, result: ["neu"] });
    expect(await offen).toEqual(["neu"]);
  });
});

describe("AK9 explizites Schließen", () => {
  it("plant nach schliesse() keinen Reconnect und hinterlässt keine Timer", async () => {
    const { verbindung, server, zeit } = await bereit({ antworten: () => "still" });
    const offen = verbindung.sende(MA_BEFEHLE.playerAlle);
    expect(zeit.ausstehend).toBe(1);
    verbindung.schliesse();
    await expect(offen).rejects.toBeInstanceOf(MaVerbindungAbgebrochenFehler);
    expect(zeit.ausstehend).toBe(0);
    expect(verbindung.status().zustand).toBe("getrennt");
    expect(verbindung.status().naechsterVersuch).toBeNull();
    server.letzter.handler.beiSchliessen();
    zeit.vorspulen(10_000);
    await tick();
    expect(server.sockets).toHaveLength(1);
    expect(zeit.ausstehend).toBe(0);
  });

  it("schliesse() während eines geplanten Reconnects löscht den Timer", async () => {
    const { verbindung, server, zeit } = await bereit();
    server.letzter.schliesseVomServer();
    expect(zeit.ausstehend).toBe(1);
    verbindung.schliesse();
    expect(zeit.ausstehend).toBe(0);
  });
});

describe("Zeitlimits", () => {
  it("Anfrage ohne Antwort scheitert mit Zeitüberschreitung; Timer wird bereinigt", async () => {
    const { verbindung, zeit } = await bereit({ antworten: () => "still" });
    const p = verbindung.sende(MA_BEFEHLE.playerAlle);
    zeit.vorspulen(10_000);
    await expect(p).rejects.toBeInstanceOf(MaZeitueberschreitungFehler);
    expect(zeit.ausstehend).toBe(0);
    expect(verbindung.status().zustand).toBe("bereit");
  });

  it("partial-Teile starten das Zeitlimit neu", async () => {
    const { verbindung, zeit, server } = await bereit({ antworten: () => "still" });
    const p = verbindung.sende<number[]>(MA_BEFEHLE.bibliothekAlben);
    const id = server.befehle[0]!.message_id;
    zeit.vorspulen(9_000);
    server.letzter.sende({ message_id: id, result: [1], partial: true });
    zeit.vorspulen(9_000);
    server.letzter.sende({ message_id: id, result: [2] });
    expect(await p).toEqual([1, 2]);
    expect(zeit.ausstehend).toBe(0);
  });

  it("fehlende Server-Info → Zeitüberschreitung und Reconnect", async () => {
    const { verbindung, zeit } = aufbau({ serverInfo: null });
    verbindung.starte();
    await tick();
    zeit.vorspulen(5_000);
    expect(verbindung.status().zustand).toBe("getrennt");
    expect(verbindung.status().letzterFehler).toMatch(/Zeitüberschreitung.*Server-Info/);
    expect(zeit.ausstehend).toBe(1);
  });

  it("fehlende auth-Antwort → Zeitüberschreitung, kein Auth-Fehler-Zustand", async () => {
    const { verbindung, zeit } = aufbau({ auth: "still" });
    verbindung.starte();
    await tick();
    zeit.vorspulen(5_000);
    expect(verbindung.status().zustand).toBe("getrennt");
    expect(verbindung.status().letzterFehler).toMatch(/Zeitüberschreitung.*auth/);
  });

  it("nach erfolgreicher Verbindung läuft kein Handshake-/Auth-Timer mehr", async () => {
    const { zeit } = await bereit();
    expect(zeit.ausstehend).toBe(0);
  });
});

describe("Statusstruktur", () => {
  it("enthält alle Felder", async () => {
    const { verbindung } = await bereit();
    expect(Object.keys(verbindung.status()).sort()).toEqual(
      ["fehlversuche", "letzterFehler", "letzterFehlerZeit", "naechsterVersuch", "name", "schemaWarnung", "serverInfo", "zustand"].sort(),
    );
  });

  it("starte() ist idempotent", async () => {
    const { verbindung, server } = await bereit();
    verbindung.starte();
    await tick();
    expect(server.sockets).toHaveLength(1);
  });
});

describe("AK16 Schema-Version", () => {
  it.each([
    [20, true],
    [200, true],
    [40, false],
  ])("schema_version %i → Warnung %s, Verbindung trotzdem bereit", async (schema, warnung) => {
    const { verbindung } = await bereit({ serverInfo: { ...STANDARD_SERVER_INFO, schema_version: schema } });
    const status = verbindung.status();
    expect(status.zustand).toBe("bereit");
    if (warnung) expect(status.schemaWarnung).toMatch(/getestet ist 32–86/);
    else expect(status.schemaWarnung).toBeNull();
  });

  it("warnt, wenn der Server einen neueren Client verlangt", () => {
    expect(pruefeSchema({ serverVersion: "x", schemaVersion: 40, minSupportedSchemaVersion: 50 })).toMatch(/Clients ab Schema 50/);
  });
});
