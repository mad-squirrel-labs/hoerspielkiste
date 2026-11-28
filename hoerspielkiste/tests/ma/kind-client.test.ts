import { describe, expect, it } from "vitest";
import { ADMIN_NICHT_KONFIGURIERT_GRUND } from "../../src/server/ma/admin-client.ts";
import { MA_BEFEHLE } from "../../src/server/ma/befehle.ts";
import { erzeugeMaClients, geheimnisseAus, wsUrlAusMaUrl } from "../../src/server/ma/fabrik.ts";
import { MaEingabeFehler, MaKonfigurationsFehler, MaZugriffsFehler } from "../../src/server/ma/fehler.ts";
import {
  FakeZeitgeber,
  INSTANZ_A,
  INSTANZ_B,
  MockMaServer,
  PLAYER_A,
  PLAYER_B,
  STANDARD_SERVER_INFO,
  TEST_ADMIN_TOKEN,
  TEST_KONFIG,
  TEST_TOKEN_A,
  TEST_TOKEN_B,
  tick,
} from "./mock-ma.ts";
import type { MockOptionen } from "./mock-ma.ts";

async function aufbau(mock: MockOptionen = {}, konfig: typeof TEST_KONFIG | Omit<typeof TEST_KONFIG, "maAdminToken"> = TEST_KONFIG) {
  const server = new MockMaServer(mock);
  const zeit = new FakeZeitgeber();
  const clients = erzeugeMaClients(konfig, { socketFabrik: server.fabrik, zeitgeber: zeit, zufall: () => 0 });
  clients.starteAlle();
  await tick();
  const kindA = clients.kinder[0]!.client;
  const kindB = clients.kinder[1]!.client;
  const befehleSeitStart = server.befehle.length;
  return { server, zeit, clients, kindA, kindB, befehleSeitStart };
}

function socketMitToken(server: MockMaServer, token: string) {
  return server.sockets.filter((s) => (s.gesendet[0]?.args as { token?: string } | undefined)?.token === token);
}

const el = (instanz: string, id: string, inLibrary = true) => ({
  item_id: id,
  provider: instanz,
  name: `Testelement ${id}`,
  uri: `${instanz}://album/${id}`,
  media_type: "album",
  provider_mappings: [{ item_id: id, provider_domain: "deezer", provider_instance: instanz, in_library: inLibrary }],
});

describe("Fabrik", () => {
  it.each([
    ["http://ma-testhost:8095", "ws://ma-testhost:8095/ws"],
    ["https://ma-testhost:8095/", "wss://ma-testhost:8095/ws"],
    ["http://ma-testhost:8095/irgendwas", "ws://ma-testhost:8095/ws"],
    ["ws://ma-testhost", "ws://ma-testhost/ws"],
  ])("leitet %s → %s ab", (ein, aus) => {
    expect(wsUrlAusMaUrl(ein)).toBe(aus);
  });

  it.each(["kein url", "ftp://ma-testhost", "http://nutzer:geheim@ma-testhost:8095"])("weist %s verständlich ab", (url) => {
    expect(() => wsUrlAusMaUrl(url)).toThrow(MaKonfigurationsFehler);
    try {
      wsUrlAusMaUrl(url);
    } catch (e) {
      expect((e as Error).message).not.toContain("geheim");
    }
  });

  it("erzeugt pro Kind eine eigene Verbindung mit dessen Token plus Admin-Verbindung", async () => {
    const { server, clients } = await aufbau();
    expect(server.sockets.map((s) => s.url)).toEqual(Array(3).fill("ws://ma-testhost:8095/ws"));
    expect(socketMitToken(server, TEST_TOKEN_A)).toHaveLength(1);
    expect(socketMitToken(server, TEST_TOKEN_B)).toHaveLength(1);
    expect(socketMitToken(server, TEST_ADMIN_TOKEN)).toHaveLength(1);
    expect(clients.kinder.map((k) => k.verbindung.status().zustand)).toEqual(["bereit", "bereit"]);
    expect(clients.kinder.map((k) => k.verbindung.status().name)).toEqual(["Kind 1", "Kind 2"]);
    expect(geheimnisseAus(TEST_KONFIG)).toHaveLength(4);
    clients.schliesseAlle();
  });
});

