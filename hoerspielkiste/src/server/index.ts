import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { erstelleApp } from "./app.ts";
import { erzeugeMaClients } from "./ma/fabrik.ts";
import { KonfigurationsFehler, ladeKonfiguration, optionsPfad } from "./konfiguration.ts";
import { APP_VERSION } from "./version.ts";

const STANDARD_PORT = 8099;

function portAusUmgebung(): number {
  const wert = process.env.PORT;
  if (wert === undefined || wert === "") return STANDARD_PORT;
  const port = Number(wert);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error("PORT ist ungültig; erwartet wird eine Zahl von 0 bis 65535.");
    process.exit(1);
  }
  return port;
}

async function start(): Promise<void> {
  const port = portAusUmgebung();
  let konfiguration: Awaited<ReturnType<typeof ladeKonfiguration>>;
  try {
    konfiguration = await ladeKonfiguration(optionsPfad());
    console.log(`Hörspielkiste ${APP_VERSION}: Optionen gelesen (${konfiguration.kinder.length} Kinder).`);
  } catch (e) {
    if (e instanceof KonfigurationsFehler) {
      console.error(e.message);
      console.error("Bitte die App-Optionen in Home Assistant prüfen und die App neu starten.");
    } else {
      console.error("Hörspielkiste konnte nicht starten: unerwarteter Fehler beim Lesen der Optionen.");
    }
    process.exit(1);
  }

  const webVerzeichnis =
    process.env.HOERSPIELKISTE_WEB ?? fileURLToPath(new URL("../web", import.meta.url));
  // MA-Clients je Kind (eigener Token) + optionale Admin-Verbindung; Logs laufen durch die Maskierung.
  const ma = erzeugeMaClients(konfiguration, { logger: console });
  ma.starteAlle();
  const app = erstelleApp({ webVerzeichnis, version: APP_VERSION, konfiguration, ma });
  serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, (info) => {
    console.log(`Hörspielkiste läuft auf Port ${info.port}.`);
  });
}

void start();
