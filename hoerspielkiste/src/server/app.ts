import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { serveStatic } from "@hono/node-server/serve-static";
import type { FehlerAntwort, HealthAntwort, KinderAntwort, KonfigurationAntwort, OeffentlichesKind } from "../shared/api-typen.ts";
import { ENDPUNKTE } from "../shared/api-typen.ts";
import { registriereElternRouten } from "./api/eltern-routen.ts";
import { heimnetzMiddleware, socketAbsender, type AbsenderErmittler } from "./api/heimnetz.ts";
import { KindDienst, type KindMaZugang } from "./api/kind-dienst.ts";
import { registriereKinderRouten } from "./api/kinder-routen.ts";
import { LiveHub } from "./api/live.ts";
import { maHttpBasis } from "./api/medien.ts";
import { oeffentlicheKinder, type Konfiguration } from "./konfiguration.ts";
import { FotoSpeicher, fotoVerzeichnis, MAX_FOTO_BYTES } from "./fotos.ts";
import { fotoUrlFuer, kindAusPfad } from "./api/foto-routen.ts";
import type { AdminClient } from "./ma/admin-client.ts";
import { erzeugeMaClients, geheimnisseAus } from "./ma/fabrik.ts";
import { erzeugeMaskierer, maskierenderLogger, maskiereStrings, type Logger, type Maskierer } from "./maskierung.ts";

/** MA-Zugang der App (MaClients aus src/server/ma/ erfüllt das). */
export interface MaZugang {
  readonly kinder: readonly KindMaZugang[];
  readonly admin: AdminClient;
}

export interface AppOptionen {
  /** Verzeichnis mit dem Web-Build (index.html + assets). */
  webVerzeichnis: string;
  version: string;
  /** Geprüfte App-Optionen. Ohne sie gibt es nur Health und statische Dateien. */
  konfiguration?: Konfiguration;
  /** MA-Clients (Standard: aus der Konfiguration erzeugt, nicht gestartet). */
  ma?: MaZugang;
  /** Zeitquelle (für Tests). */
  jetzt?: () => number;
  /** Ziel-Logger; alle Ausgaben laufen durch den zentralen Maskierer. Standard: console. */
  logger?: Logger;
  /** Ermittelt die Socket-Absenderadresse (Standard: @hono/node-server-Adapter). */
  absender?: AbsenderErmittler;
  /** fetch für den Bildproxy (Tests). */
  holen?: typeof fetch;
  /** Ablage der Kinderfotos (Standard: HOERSPIELKISTE_DATEN bzw. /data, Unterordner fotos). */
  fotoVerzeichnis?: string;
}

/**
 * Favoriten-Schreiben ist nicht verifiziert (siehe Auftrag 4.2 Punkt 6). Solange das so ist,
 * meldet der Server es als nicht verfügbar; die Oberfläche zeigt dann kein Herz.
 */
export const FAVORITEN_SCHREIBEN_VERIFIZIERT = false;

/** Höchstgröße eines Anfragekörpers unter /api. */
export const MAX_KOERPER_BYTES = 16 * 1024;

/** Foto-Upload im Elternbereich: einziger Pfad mit größerem Körper. */
const FOTO_UPLOAD_PFAD = /^\/api\/eltern\/foto\/\d+$/;

function fehler(code: FehlerAntwort["fehler"]["code"], nachricht: string): FehlerAntwort {
  return { fehler: { code, nachricht } };
}