describe("AK11 Suche", () => {
  it("sendet immer providers:[Instanz], media_types, limit und filtert fremde Ergebnisse", async () => {
    const { server, kindA } = await aufbau({
      antworten: () => ({
        ergebnis: {
          albums: [el(INSTANZ_A, "a1"), el(INSTANZ_B, "b1"), el(INSTANZ_A, "a2", false)],
          audiobooks: [el(INSTANZ_B, "b2")],
          artists: [],
          tracks: [{ item_id: "t", provider: "x", name: "ohne", uri: "library://track/1", media_type: "track" }],
        },
      }),
    });
    const ergebnis = await kindA.suche.suche("Testhörspiel", { mediaTypes: ["album", "audiobook"], limit: 10 });
    const befehl = server.befehle.find((b) => b.command === MA_BEFEHLE.suche)!;
    expect(befehl.args).toEqual({
      search_query: "Testhörspiel",
      media_types: ["album", "audiobook"],
      limit: 10,
      library_only: false,
      providers: [INSTANZ_A],
    });
    expect(socketMitToken(server, TEST_TOKEN_A)[0]!.befehle).toContainEqual(befehl);
    expect(ergebnis.albums.map((a) => a.item_id)).toEqual(["a1", "a2"]);
    expect(ergebnis.audiobooks).toEqual([]);
    expect(ergebnis.tracks).toEqual([]);
    expect(ergebnis.podcasts).toEqual([]);
  });

  it("jeder Suchaufruf von Kind B nutzt Instanz B", async () => {
    const { server, kindB } = await aufbau({ antworten: () => ({ ergebnis: {} }) });
    await kindB.suche.suche("eins", { mediaTypes: ["album"] });
    await kindB.suche.suche("zwei", { mediaTypes: ["track"], limit: 3 });
    const suchen = server.befehle.filter((b) => b.command === MA_BEFEHLE.suche);
    expect(suchen).toHaveLength(2);
    for (const s of suchen) {
      const args = s.args as Record<string, unknown>;
      expect(args.providers).toEqual([INSTANZ_B]);
      expect(args.media_types).toBeDefined();
      expect(args.limit).toBeTypeOf("number");
    }
  });

  it("leerer Suchbegriff wird ohne Senden abgewiesen", async () => {
    const { server, kindA, befehleSeitStart } = await aufbau();
    await expect(kindA.suche.suche("  ", { mediaTypes: ["album"] })).rejects.toBeInstanceOf(MaEingabeFehler);
    expect(server.befehle).toHaveLength(befehleSeitStart);
  });

  it("item_by_uri weist Elemente fremder Instanzen ab", async () => {
    const { kindA } = await aufbau({ antworten: (_c, args) => ({ ergebnis: el(String(args.uri).startsWith(INSTANZ_A) ? INSTANZ_A : INSTANZ_B, "x") }) });
    await expect(kindA.suche.elementPerUri(`${INSTANZ_A}://album/x`)).resolves.toMatchObject({ provider: INSTANZ_A });
    await expect(kindA.suche.elementPerUri(`${INSTANZ_B}://album/x`)).rejects.toBeInstanceOf(MaZugriffsFehler);
  });
});

