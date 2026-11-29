/**
 * Kinder-Endpunkte gegen gemockten MA: Zuordnung, Durchsetzung (404/403), Bibliothek, Suche, Folgen,
 * Abspielen, Lautstärke, Status, Bildproxy, Favoriten, Fehlertexte.
 */
import { describe, expect, it, vi } from "vitest";
import { INSTANZ_A, INSTANZ_B, PLAYER_A, PLAYER_B, TEST_TOKEN_A, TEST_TOKEN_B, tick } from "../ma/mock-ma.ts";
import { aufbau, element, TESTNAME_A } from "./hilfen.ts";

describe("Kind-Auflösung und Durchsetzung", () => {
  it("unbekanntes Kind → 404 mit deutscher Meldung, kein MA-Befehl", async () => {
    const t = await aufbau();
    const vorher = t.befehle().length;
    for (const [m, p] of [
      ["GET", "/api/kinder/7/bibliothek"],
      ["GET", "/api/kinder/abc/suche?q=x"],
      ["POST", "/api/kinder/2/abspielen"],
      ["POST", "/api/kinder/9/lautstaerke"],
    ] as const) {
      const r = await t.anfrage(p, { method: m, headers: { "content-type": "application/json" }, body: m === "POST" ? "{}" : undefined });
      expect(r.res.status, p).toBe(404);
      expect(r.json().fehler.nachricht).toBe("Dieses Kind gibt es in der Hörspielkiste nicht.");
      expect(r.json().fehler).not.toHaveProperty("detail");
    }
    expect(t.befehle().length).toBe(vorher);
  });

  it("Abspielen mit URI der Instanz des anderen Kindes → 403, kein play_media", async () => {
    const t = await aufbau();
    const r = await t.post("/api/kinder/0/abspielen", { uri: `${INSTANZ_B}://album/b42` });
    expect(r.res.status).toBe(403);
    expect(r.json().fehler.nachricht).toBe(`Das gehört nicht zu ${TESTNAME_A}.`);
    expect(r.json().fehler).not.toHaveProperty("detail");
    expect(t.befehle().some((b) => b.command === "player_queues/play_media")).toBe(false);
  });

  it("fremder Player bzw. fremde Queue → 403, kein MA-Befehl", async () => {
    const t = await aufbau();
    const vorher = t.befehle().length;
    const fälle = [
      t.post("/api/kinder/0/lautstaerke", { lautstaerke: 20, player_id: PLAYER_B }),
      t.post("/api/kinder/0/steuerung", { aktion: "play_pause", queue_id: PLAYER_B }),
      t.post("/api/kinder/0/abspielen", { uri: `${INSTANZ_A}://album/a1`, player: PLAYER_B }),
      t.anfrage(`/api/kinder/0/jetzt-laeuft?player_id=${PLAYER_B}`),
    ];
    for (const r of await Promise.all(fälle)) expect(r.res.status).toBe(403);
    expect(t.befehle().length).toBe(vorher);
  });

  it("Kind 1 nutzt nur Token/Player/Instanz von Kind 1, Kind 2 nur die eigenen", async () => {
    const t = await aufbau();
    const vorher = t.befehle().length;
    await t.post("/api/kinder/0/abspielen", { uri: `${INSTANZ_A}://album/a1` });
    await t.post("/api/kinder/0/lautstaerke", { lautstaerke: 10 });
    await t.anfrage("/api/kinder/0/suche?q=Test");
    const kind1 = t.befehle().slice(vorher);
    expect(kind1.length).toBeGreaterThan(0);
    for (const b of kind1) {
      expect(b.token, b.command).toBe(TEST_TOKEN_A);
      if ("player_id" in b.args) expect(b.args.player_id).toBe(PLAYER_A);
      if ("queue_id" in b.args) expect(b.args.queue_id).toBe(PLAYER_A);
      if ("providers" in b.args) expect(b.args.providers).toEqual([INSTANZ_A]);
    }
    const mitte = t.befehle().length;
    await t.post("/api/kinder/1/abspielen", { uri: `${INSTANZ_B}://album/b1` });
    await t.post("/api/kinder/1/lautstaerke", { lautstaerke: 10 });
    await t.anfrage("/api/kinder/1/suche?q=Test");
    const kind2 = t.befehle().slice(mitte);
    expect(kind2.length).toBeGreaterThan(0);
    for (const b of kind2) {
      expect(b.token, b.command).toBe(TEST_TOKEN_B);
      if ("player_id" in b.args) expect(b.args.player_id).toBe(PLAYER_B);
      if ("queue_id" in b.args) expect(b.args.queue_id).toBe(PLAYER_B);
      if ("providers" in b.args) expect(b.args.providers).toEqual([INSTANZ_B]);
    }
  });
});