export function erstelleApp(optionen: AppOptionen): Hono {
  const { webVerzeichnis, version, konfiguration } = optionen;
  const jetzt = optionen.jetzt ?? Date.now;
  // Alle gesetzten Geheimnisse werden maskiert, auch sehr kurze; nur leere Werte entfallen.
  const geheimnisse = (konfiguration ? geheimnisseAus(konfiguration) : []).filter((g) => g.length > 0);
  const maskierer: Maskierer = erzeugeMaskierer(geheimnisse);
  const logger = maskierenderLogger(optionen.logger ?? console, maskierer);
  const absender = optionen.absender ?? socketAbsender;
  const app = new Hono();

  // Heimnetz-Prüfung für ALLE /api-Routen (nur Socket-Adresse, X-Forwarded-For wird ignoriert).
  app.use("/api", heimnetzMiddleware(absender));
  app.use("/api/*", heimnetzMiddleware(absender));
  const kleinerKoerper = bodyLimit({
    maxSize: MAX_KOERPER_BYTES,
    onError: (c) => c.json(fehler("UNGUELTIGE_ANFRAGE", "Die Anfrage ist zu groß."), 400),
  });
  const fotoKoerper = bodyLimit({
    maxSize: MAX_FOTO_BYTES,
    onError: (c) => c.json(fehler("UNGUELTIGE_ANFRAGE", "Das Foto ist zu groß (höchstens 2 MB)."), 400),
  });
  app.use("/api/*", (c, next) => (FOTO_UPLOAD_PFAD.test(c.req.path) ? fotoKoerper(c, next) : kleinerKoerper(c, next)));

  // Erfolgreiche JSON-Antworten unter /api/ werden vor dem Versand maskiert (Status 2xx, application/json).
  app.use("/api/*", async (c, next) => {
    await next();
    const res = c.res;
    if (res.status < 200 || res.status > 299) return;
    if (!(res.headers.get("content-type") ?? "").toLowerCase().includes("application/json")) return;
    let daten: unknown;
    try {
      daten = JSON.parse(await res.clone().text());
    } catch {
      // Fail-closed: nicht prüfbarer JSON-Text wird nicht ausgeliefert.
      logger.error("Antwort konnte nicht maskiert werden.");
      c.res = c.json(fehler("INTERNER_FEHLER", "Die Antwort konnte nicht verarbeitet werden."), 500);
      return;
    }
    const koerper = JSON.stringify(maskiereStrings(daten, geheimnisse));
    const headers = new Headers(res.headers);
    headers.delete("content-length");
    c.res = new Response(koerper, { status: res.status, statusText: res.statusText, headers });
  });

  app.get(ENDPUNKTE.health.pfad, (c) => {
    const antwort: HealthAntwort = { status: "ok", version };
    return c.json(antwort);
  });

  if (konfiguration) {
    const ma = optionen.ma ?? erzeugeMaClients(konfiguration, { logger });
    const fotos = new FotoSpeicher(optionen.fotoVerzeichnis ?? fotoVerzeichnis());
    registriereKonfiguration(app, konfiguration, ma, { jetzt, logger, maskierer, absender, version, holen: optionen.holen ?? fetch, fotos });
  }

  // Alles Unbekannte unter /api: JSON-404, nie index.html.
  app.all("/api", (c) => c.json(fehler("NICHT_GEFUNDEN", "Diese Schnittstelle gibt es nicht."), 404));
  app.all("/api/*", (c) => c.json(fehler("NICHT_GEFUNDEN", "Diese Schnittstelle gibt es nicht."), 404));

  // Caching der Oberfläche: Die Startseite (und alles ohne Hash im Namen) muss das Tablet bei jedem Laden
  // neu prüfen, sonst zeigt die App nach einem Update tagelang die alte Oberfläche. Dateien unter /assets/
  // tragen einen Inhalts-Hash im Namen und dürfen dauerhaft im Cache bleiben.
  app.use("/*", async (c, next) => {
    await next();
    if (!c.res.headers.has("Cache-Control")) {
      c.res.headers.set("Cache-Control", c.req.path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");
    }
  });

  // Statische Dateien der Oberfläche.
  app.use("/*", serveStatic({ root: webVerzeichnis }));

  // SPA-Fallback für Client-Routen (nur GET/HEAD).
  const indexPfad = join(webVerzeichnis, "index.html");
  app.on(["GET", "HEAD"], "/*", async (c) => {
    if (!existsSync(indexPfad)) {
      return c.text("Die Oberfläche wurde nicht gebaut (index.html fehlt).", 503);
    }
    return c.html(await readFile(indexPfad, "utf8"));
  });

  app.onError((err, c) => {
    logger.error("Unerwarteter Serverfehler:", err.name);
    return c.json(fehler("INTERNER_FEHLER", "Es ist ein interner Fehler aufgetreten."), 500);
  });

  return app;
}

interface Laufzeit {
  jetzt: () => number;
  logger: Logger;
  maskierer: Maskierer;
  absender: AbsenderErmittler;
  version: string;
  holen: typeof fetch;
  fotos: FotoSpeicher;
}

/** Öffentliche Kinderliste inkl. Foto-URL (mit Version gegen veraltete Browser-Caches). */
async function kinderMitFoto(konfiguration: Konfiguration, fotos: FotoSpeicher): Promise<OeffentlichesKind[]> {
  return Promise.all(
    oeffentlicheKinder(konfiguration).map(async (k) => {
      const v = await fotos.version(k.id);
      return v === undefined ? k : { ...k, fotoUrl: fotoUrlFuer(k.id, v) };
    }),
  );
}

function registriereKonfiguration(app: Hono, konfiguration: Konfiguration, ma: MaZugang, l: Laufzeit): void {
  const maBasis = maHttpBasis(konfiguration.maUrl);
  const dienste = ma.kinder.map((zugang) => {
    const kind = konfiguration.kinder[zugang.kindId];
    if (!kind) throw new Error(`MA-Zugang für unbekannte Kind-ID ${zugang.kindId}.`);
    return new KindDienst({
      zugang,
      name: kind.name,
      token: kind.maToken,
      maxLautstaerke: konfiguration.maxLautstaerke,
      maBasis,
      jetzt: l.jetzt,
    });
  });
  const hub = new LiveHub(dienste, { logger: l.logger, maskierer: l.maskierer, jetzt: l.jetzt });

  app.get(ENDPUNKTE.konfiguration.pfad, async (c) => {
    const abgleichVerfuegbar = ma.admin.konfiguriert;
    const antwort: KonfigurationAntwort = {
      kinder: await kinderMitFoto(konfiguration, l.fotos),
      maxLautstaerke: konfiguration.maxLautstaerke,
      favoritenSchreibenVerfuegbar: FAVORITEN_SCHREIBEN_VERIFIZIERT,
      abgleichVerfuegbar,
      ...(abgleichVerfuegbar ? {} : { abgleichHinweis: "In den App-Optionen ist kein ma_admin_token eingetragen." }),
    };
    return c.json(antwort);
  });

  app.get(ENDPUNKTE.kinder.pfad, async (c) => {
    const antwort: KinderAntwort = { kinder: await kinderMitFoto(konfiguration, l.fotos) };
    return c.json(antwort);
  });

  app.get(ENDPUNKTE.foto.pfad, async (c) => {
    const kind = kindAusPfad(c.req.param("kind"), konfiguration.kinder.length);
    const foto = kind === undefined ? undefined : await l.fotos.lese(kind);
    if (!foto) return c.json(fehler("NICHT_GEFUNDEN", "Für dieses Kind gibt es kein Foto."), 404);
    return new Response(foto.daten, {
      status: 200,
      headers: { "Content-Type": foto.typ, "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
    });
  });

  registriereKinderRouten(app, {
    dienste,
    hub,
    maUrl: konfiguration.maUrl,
    maskierer: l.maskierer,
    logger: l.logger,
    holen: l.holen,
    jetzt: l.jetzt,
    favoritenSchreibenVerfuegbar: FAVORITEN_SCHREIBEN_VERIFIZIERT,
  });

  registriereElternRouten(app, {
    dienste,
    admin: ma.admin,
    adminPin: konfiguration.adminPin,
    version: l.version,
    maskierer: l.maskierer,
    logger: l.logger,
    jetzt: l.jetzt,
    absender: l.absender,
    favoritenSchreibenVerfuegbar: FAVORITEN_SCHREIBEN_VERIFIZIERT,
    fotos: l.fotos,
    anzahlKinder: konfiguration.kinder.length,
  });
}