describe("Bibliothekslisten", () => {
  it("filtern pro Instanz anhand provider_mappings", async () => {
    const liste = [el(INSTANZ_A, "1"), el(INSTANZ_B, "2"), el(INSTANZ_A, "3", false)];
    const { server, kindA, kindB } = await aufbau({ antworten: () => ({ ergebnis: liste }) });
    expect((await kindA.bibliothek.alben()).map((e) => e.item_id)).toEqual(["1"]);
    expect((await kindB.bibliothek.hoerbuecher()).map((e) => e.item_id)).toEqual(["2"]);
    expect((await kindA.bibliothek.interpreten({ favorite: true, limit: 50 })).map((e) => e.item_id)).toEqual(["1"]);
    expect(server.befehle.map((b) => b.command)).toEqual([
      MA_BEFEHLE.bibliothekAlben,
      MA_BEFEHLE.bibliothekHoerbuecher,
      MA_BEFEHLE.bibliothekInterpreten,
    ]);
    expect(server.befehle[2]!.args).toEqual({ limit: 50, offset: 0, favorite: true });
  });

  it("Alben eines Interpreten / Titel eines Albums, Verlauf und Favoriten senden die richtigen Befehle", async () => {
    const { server, kindA } = await aufbau({ antworten: () => ({ ergebnis: [el(INSTANZ_A, "1"), el(INSTANZ_B, "2")] }) });
    expect(await kindA.bibliothek.albenEinesInterpreten("7", INSTANZ_A)).toHaveLength(1);
    expect(await kindA.bibliothek.titelEinesAlbums("8", INSTANZ_A)).toHaveLength(1);
    await kindA.bibliothek.zuletztGespielt(5);
    await kindA.bibliothek.inBearbeitung(5);
    await kindA.bibliothek.favoritSetzen(`${INSTANZ_A}://album/1`);
    await kindA.bibliothek.favoritEntfernen("album", 12);
    expect(server.befehle.map((b) => [b.command, b.args])).toEqual([
      [MA_BEFEHLE.albenEinesInterpreten, { item_id: "7", provider_instance_id_or_domain: INSTANZ_A }],
      [MA_BEFEHLE.titelEinesAlbums, { item_id: "8", provider_instance_id_or_domain: INSTANZ_A, in_library_only: false }],
      [MA_BEFEHLE.zuletztGespielt, { limit: 5 }],
      [MA_BEFEHLE.inBearbeitung, { limit: 5 }],
      [MA_BEFEHLE.favoritSetzen, { item: `${INSTANZ_A}://album/1` }],
      [MA_BEFEHLE.favoritEntfernen, { media_type: "album", library_item_id: 12 }],
    ]);
  });
});