describe("Bibliothek, Zuletzt, Folgen, Suche", () => {
  it("Bibliothek: nur in_library der eigenen Instanz; Hörbuch und Album im selben Typ; Herz ausgeblendet", async () => {
    const t = await aufbau({
      antworten: (c) => {
        if (c === "music/albums/library_items")
          return {
            ergebnis: [
              element("nurA", { [INSTANZ_A]: true, [INSTANZ_B]: false }),
              element("nurB", { [INSTANZ_A]: false, [INSTANZ_B]: true }),
              element("beide", { [INSTANZ_A]: true, [INSTANZ_B]: true }),
            ],
          };
        if (c === "music/audiobooks/library_items") return { ergebnis: [element("hb", { [INSTANZ_A]: true }, { media_type: "audiobook" })] };
        if (c === "music/artists/library_items") return { ergebnis: [] };
        return undefined;
      },
    });
    const r = await t.anfrage("/api/kinder/0/bibliothek");
    expect(r.res.status).toBe(200);
    const body = r.json();
    expect(body.eintraege.map((e: { titel: string }) => e.titel)).toEqual(["Testfolge nurA", "Testfolge beide", "Testfolge hb"]);
    expect(new Set(body.eintraege.map((e: { art: string }) => e.art))).toEqual(new Set(["album"]));
    expect(body.favoritenSchreibenVerfuegbar).toBe(false);
    const b = (await t.anfrage("/api/kinder/1/bibliothek")).json();
    expect(b.eintraege.map((e: { titel: string }) => e.titel)).toEqual(["Testfolge nurB", "Testfolge beide"]);
  });

  it("Zuletzt gehört: gefiltert wie die Bibliothek", async () => {
    const t = await aufbau({
      antworten: (c) =>
        c === "music/recently_played_items"
          ? { ergebnis: [element("z1", { [INSTANZ_A]: true }), element("z2", { [INSTANZ_B]: true }), element("z3", { [INSTANZ_A]: false })] }
          : undefined,
    });
    const body = (await t.anfrage("/api/kinder/0/zuletzt")).json();
    expect(body.eintraege.map((e: { titel: string }) => e.titel)).toEqual(["Testfolge z1"]);
  });

  it("Folgenliste: höchste Nummer zuerst (Standard) bzw. umgekehrt", async () => {
    const folgen = [3, 12, 1].map((n) => element(`f${n}`, { [INSTANZ_A]: true }, { name: `Folge ${n}: Testabenteuer` }));
    const t = await aufbau({
      antworten: (c, a) => {
        if (c === "music/item_by_uri" && String(a.uri).includes("artist"))
          return { ergebnis: element("r1", { [INSTANZ_A]: true }, { media_type: "artist", name: "testreihe" }) };
        if (c === "music/artists/artist_albums") return { ergebnis: [...folgen, element("fremd", { [INSTANZ_B]: true })] };
        return undefined;
      },
    });
    const uri = encodeURIComponent(`${INSTANZ_A}://artist/r1`);
    const nummern = (b: Record<string, any>) => b.folgen.map((f: { folgenNummer: number }) => f.folgenNummer);
    const standard = (await t.anfrage(`/api/kinder/0/folgen?uri=${uri}`)).json();
    expect(standard.reihenfolge).toBe("neueste");
    expect(nummern(standard)).toEqual([12, 3, 1]);
    expect(nummern((await t.anfrage(`/api/kinder/0/folgen?uri=${uri}&reihenfolge=aelteste`)).json())).toEqual([1, 3, 12]);
    expect((await t.anfrage(`/api/kinder/0/folgen?uri=${uri}&reihenfolge=quatsch`)).res.status).toBe(400);
  });

  it("Suche: providers=[Instanz des Kindes], fremde Treffer fehlen, Gruppen in fester Reihenfolge", async () => {
    const t = await aufbau({
      antworten: (c) =>
        c === "music/search"
          ? {
              ergebnis: {
                tracks: [element("t1", { [INSTANZ_A]: true }, { media_type: "track" })],
                artists: [element("i1", { [INSTANZ_A]: true }, { media_type: "artist" }), element("i2", { [INSTANZ_B]: true }, { media_type: "artist" })],
                albums: [element("a1", { [INSTANZ_A]: true }), element("a2", { [INSTANZ_B]: true })],
                audiobooks: [element("h1", { [INSTANZ_A]: true }, { media_type: "audiobook" })],
              },
            }
          : undefined,
    });
    const r = await t.anfrage("/api/kinder/0/suche?q=Test");
    expect(r.res.status).toBe(200);
    const such = t.befehle().filter((b) => b.command === "music/search");
    expect(such).toHaveLength(1);
    expect(such[0]!.args.providers).toEqual([INSTANZ_A]);
    const body = r.json();
    expect(Object.keys(body)).toEqual(["kind", "alben", "reihen", "titel"]);
    expect(body.alben.map((e: { titel: string }) => e.titel)).toEqual(["Testfolge a1", "Testfolge h1"]);
    expect(body.reihen.map((e: { titel: string }) => e.titel)).toEqual(["Testfolge i1"]);
    expect(body.titel.map((e: { titel: string }) => e.titel)).toEqual(["Testfolge t1"]);
    expect(r.text).not.toContain(INSTANZ_B);

    const vorher = t.befehle().length;
    const leer = (await t.anfrage("/api/kinder/0/suche?q=%20")).json();
    expect(leer).toEqual({ kind: 0, alben: [], reihen: [], titel: [] });
    expect(t.befehle().length).toBe(vorher);
  });
});

