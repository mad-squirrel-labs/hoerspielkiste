import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { serveStatic } from "@hono/node-server/serve-static";
import type { FehlerAntwort, HealthAntwort, KinderAntwort, KonfigurationAntwort } from "../shared/api-typen.ts";
import { ENDPUNKTE } from "../shared/api-typen.ts";
import { registriereElternRouten } from "./api/eltern-routen.ts";
import { heimnetzMiddleware, socketAbsender, type AbsenderErmittler } from "./api/heimnetz.ts";
import { KindDienst, type KindMaZugang } from "./api/kind-dienst.ts";
import { registriereKinderRouten } from "./api/kinder-routen.ts";
import { LiveHub } from "./api/live.ts";
import { maHttpBasis } from "./api/medien.ts";
import { oeffentlicheKinder, type Konfiguration } from "./konfiguration.ts";
import type { AdminClient } from "./ma/admin-client.ts";
import { erzeugeMaClients, geheimnisseAus } from "./ma/fabrik.ts";
import { erzeugeMaskierer, maskierenderLogger, type Logger, type Maskierer } from "./maskierung.ts";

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
}

/**
 * Favoriten-Schreiben ist nicht verifiziert (siehe Auftrag 4.2 Punkt 6). Solange das so ist,
 * meldet der Server es als nicht verfügbar; die Oberfläche zeigt dann kein Herz.
 */
export const FAVORITEN_SCHREIBEN_VERIFIZIERT = false;

/** Höchstgröße eines Anfragekörpers unter /api. */
export const MAX_KOERPER_BYTES = 16 * 1024;

function fehler(code: FehlerAntwort["fehler"]["code"], nachricht: string): FehlerAntwort {
  return { fehler: { code, nachricht } };
}

export function erstelleApp(optionen: AppOptionen): Hono {
  const { webVerzeichnis, version, konfiguration } = optionen;
  const jetzt = optionen.jetzt ?? Date.now;
  const maskierer: Maskierer = erzeugeMaskierer(konfiguration ? geheimnisseAus(konfiguration) : []);
  const logger = maskierenderLogger(optionen.logger ?? console, maskierer);
  const absender = optionen.absender ?? socketAbsender;
  const app = new Hono();

  // Heimnetz-Prüfung für ALLE /api-Routen (nur Socket-Adresse, X-Forwarded-For wird ignoriert).
  app.use("/api", heimnetzMiddleware(absender));
  app.use("/api/*", heimnetzMiddleware(absender));
  app.use(
    "/api/*",
    bodyLimit({
      maxSize: MAX_KOERPER_BYTES,
      onError: (c) => c.json(fehler("UNGUELTIGE_ANFRAGE", "Die Anfrage ist zu groß."), 400),
    }),
  );

  app.get(ENDPUNKTE.health.pfad, (c) => {
    const antwort: HealthAntwort = { status: "ok", version };
    return c.json(antwort);
  });

  if (konfiguration) {
    const ma = optionen.ma ?? erzeugeMaClients(konfiguration, { logger });
    registriereKonfiguration(app, konfiguration, ma, { jetzt, logger, maskierer, absender, version, holen: optionen.holen ?? fetch });
  }

  // Alles Unbekannte unter /api: JSON-404, nie index.html.
  app.all("/api", (c) => c.json(fehler("NICHT_GEFUNDEN", "Diese Schnittstelle gibt es nicht."), 404));
  app.all("/api/*", (c) => c.json(fehler("NICHT_GEFUNDEN", "Diese Schnittstelle gibt es nicht."), 404));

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

  app.get(ENDPUNKTE.konfiguration.pfad, (c) => {
    const abgleichVerfuegbar = ma.admin.konfiguriert;
    const antwort: KonfigurationAntwort = {
      kinder: oeffentlicheKinder(konfiguration),
      maxLautstaerke: konfiguration.maxLautstaerke,
      favoritenSchreibenVerfuegbar: FAVORITEN_SCHREIBEN_VERIFIZIERT,
      abgleichVerfuegbar,
      ...(abgleichVerfuegbar ? {} : { abgleichHinweis: "In den App-Optionen ist kein ma_admin_token eingetragen." }),
    };
    return c.json(antwort);
  });

  app.get(ENDPUNKTE.kinder.pfad, (c) => {
    const antwort: KinderAntwort = { kinder: oeffentlicheKinder(konfiguration) };
    return c.json(antwort);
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
  });
}