describe("AK13 Abspielen", () => {
  it("play_media mit replace/shuffle false ohne radio_mode, danach Autoplay aus (2.10), kein Crossfade", async () => {
    const { server, kindA } = await aufbau();
    await kindA.wiedergabe.abspielen(PLAYER_A, `${INSTANZ_A}://album/1`);
    const [play, autoplay, ...rest] = server.befehle;
    expect(play!.command).toBe(MA_BEFEHLE.abspielen);
    expect(play!.args).toEqual({ queue_id: PLAYER_A, media: `${INSTANZ_A}://album/1`, option: "replace", shuffle: false });
    expect(play!.args).not.toHaveProperty("radio_mode");
    expect(autoplay!.command).toBe("player_queues/dont_stop_the_music");
    expect(autoplay!.args).toEqual({ queue_id: PLAYER_A, dont_stop_the_music_enabled: false });
    expect(rest).toEqual([]);
    expect(server.alleGesendet.some((n) => String(n.command).includes("crossfade"))).toBe(false);
  });

  it("Review-Befund: Medien fremder Instanzen oder unbekannter Formate werden ohne Senden abgewiesen", async () => {
    const { server, kindA, befehleSeitStart } = await aufbau();
    await expect(kindA.wiedergabe.abspielen(PLAYER_A, `${INSTANZ_B}://album/1`)).rejects.toBeInstanceOf(MaZugriffsFehler);
    await expect(kindA.wiedergabe.abspielen(PLAYER_A, [`${INSTANZ_A}://track/1`, `${INSTANZ_B}://track/2`])).rejects.toBeInstanceOf(
      MaZugriffsFehler,
    );
    await expect(kindA.wiedergabe.abspielen(PLAYER_A, "kein-uri-format")).rejects.toBeInstanceOf(MaZugriffsFehler);
    expect(server.befehle).toHaveLength(befehleSeitStart);
  });

  it("Review-Befund: library://-URIs werden per item_by_uri über provider_mappings geprüft", async () => {
    const { server, kindA } = await aufbau({
      antworten: (c, args) =>
        c === MA_BEFEHLE.elementPerUri
          ? { ergebnis: el(String(args.uri).endsWith("/1") ? INSTANZ_A : INSTANZ_B, "x") }
          : { ergebnis: null },
    });
    await kindA.wiedergabe.abspielen(PLAYER_A, "library://album/1");
    expect(server.befehle.map((b) => b.command)).toEqual([MA_BEFEHLE.elementPerUri, MA_BEFEHLE.abspielen, MA_BEFEHLE.autoplay210]);
    await expect(kindA.wiedergabe.abspielen(PLAYER_A, "library://album/2")).rejects.toBeInstanceOf(MaZugriffsFehler);
    expect(server.befehle.map((b) => b.command)).toHaveLength(4);
    expect(server.befehle[3]!.command).toBe(MA_BEFEHLE.elementPerUri);
  });

  it("ab Schema 101 wird player_queues/autoplay genutzt", async () => {
    const { server, kindA } = await aufbau({ serverInfo: { ...STANDARD_SERVER_INFO, schema_version: 101 } });
    await kindA.wiedergabe.abspielen(PLAYER_A, [`${INSTANZ_A}://track/1`, `${INSTANZ_A}://track/2`]);
    expect(server.befehle[0]!.args).toMatchObject({ media: [`${INSTANZ_A}://track/1`, `${INSTANZ_A}://track/2`] });
    expect(server.befehle[1]).toMatchObject({ command: "player_queues/autoplay", args: { queue_id: PLAYER_A, autoplay_enabled: false } });
  });

  it("schlägt play_media fehl, wird kein Autoplay-Befehl gesendet", async () => {
    const { server, kindA } = await aufbau({ antworten: () => ({ fehler: { code: 999, details: "Testfehler" } }) });
    await expect(kindA.wiedergabe.abspielen(PLAYER_A, `${INSTANZ_A}://album/1`)).rejects.toThrow(/Testfehler/);
    expect(server.befehle).toHaveLength(1);
  });

  it("Steuerbefehle senden die queue_id", async () => {
    const { server, kindA } = await aufbau();
    const w = kindA.wiedergabe;
    await w.playPause(PLAYER_A);
    await w.weiter(PLAYER_A);
    await w.zurueck(PLAYER_A);
    await w.stopp(PLAYER_A);
    await w.springen(PLAYER_A, 42);
    expect(server.befehle.map((b) => [b.command, b.args])).toEqual([
      [MA_BEFEHLE.playPause, { queue_id: PLAYER_A }],
      [MA_BEFEHLE.weiter, { queue_id: PLAYER_A }],
      [MA_BEFEHLE.zurueck, { queue_id: PLAYER_A }],
      [MA_BEFEHLE.stopp, { queue_id: PLAYER_A }],
      [MA_BEFEHLE.springen, { queue_id: PLAYER_A, position: 42 }],
    ]);
  });
});