describe("Wiedergabe", () => {
  it("Abspielen: play_media mit replace, shuffle false, ohne radio_mode; Autoplay aus", async () => {
    const t = await aufbau();
    const vorher = t.befehle().length;
    const r = await t.post("/api/kinder/0/abspielen", { uri: `${INSTANZ_A}://album/a7` });
    expect(r.res.status).toBe(200);
    expect(r.json()).toEqual({ kind: 0, gestartet: true });
    const neu = t.befehle().slice(vorher);
    const play = neu.find((b) => b.command === "player_queues/play_media")!;
    expect(play.args).toEqual({ queue_id: PLAYER_A, media: `${INSTANZ_A}://album/${INSTANZ_A}-a7`, option: "replace", shuffle: false });
    expect(play.args).not.toHaveProperty("radio_mode");
    const autoplay = neu.find((b) => b.command === "player_queues/dont_stop_the_music")!;
    expect(autoplay.args).toEqual({ queue_id: PLAYER_A, dont_stop_the_music_enabled: false });
    expect(neu.indexOf(autoplay)).toBeGreaterThan(neu.indexOf(play));
    expect(neu.some((b) => b.command.includes("crossfade"))).toBe(false);
  });

  it("Lautstärke: 95 → 60 (max), -5 → 0, 'abc' → 400 ohne MA-Aufruf; Player wird vorher geprüft", async () => {
    const t = await aufbau();
    const gesendet = () => t.befehle().filter((b) => b.command === "players/cmd/volume_set").map((b) => b.args);
    const r = await t.post("/api/kinder/0/lautstaerke", { lautstaerke: 95 });
    expect(r.json()).toEqual({ kind: 0, lautstaerke: 60, maxLautstaerke: 60, begrenzt: true });
    await t.post("/api/kinder/0/lautstaerke", { lautstaerke: -5 });
    expect(gesendet()).toEqual([
      { player_id: PLAYER_A, volume_level: 60 },
      { player_id: PLAYER_A, volume_level: 0 },
    ]);
    const idx = t.befehle().findIndex((b) => b.command === "players/cmd/volume_set");
    expect(t.befehle()[idx - 1]).toMatchObject({ command: "players/get", args: { player_id: PLAYER_A } });

    const vorher = t.befehle().length;
    const falsch = await t.post("/api/kinder/0/lautstaerke", { lautstaerke: "abc" });
    expect(falsch.res.status).toBe(400);
    expect(falsch.json().fehler.nachricht).toMatch(/Zahl/);
    expect(t.befehle().length).toBe(vorher);
  });

  it("Lautstärke: liefert MA einen anderen Player, wird nichts gesetzt (403)", async () => {
    const t = await aufbau({ antworten: (c) => (c === "players/get" ? { ergebnis: { player_id: PLAYER_B, available: true } } : undefined) });
    const r = await t.post("/api/kinder/0/lautstaerke", { lautstaerke: 10 });
    expect(r.res.status).toBe(403);
    expect(t.befehle().some((b) => b.command === "players/cmd/volume_set")).toBe(false);
  });

  it("Steuerung: play/pause, weiter, zurück, springen nur auf der Queue des Kindes", async () => {
    const t = await aufbau();
    for (const body of [{ aktion: "play_pause" }, { aktion: "weiter" }, { aktion: "zurueck" }, { aktion: "springen", positionSekunden: 90 }]) {
      expect((await t.post("/api/kinder/1/steuerung", body)).res.status).toBe(200);
    }
    const q = t.befehle().filter((b) => /play_pause|next|previous|seek/.test(b.command));
    expect(q.map((b) => b.command)).toEqual(["player_queues/play_pause", "player_queues/next", "player_queues/previous", "player_queues/seek"]);
    for (const b of q) expect(b.args.queue_id).toBe(PLAYER_B);
    expect(q[3]!.args.position).toBe(90);
    expect((await t.post("/api/kinder/1/steuerung", { aktion: "springen", positionSekunden: -1 })).res.status).toBe(400);
  });

  it("Status: Fortschritt über die ganze Folge, wenn Dauern und Queue-Position bekannt", async () => {
    const album = { uri: `${INSTANZ_A}://album/x`, name: "folge-5", item_id: "x" };
    const item = (n: number) => ({ queue_item_id: `i${n}`, name: `Kapitel ${n}`, duration: 100, media_item: { media_type: "track", name: `Kapitel ${n}`, uri: `t${n}`, album } });
    const t = await aufbau({
      antworten: (c) => {
        if (c === "player_queues/get_active_queue")
          return { ergebnis: { queue_id: PLAYER_A, state: "playing", current_index: 2, elapsed_time: 30, current_item: item(3) } };
        if (c === "player_queues/items") return { ergebnis: [item(1), item(2), item(3), item(4)] };
        return undefined;
      },
    });
    const body = (await t.anfrage("/api/kinder/0/jetzt-laeuft")).json();
    expect(body).toMatchObject({ fortschrittBezug: "folge", fortschrittSekunden: 230, dauerSekunden: 400, zustand: "spielt", lautstaerke: 30, maxLautstaerke: 60 });
    expect(body.titel.titel).toBe("Kapitel 3");
    expect(body.folge.titel).toBe("folge-5");
  });

  it("Status: ohne Queue-Elemente Track-Fortschritt mit Kennzeichnung", async () => {
    const t = await aufbau({
      antworten: (c) =>
        c === "player_queues/get_active_queue"
          ? { ergebnis: { queue_id: PLAYER_A, state: "paused", elapsed_time: 12, current_item: { name: "einzeltitel", duration: 200 } } }
          : c === "player_queues/items"
            ? { ergebnis: [] }
            : undefined,
    });
    const body = (await t.anfrage("/api/kinder/0/jetzt-laeuft")).json();
    expect(body).toMatchObject({ fortschrittBezug: "titel", fortschrittSekunden: 12, dauerSekunden: 200, zustand: "pausiert" });
  });
});

