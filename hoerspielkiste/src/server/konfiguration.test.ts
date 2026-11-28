import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  KonfigurationsFehler,
  STANDARD_OPTIONS_PFAD,
  ladeKonfiguration,
  oeffentlicheKinder,
  optionsPfad,
  pruefeKonfiguration,
} from "./konfiguration.ts";

// Ausschließlich erfundene Beispielwerte.
const GEHEIM_TOKEN_1 = "geheim-test-123";
const GEHEIM_TOKEN_2 = "test-token-kind-2";
const GEHEIM_PIN = "geheim-pin-9876";
const GEHEIM_ADMIN = "geheim-admin-token-456";
const ALLE_GEHEIMNISSE = [GEHEIM_TOKEN_1, GEHEIM_TOKEN_2, GEHEIM_PIN, GEHEIM_ADMIN];

type Optionen = Record<string, unknown>;

function gueltigeOptionen(): Optionen {
  return {
    ma_url: "http://music-assistant.example:8095",
    kinder: [
      {
        name: "Kind 1",
        farbe: "#3366CC",
        ma_token: GEHEIM_TOKEN_1,
        player_id: "player-test-1",
        provider_instance: "deezer--test-instanz-1",
      },
      {
        name: "Kind 2",
        farbe: "#CC6633",
        ma_token: GEHEIM_TOKEN_2,
        player_id: "player-test-2",
        provider_instance: "deezer--test-instanz-2",
      },
    ],
    max_lautstaerke: 60,
    admin_pin: GEHEIM_PIN,
  };
}

function kind(o: Optionen, i: number): Record<string, unknown> {
  return (o.kinder as Record<string, unknown>[])[i]!;
}

function fehlerVon(roh: unknown): KonfigurationsFehler {
  try {
    pruefeKonfiguration(roh);
  } catch (e) {
    expect(e).toBeInstanceOf(KonfigurationsFehler);
    return e as KonfigurationsFehler;
  }
  throw new Error("Erwarteter KonfigurationsFehler wurde nicht geworfen");
}

function erwarteFehler(roh: unknown, pfad: string, grund: RegExp): KonfigurationsFehler {
  const f = fehlerVon(roh);
  expect(f.message).toMatch(/^Die App-Optionen sind ungültig/);
  const treffer = f.fehler.find((z) => z.startsWith(`${pfad}:`));
  expect(treffer, `Fehler für ${pfad} erwartet, erhalten: ${f.fehler.join(" | ")}`).toBeDefined();
  expect(treffer).toMatch(grund);
  expect(f.message).toContain(treffer!);
  for (const g of ALLE_GEHEIMNISSE) expect(f.message).not.toContain(g);
  return f;
}

describe("pruefeKonfiguration – gültige Optionen", () => {
  it("liefert ein typisiertes, unveränderliches Objekt mit Kind 1 und Kind 2", () => {
    const k = pruefeKonfiguration(gueltigeOptionen());
    expect(k.maUrl).toBe("http://music-assistant.example:8095");
    expect(k.maxLautstaerke).toBe(60);
    expect(k.adminPin).toBe(GEHEIM_PIN);
    expect(k.maAdminToken).toBeUndefined();
    expect(k.kinder).toHaveLength(2);
    expect(k.kinder[0]).toEqual({
      name: "Kind 1",
      farbe: "#3366CC",
      maToken: GEHEIM_TOKEN_1,
      playerId: "player-test-1",
      providerInstance: "deezer--test-instanz-1",
    });
    expect(Object.isFrozen(k)).toBe(true);
    expect(Object.isFrozen(k.kinder)).toBe(true);
    expect(Object.isFrozen(k.kinder[0])).toBe(true);
  });

  it("akzeptiert max_lautstaerke 0 und 100", () => {
    for (const wert of [0, 100]) {
      expect(pruefeKonfiguration({ ...gueltigeOptionen(), max_lautstaerke: wert }).maxLautstaerke).toBe(wert);
    }
  });

  it("übernimmt gesetzte admin_pin und ma_admin_token; leeres ma_admin_token gilt als nicht gesetzt", () => {
    const gesetzt = pruefeKonfiguration({ ...gueltigeOptionen(), admin_pin: GEHEIM_PIN, ma_admin_token: GEHEIM_ADMIN });
    expect(gesetzt.adminPin).toBe(GEHEIM_PIN);
    expect(gesetzt.maAdminToken).toBe(GEHEIM_ADMIN);
    const leer = pruefeKonfiguration({ ...gueltigeOptionen(), ma_admin_token: "" });
    expect(leer.maAdminToken).toBeUndefined();
  });

  it("akzeptiert ws-, wss- und https-URLs sowie den HA-Standard-Hostnamen", () => {
    for (const url of ["ws://192.0.2.10:8095/ws", "wss://ma.example", "https://ma.example", "http://d5369777-music-assistant:8095"]) {
      expect(pruefeKonfiguration({ ...gueltigeOptionen(), ma_url: url }).maUrl).toBe(url);
    }
  });

  it("erlaubt ein einzelnes Kind", () => {
    const o = gueltigeOptionen();
    o.kinder = [kind(o, 0)];
    expect(pruefeKonfiguration(o).kinder).toHaveLength(1);
  });

  it("trimmt Namen und normalisiert die Farbe", () => {
    const o = gueltigeOptionen();
    kind(o, 0).name = "  Kind 1  ";
    kind(o, 0).farbe = "#a1b2c3";
    const k = pruefeKonfiguration(o);
    expect(k.kinder[0]!.name).toBe("Kind 1");
    expect(k.kinder[0]!.farbe).toBe("#A1B2C3");
  });
});