describe("AK12/AK14/AK15 Schutz", () => {
  it("fremde player_id/queue_id → Zugriffsfehler ohne Senden", async () => {
    const { server, kindA, befehleSeitStart } = await aufbau();
    const w = kindA.wiedergabe;
    const versuche = [
      () => w.player(PLAYER_B),
      () => w.lautstaerkeSetzen(PLAYER_B, 10),
      () => w.queue(PLAYER_B),
      () => w.queueElemente(PLAYER_B),
      () => w.aktiveQueue(PLAYER_B),
      () => w.abspielen(PLAYER_B, `${INSTANZ_A}://album/1`),
      () => w.playPause(PLAYER_B),
      () => w.weiter(PLAYER_B),
      () => w.zurueck(PLAYER_B),
      () => w.stopp(PLAYER_B),
      () => w.springen(PLAYER_B, 1),
      () => w.autoplayAus(PLAYER_B),
    ];
    for (const v of versuche) await expect(v()).rejects.toBeInstanceOf(MaZugriffsFehler);
    expect(server.befehle).toHaveLength(befehleSeitStart);
  });

  it("eine von get_active_queue gelieferte Queue-ID wird zugelassen", async () => {
    const { kindA } = await aufbau({ antworten: (c) => ({ ergebnis: c === MA_BEFEHLE.aktiveQueue ? { queue_id: "gruppe-test" } : {} }) });
    await expect(kindA.wiedergabe.queue("gruppe-test")).rejects.toBeInstanceOf(MaZugriffsFehler);
    await kindA.wiedergabe.aktiveQueue();
    await expect(kindA.wiedergabe.queue("gruppe-test")).resolves.toEqual({});
  });

  it("players/all liefert nur den eigenen Player", async () => {
    const { kindA } = await aufbau({ antworten: () => ({ ergebnis: [{ player_id: PLAYER_A }, { player_id: PLAYER_B }] }) });
    expect(await kindA.wiedergabe.alleEigenenPlayer()).toEqual([{ player_id: PLAYER_A }]);
  });

  it("Lautstärke: sendet player_id und volume_level, ungültige Werte ohne Senden abgewiesen", async () => {
    const { server, kindA, befehleSeitStart } = await aufbau();
    for (const wert of [-1, 101, 50.5, Number.NaN]) {
      await expect(kindA.wiedergabe.lautstaerkeSetzen(PLAYER_A, wert)).rejects.toBeInstanceOf(MaEingabeFehler);
    }
    expect(server.befehle).toHaveLength(befehleSeitStart);
    await kindA.wiedergabe.lautstaerkeSetzen(PLAYER_A, 0);
    await kindA.wiedergabe.lautstaerkeSetzen(PLAYER_A, 100);
    expect(server.befehle.map((b) => [b.command, b.args])).toEqual([
      [MA_BEFEHLE.lautstaerkeSetzen, { player_id: PLAYER_A, volume_level: 0 }],
      [MA_BEFEHLE.lautstaerkeSetzen, { player_id: PLAYER_A, volume_level: 100 }],
    ]);
    expect(socketMitToken(server, TEST_TOKEN_A)[0]!.befehle).toHaveLength(2);
  });

  it("AK14 sync läuft nur über die Admin-Verbindung; andere Befehle werden ohne Senden abgewiesen", async () => {
    const { server, clients } = await aufbau();
    expect(await clients.admin.sync({ providers: [INSTANZ_A] })).toEqual({ status: "gestartet" });
    const admin = socketMitToken(server, TEST_ADMIN_TOKEN)[0]!;
    expect(admin.befehle).toEqual([expect.objectContaining({ command: MA_BEFEHLE.abgleich, args: { providers: [INSTANZ_A] } })]);
    await expect(clients.admin.sendeBefehl(MA_BEFEHLE.playerAlle)).rejects.toBeInstanceOf(MaZugriffsFehler);
    expect(admin.befehle).toHaveLength(1);
    expect(socketMitToken(server, TEST_TOKEN_A)[0]!.befehle).toHaveLength(0);
  });

  it("Review-Befund: auch direkter Zugriff auf die Admin-Verbindung sendet nur music/sync", async () => {
    const { server, clients } = await aufbau();
    const admin = socketMitToken(server, TEST_ADMIN_TOKEN)[0]!;
    for (const befehl of [MA_BEFEHLE.playerAlle, MA_BEFEHLE.suche, MA_BEFEHLE.abspielen]) {
      await expect(clients.adminVerbindung!.sende(befehl, {})).rejects.toBeInstanceOf(MaZugriffsFehler);
    }
    expect(admin.befehle).toHaveLength(0);
    await clients.adminVerbindung!.sende(MA_BEFEHLE.abgleich, {});
    expect(admin.befehle.map((b) => b.command)).toEqual([MA_BEFEHLE.abgleich]);
  });

  it("AK14 ohne ma_admin_token: sync → 'nicht konfiguriert', kein Kinder-Token wird genutzt", async () => {
    const { maAdminToken: _weg, ...ohneAdmin } = TEST_KONFIG;
    const { server, clients } = await aufbau({}, ohneAdmin);
    expect(clients.adminVerbindung).toBeNull();
    expect(server.sockets).toHaveLength(2);
    expect(await clients.admin.sync()).toEqual({ status: "nicht konfiguriert", grund: ADMIN_NICHT_KONFIGURIERT_GRUND });
    expect(server.befehle).toHaveLength(0);
  });
});