describe("Bildproxy und Favoriten", () => {
  it("lädt nur /imageproxy/<proxy_id> vom MA-Host, Token nur serverseitig", async () => {
    const holen = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/png" } }));
    const t = await aufbau({ holen: holen as unknown as typeof fetch });
    const id = "ab".repeat(32);
    const ok = await t.anfrage(`/api/kinder/0/bild?id=${id}`);
    expect(ok.res.status).toBe(200);
    expect(ok.res.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await ok.res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    const [url, init] = holen.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`http://ma-testhost:8095/imageproxy/${id}?size=256`);
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TEST_TOKEN_A}`);
    expect(ok.text + JSON.stringify([...ok.res.headers.entries()])).not.toContain(TEST_TOKEN_A);

    // Keine URLs mehr vom Browser, nur gültige proxy_ids (64 Hex-Zeichen).
    for (const falsch of ["", "abc", "zz".repeat(32), "../api", `${id}/x`, encodeURIComponent("http://anderer-host/imageproxy/" + id)]) {
      const r = await t.anfrage(`/api/kinder/0/bild?id=${falsch}`);
      expect(r.res.status, falsch).toBe(400);
    }
    const ohne = await t.anfrage(`/api/kinder/0/bild?url=${encodeURIComponent("http://ma-testhost:8095/imageproxy?path=x")}`);
    expect(ohne.res.status).toBe(400);
    expect(holen).toHaveBeenCalledTimes(1);
  });

  it("Favorit: standardmäßig 'nicht verfügbar' mit Grund, Herz ausgeblendet, kein MA-Befehl", async () => {
    const t = await aufbau();
    const vorher = t.befehle().length;
    const r = await t.post("/api/kinder/0/favorit", { uri: `${INSTANZ_A}://album/a1`, favorit: true });
    expect(r.res.status).toBe(503);
    expect(r.json().fehler.code).toBe("FUNKTION_NICHT_VERFUEGBAR");
    expect(r.json().fehler.nachricht).toMatch(/noch nicht/);
    expect(t.befehle().length).toBe(vorher);
    expect((await t.anfrage("/api/konfiguration")).json().favoritenSchreibenVerfuegbar).toBe(false);
  });
});