describe("pruefeKonfiguration – Fehlerfälle", () => {
  it("ma_url fehlt", () => {
    const o = gueltigeOptionen();
    delete o.ma_url;
    erwarteFehler(o, "ma_url", /fehlt/);
  });

  it("ma_url ist keine URL", () => {
    erwarteFehler({ ...gueltigeOptionen(), ma_url: "kein url" }, "ma_url", /keine gültige URL/);
  });

  it("ma_url mit falschem Protokoll", () => {
    erwarteFehler({ ...gueltigeOptionen(), ma_url: "ftp://ma.example" }, "ma_url", /http:\/\//);
  });

  it("ma_url mit Zugangsdaten wird abgelehnt, ohne sie zu nennen", () => {
    const f = erwarteFehler(
      { ...gueltigeOptionen(), ma_url: `http://nutzer:${GEHEIM_TOKEN_1}@ma.example` },
      "ma_url",
      /Zugangsdaten/,
    );
    expect(f.message).not.toContain("nutzer");
  });

  it("kinder ist leer", () => {
    erwarteFehler({ ...gueltigeOptionen(), kinder: [] }, "kinder", /leer/);
  });

  it("kinder fehlt bzw. ist keine Liste", () => {
    const o = gueltigeOptionen();
    delete o.kinder;
    erwarteFehler(o, "kinder", /fehlt/);
    erwarteFehler({ ...gueltigeOptionen(), kinder: "Kind 1" }, "kinder", /Liste/);
  });

  it("Eintrag in kinder ist kein Objekt", () => {
    erwarteFehler({ ...gueltigeOptionen(), kinder: [42] }, "kinder[0]", /Eintrag/);
  });

  it("name ist leer", () => {
    const o = gueltigeOptionen();
    kind(o, 1).name = "   ";
    erwarteFehler(o, "kinder[1].name", /darf nicht leer sein/);
  });

  it("name ist länger als 40 Zeichen", () => {
    const o = gueltigeOptionen();
    kind(o, 0).name = "K".repeat(41);
    erwarteFehler(o, "kinder[0].name", /zu lang/);
  });

  it("farbe ist ungültig (rot)", () => {
    const o = gueltigeOptionen();
    kind(o, 1).farbe = "rot";
    const f = erwarteFehler(o, "kinder[1].farbe", /#RRGGBB/);
    expect(f.message).not.toContain("rot\n");
  });

  it("farbe fehlt", () => {
    const o = gueltigeOptionen();
    delete kind(o, 0).farbe;
    erwarteFehler(o, "kinder[0].farbe", /fehlt/);
  });

  for (const feld of ["ma_token", "player_id", "provider_instance"]) {
    it(`${feld} fehlt`, () => {
      const o = gueltigeOptionen();
      delete kind(o, 0)[feld];
      erwarteFehler(o, `kinder[0].${feld}`, /fehlt/);
    });

    it(`${feld} ist leer (Standardwerte aus config.yaml)`, () => {
      const o = gueltigeOptionen();
      kind(o, 1)[feld] = "";
      erwarteFehler(o, `kinder[1].${feld}`, /darf nicht leer sein/);
    });

    it(`${feld} ist keine Zeichenkette`, () => {
      const o = gueltigeOptionen();
      kind(o, 0)[feld] = 123;
      erwarteFehler(o, `kinder[0].${feld}`, /Zeichenkette/);
    });
  }

  it("doppelte player_id", () => {
    const o = gueltigeOptionen();
    kind(o, 1).player_id = kind(o, 0).player_id;
    erwarteFehler(o, "kinder[1].player_id", /doppelt.*kinder\[0\]\.player_id/);
  });

  it("doppelte provider_instance (AK7)", () => {
    const o = gueltigeOptionen();
    kind(o, 1).provider_instance = ` ${String(kind(o, 0).provider_instance)} `;
    erwarteFehler(o, "kinder[1].provider_instance", /doppelt.*kinder\[0\]\.provider_instance/);
  });

  it("doppelter name (ohne Groß-/Kleinschreibung)", () => {
    const o = gueltigeOptionen();
    kind(o, 1).name = "kind 1";
    erwarteFehler(o, "kinder[1].name", /doppelt/);
  });

  for (const wert of [-1, 101, 60.5, "60"]) {
    it(`max_lautstaerke ${JSON.stringify(wert)} ist ungültig`, () => {
      erwarteFehler({ ...gueltigeOptionen(), max_lautstaerke: wert }, "max_lautstaerke", /ganze Zahl von 0 bis 100/);
    });
  }

  it("max_lautstaerke fehlt", () => {
    const o = gueltigeOptionen();
    delete o.max_lautstaerke;
    erwarteFehler(o, "max_lautstaerke", /fehlt/);
  });

  it("admin_pin ist Pflicht (leer, fehlend, zu kurz, zu lang) – ohne den Wert zu nennen", () => {
    const ohne = gueltigeOptionen();
    delete ohne.admin_pin;
    erwarteFehler(ohne, "admin_pin", /fehlt/);
    erwarteFehler({ ...gueltigeOptionen(), admin_pin: "" }, "admin_pin", /fehlt/);
    erwarteFehler({ ...gueltigeOptionen(), admin_pin: "123" }, "admin_pin", /4 bis 64/);
    erwarteFehler({ ...gueltigeOptionen(), admin_pin: "  12  " }, "admin_pin", /4 bis 64/);
    erwarteFehler({ ...gueltigeOptionen(), admin_pin: "x".repeat(65) }, "admin_pin", /4 bis 64/);
    expect(fehlerVon({ ...gueltigeOptionen(), admin_pin: "987" }).message).not.toContain("987");
  });

  it("admin_pin und ma_admin_token mit falschem Typ bzw. nur Leerzeichen", () => {
    erwarteFehler({ ...gueltigeOptionen(), admin_pin: 1234 }, "admin_pin", /Zeichenkette/);
    erwarteFehler({ ...gueltigeOptionen(), ma_admin_token: "   " }, "ma_admin_token", /Leerzeichen/);
  });

  it("Optionen sind kein Objekt", () => {
    for (const roh of [null, [], "x", 5]) {
      expect(fehlerVon(roh).message).toContain("JSON-Objekt");
    }
  });

  it("sammelt mehrere Fehler und gibt keine Geheimnisse oder Optionswerte preis", () => {
    const o = gueltigeOptionen();
    o.ma_url = "kein-url-wert";
    o.admin_pin = GEHEIM_PIN;
    o.ma_admin_token = GEHEIM_ADMIN;
    o.max_lautstaerke = 101;
    kind(o, 0).farbe = "rot-wert";
    kind(o, 1).player_id = kind(o, 0).player_id;
    kind(o, 1).name = "";
    const f = fehlerVon(o);
    expect(f.fehler.length).toBeGreaterThanOrEqual(4);
    expect(f.message).toContain(`(${f.fehler.length} Fehler)`);
    for (const pfad of ["ma_url", "max_lautstaerke", "kinder[0].farbe", "kinder[1].player_id", "kinder[1].name"]) {
      expect(f.fehler.some((z) => z.startsWith(`${pfad}:`))).toBe(true);
    }
    for (const verboten of [...ALLE_GEHEIMNISSE, "kein-url-wert", "rot-wert", "player-test-1", "deezer--test-instanz"]) {
      expect(f.message).not.toContain(verboten);
      expect(JSON.stringify(f)).not.toContain(verboten);
      expect(String(f.stack)).not.toContain(verboten);
    }
  });
});

describe("ladeKonfiguration und optionsPfad", () => {
  let verzeichnis: string;

  beforeEach(async () => {
    verzeichnis = await mkdtemp(join(tmpdir(), "hoerspielkiste-test-"));
  });
  afterEach(async () => {
    await rm(verzeichnis, { recursive: true, force: true });
  });

  it("liest eine gültige Datei", async () => {
    const pfad = join(verzeichnis, "options.json");
    await writeFile(pfad, JSON.stringify(gueltigeOptionen()));
    const k = await ladeKonfiguration(pfad);
    expect(k.kinder.map((x) => x.name)).toEqual(["Kind 1", "Kind 2"]);
  });

  it("meldet eine fehlende Datei auf Deutsch", async () => {
    const pfad = join(verzeichnis, "fehlt.json");
    await expect(ladeKonfiguration(pfad)).rejects.toThrow(/Datei nicht gefunden/);
    await expect(ladeKonfiguration(pfad)).rejects.toBeInstanceOf(KonfigurationsFehler);
  });

  it("meldet ungültiges JSON ohne Dateiinhalt", async () => {
    const pfad = join(verzeichnis, "options.json");
    await writeFile(pfad, `{"ma_token": "${GEHEIM_TOKEN_1}", kaputt`);
    const fehler = (await ladeKonfiguration(pfad).catch((e: unknown) => e)) as KonfigurationsFehler;
    expect(fehler).toBeInstanceOf(KonfigurationsFehler);
    expect(fehler.message).toMatch(/kein gültiges JSON/);
    expect(fehler.message).not.toContain(GEHEIM_TOKEN_1);
  });

  it("verwendet ohne Umgebungsvariable /data/options.json", () => {
    expect(STANDARD_OPTIONS_PFAD).toBe("/data/options.json");
    expect(optionsPfad({})).toBe("/data/options.json");
    expect(optionsPfad({ HOERSPIELKISTE_OPTIONS: "" })).toBe("/data/options.json");
  });

  it("liest den per HOERSPIELKISTE_OPTIONS gesetzten Pfad", async () => {
    const pfad = join(verzeichnis, "eigene.json");
    await writeFile(pfad, JSON.stringify({ ...gueltigeOptionen(), max_lautstaerke: 42 }));
    const vorher = process.env.HOERSPIELKISTE_OPTIONS;
    process.env.HOERSPIELKISTE_OPTIONS = pfad;
    try {
      expect(optionsPfad()).toBe(pfad);
      expect((await ladeKonfiguration()).maxLautstaerke).toBe(42);
    } finally {
      if (vorher === undefined) delete process.env.HOERSPIELKISTE_OPTIONS;
      else process.env.HOERSPIELKISTE_OPTIONS = vorher;
    }
  });
});

describe("oeffentlicheKinder", () => {
  it("enthält nur id, name und farbe – keine Tokens, PINs oder IDs", () => {
    const k = pruefeKonfiguration({ ...gueltigeOptionen(), admin_pin: GEHEIM_PIN, ma_admin_token: GEHEIM_ADMIN });
    const liste = oeffentlicheKinder(k);
    expect(liste).toEqual([
      { id: 0, name: "Kind 1", farbe: "#3366CC" },
      { id: 1, name: "Kind 2", farbe: "#CC6633" },
    ]);
    const json = JSON.stringify(liste);
    for (const feld of ["ma_token", "maToken", "admin_pin", "adminPin", "ma_admin_token", "maAdminToken", "player", "provider"]) {
      expect(json).not.toContain(feld);
    }
    for (const g of [...ALLE_GEHEIMNISSE, "player-test-1", "deezer--test-instanz-1"]) expect(json).not.toContain(g);
  });
});
