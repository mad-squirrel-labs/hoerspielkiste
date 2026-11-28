/**
 * Erzeugt aus der App-Konfiguration die MA-Verbindungen: pro Kind eine eigene Verbindung mit dessen
 * ma_token, optional eine Admin-Verbindung (nur music/sync).
 */
import { alleKindZuordnungen } from "../../shared/kind-zuordnung.ts";
import { erzeugeMaskierer } from "../maskierung.ts";
import type { Logger, Maskierer } from "../maskierung.ts";
import { AdminClient } from "./admin-client.ts";
import { ADMIN_ERLAUBTE_BEFEHLE } from "./befehle.ts";
import type { BackoffEinstellungen } from "./backoff.ts";
import { MaKonfigurationsFehler } from "./fehler.ts";
import { KindClient } from "./kind-client.ts";
import { MaVerbindung } from "./verbindung.ts";
import type { SocketFabrik, Zeitgeber, Zeitlimits } from "./verbindung.ts";

/** Strukturell kompatibel mit Konfiguration aus src/server/konfiguration.ts. */
export interface MaKonfiguration {
  readonly maUrl: string;
  readonly kinder: readonly { name: string; maToken: string; playerId: string; providerInstance: string }[];
  readonly maAdminToken?: string | undefined;
  readonly adminPin?: string | undefined;
}

/** Bezeichnung der Admin-Verbindung in Status und Logs. */
export const ADMIN_VERBINDUNG_NAME = "Admin";

/** Leitet aus ma_url die WebSocket-Adresse ab: http→ws, https→wss, Pfad /ws. */
export function wsUrlAusMaUrl(maUrl: string): string {
  let url: URL;
  try {
    url = new URL(maUrl.trim());
  } catch {
    throw new MaKonfigurationsFehler("ma_url ist keine gültige URL (erwartet z. B. http://<host>:8095).");
  }
  const protokolle: Record<string, string> = { "http:": "ws:", "https:": "wss:", "ws:": "ws:", "wss:": "wss:" };
  const ziel = protokolle[url.protocol];
  if (ziel === undefined) {
    throw new MaKonfigurationsFehler("ma_url muss mit http://, https://, ws:// oder wss:// beginnen.");
  }
  if (url.username || url.password) {
    throw new MaKonfigurationsFehler("ma_url darf keine Zugangsdaten enthalten.");
  }
  if (url.hostname === "") throw new MaKonfigurationsFehler("ma_url enthält keinen Hostnamen.");
  return `${ziel}//${url.host}/ws`;
}

/** Alle Geheimnisse der Konfiguration (für den zentralen Maskierer). */
export function geheimnisseAus(konfiguration: MaKonfiguration): string[] {
  return [
    ...konfiguration.kinder.map((k) => k.maToken),
    konfiguration.maAdminToken,
    konfiguration.adminPin,
  ].filter((g): g is string => typeof g === "string" && g.length > 0);
}

export interface MaClientOptionen {
  socketFabrik?: SocketFabrik;
  zeitgeber?: Zeitgeber;
  logger?: Logger;
  backoff?: BackoffEinstellungen;
  /** Zufallsquelle für Jitter, damit mehrere Verbindungen nicht gleichzeitig neu verbinden. */
  zufall?: () => number;
  zeitlimits?: Partial<Zeitlimits>;
}

export interface KindVerbindung {
  readonly kindId: number;
  readonly verbindung: MaVerbindung;
  readonly client: KindClient;
}

export interface MaClients {
  readonly kinder: readonly KindVerbindung[];
  readonly admin: AdminClient;
  readonly adminVerbindung: MaVerbindung | null;
  readonly maskierer: Maskierer;
  starteAlle(): void;
  schliesseAlle(): void;
}

export function erzeugeMaClients(konfiguration: MaKonfiguration, optionen: MaClientOptionen = {}): MaClients {
  const url = wsUrlAusMaUrl(konfiguration.maUrl);
  const maskierer = erzeugeMaskierer(geheimnisseAus(konfiguration));
  const gemeinsam = {
    url,
    maskierer,
    socketFabrik: optionen.socketFabrik,
    zeitgeber: optionen.zeitgeber,
    logger: optionen.logger,
    backoff: optionen.backoff,
    zufall: optionen.zufall,
    zeitlimits: optionen.zeitlimits,
  };
  const kinder = alleKindZuordnungen(konfiguration.kinder).map((z) => {
    // Bezeichnung ohne echten Namen in Logs: „Kind <n>“.
    const name = `Kind ${z.kindId + 1}`;
    const verbindung = new MaVerbindung({ ...gemeinsam, name, token: z.token });
    const client = new KindClient(verbindung, { name, playerId: z.playerId, providerInstance: z.providerInstance });
    return { kindId: z.kindId, verbindung, client };
  });
  const adminToken = konfiguration.maAdminToken;
  const adminVerbindung =
    typeof adminToken === "string" && adminToken.length > 0
      ? new MaVerbindung({
          ...gemeinsam,
          name: ADMIN_VERBINDUNG_NAME,
          token: adminToken,
          // Durchsetzung auch auf Verbindungsebene: selbst ein direkter Zugriff auf adminVerbindung
          // kann nur music/sync senden (R6).
          erlaubteBefehle: ADMIN_ERLAUBTE_BEFEHLE,
        })
      : null;
  const admin = new AdminClient(adminVerbindung);
  const alle = [...kinder.map((k) => k.verbindung), ...(adminVerbindung ? [adminVerbindung] : [])];
  return {
    kinder,
    admin,
    adminVerbindung,
    maskierer,
    starteAlle: () => alle.forEach((v) => v.starte()),
    schliesseAlle: () => alle.forEach((v) => v.schliesse()),
  };
}