describe("Fehlertexte", () => {
  it("MA nicht verbunden: Kinder-Endpunkt ohne Detail, Eltern-Status mit Detail", async () => {
    const t = await aufbau({ starten: false, konfig: { adminPin: undefined } });
    const r = await t.anfrage("/api/kinder/0/bibliothek");
    expect(r.res.status).toBe(503);
    expect(r.json()).toEqual({ fehler: { code: "MA_NICHT_ERREICHBAR", nachricht: "Music Assistant ist gerade nicht erreichbar." } });
    const s = (await t.anfrage("/api/eltern/status")).json();
    expect(s.ma.verbunden).toBe(false);
    expect(s.maFehler.nachricht).toBe("Music Assistant ist gerade nicht erreichbar.");
    expect(typeof s.maFehler.detail).toBe("string");
  });

  it("Player-Timeout: 'Der Lautsprecher von <Name> antwortet nicht'", async () => {
    const t = await aufbau({ antworten: (c) => (c === "players/get" ? "still" : undefined) });
    const laufend = t.post("/api/kinder/0/lautstaerke", { lautstaerke: 10 });
    await tick(20);
    t.zeit.vorspulen(31_000);
    const r = await laufend;
    expect(r.res.status).toBe(503);
    expect(r.json()).toEqual({ fehler: { code: "PLAYER_NICHT_ERREICHBAR", nachricht: `Der Lautsprecher von ${TESTNAME_A} antwortet nicht.` } });
  });

  it("MA-Fehlermeldung mit Geheimnis erscheint weder in Antwort noch im Log", async () => {
    const t = await aufbau({ antworten: (c) => (c === "music/search" ? { fehler: { code: 999, details: `kaputt ${TEST_TOKEN_A}` } } : undefined) });
    const r = await t.anfrage("/api/kinder/0/suche?q=Test");
    expect(r.res.status).toBe(502);
    expect(r.json().fehler).not.toHaveProperty("detail");
    expect([r.text, ...t.ausgaben].join("\n")).not.toContain(TEST_TOKEN_A);
  });
});
