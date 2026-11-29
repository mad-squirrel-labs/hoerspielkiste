/**
 * Testhilfen für die App-Server-API: App mit gemocktem MA-WebSocket (kein Netz).
 * NUR für Tests. Alle Namen, Tokens, IDs und IPs sind erfunden.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { vi } from "vitest";
import { ELTERN_COOKIE_NAME } from "../../src/shared/api-typen.ts";
import { erstelleApp } from "../../src/server/app.ts";
import type { Konfiguration } from "../../src/server/konfiguration.ts";
import { erzeugeMaClients } from "../../src/server/ma/fabrik.ts";
import {
  FakeZeitgeber,
  INSTANZ_A,
  INSTANZ_B,
  MockMaServer,
  PLAYER_A,
  PLAYER_B,
  TEST_ADMIN_TOKEN,
  TEST_PIN,
  TEST_TOKEN_A,
  TEST_TOKEN_B,
  fangLogger,
  tick,
  type Antwort,
  type MockOptionen,
} from "../ma/mock-ma.ts";

export const fixture = fileURLToPath(new URL("../fixtures/web", import.meta.url));

export const TESTNAME_A = "Kind 7";
export const TESTNAME_B = "Kind 8";

export function testKonfig(teil: Partial<Konfiguration> = {}): Konfiguration {
  return {
    maUrl: "http://ma-testhost:8095",
    kinder: [
      { name: TESTNAME_A, farbe: "#3366CC", maToken: TEST_TOKEN_A, playerId: PLAYER_A, providerInstance: INSTANZ_A },
      { name: TESTNAME_B, farbe: "#CC6633", maToken: TEST_TOKEN_B, playerId: PLAYER_B, providerInstance: INSTANZ_B },
    ],
    maxLautstaerke: 60,
    adminPin: TEST_PIN,
    maAdminToken: TEST_ADMIN_TOKEN,
    ...teil,
  };
}

/** MA-Element mit Provider-Zuordnungen (instanz → in_library). */
export function element(
  id: string,
  mappings: Record<string, boolean>,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    item_id: id,
    provider: "library",
    name: `Testfolge ${id}`,
    uri: `library://${(extra.media_type as string | undefined) ?? "album"}/${id}`,
    media_type: "album",
    provider_mappings: Object.entries(mappings).map(([instanz, inLibrary]) => ({
      item_id: `${instanz}-${id}`,
      provider_domain: "deezer",
      provider_instance: instanz,
      in_library: inLibrary,
    })),
    ...extra,
  };
}

/** Element zu einer URI `<instanz>://<typ>/<id>` bzw. `library://<typ>/<id>` (Mapping zur genannten Instanz). */
export function elementZurUri(uri: string): Record<string, unknown> | null {
  const m = /^([^:]+):\/\/([a-z]+)\/(.+)$/.exec(uri);
  if (!m) return null;
  const [, quelle, typ, id] = m as unknown as [string, string, string, string];
  const instanz = quelle === "library" ? (id.startsWith("b") ? INSTANZ_B : INSTANZ_A) : quelle;
  return element(id, { [instanz]: true }, { media_type: typ, uri });
}

export type Antworter = (command: string, args: Record<string, unknown>) => Antwort | undefined;

/** Standardantworten des MA-Mocks; `extra` hat Vorrang. */
export function standardAntworten(extra: Antworter = () => undefined): MockOptionen["antworten"] {
  return (command, args) => {
    const eigen = extra(command, args);
    if (eigen !== undefined) return eigen;
    switch (command) {
      case "players/get":
        return { ergebnis: { player_id: args.player_id, available: true, volume_level: 30, state: "playing", name: "testlautsprecher" } };
      case "player_queues/get_active_queue":
        return { ergebnis: { queue_id: String(args.player_id), state: "playing" } };
      case "music/item_by_uri":
        return { ergebnis: elementZurUri(String(args.uri)) };
      default:
        return { ergebnis: null };
    }
  };
}

export interface AufbauOptionen {
  antworten?: Antworter;
  konfig?: Partial<Konfiguration>;
  mock?: Omit<MockOptionen, "antworten">;
  starten?: boolean;
  absender?: string;
  holen?: typeof fetch;
  /** Ablage der Kinderfotos (Standard: eigenes temporäres Verzeichnis je Aufbau). */
  fotoVerzeichnis?: string;
}

export async function aufbau(o: AufbauOptionen = {}) {
  const server = new MockMaServer({ ...o.mock, antworten: standardAntworten(o.antworten) });
  const zeit = new FakeZeitgeber();
  const { logger, ausgaben } = fangLogger();
  const konfiguration = testKonfig(o.konfig);
  const ma = erzeugeMaClients(konfiguration, { socketFabrik: server.fabrik, zeitgeber: zeit, zufall: () => 0, logger });
  if (o.starten !== false) ma.starteAlle();
  await tick(20);
  const absender = { ip: o.absender ?? "127.0.0.1" };
  const uhr = { t: 1_000_000 };
  const holen = o.holen ?? (vi.fn() as unknown as typeof fetch);
  const app = erstelleApp({
    webVerzeichnis: fixture,
    version: "0.1.0-test",
    konfiguration,
    ma,
    logger,
    absender: () => absender.ip,
    jetzt: () => uhr.t,
    holen,
    fotoVerzeichnis: o.fotoVerzeichnis ?? mkdtempSync(join(tmpdir(), "hoerspielkiste-fotos-")),
  });
  /** Alle gesendeten Befehle (ohne auth) samt Token der Verbindung, über die sie liefen. */
  const befehle = () =>
    server.sockets.flatMap((s) => {
      const token = (s.gesendet[0]?.args as { token?: string } | undefined)?.token;
      return s.befehle.map((b) => ({ command: String(b.command), args: (b.args ?? {}) as Record<string, unknown>, token }));
    });
  const socketVon = (token: string) => {
    const s = [...server.sockets].reverse().find((x) => (x.gesendet[0]?.args as { token?: string } | undefined)?.token === token);
    if (!s) throw new Error("kein Socket für Token");
    return s;
  };
  const antworten: string[] = [];
  /** Anfrage, deren Antworttext für den Geheimnis-Test gesammelt wird. */
  const anfrage = async (pfad: string, init: RequestInit = {}) => {
    const res = await app.request(pfad, init);
    const text = await res.clone().text();
    antworten.push(text, JSON.stringify([...res.headers.entries()]));
    return { res, text, json: () => JSON.parse(text) as Record<string, any> };
  };
  const post = (pfad: string, body: unknown, headers: Record<string, string> = {}) =>
    anfrage(pfad, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  /** Meldet sich mit PIN an und liefert den Cookie-Header. */
  const elternCookie = async (pin = TEST_PIN) => {
    const { res } = await post("/api/eltern/anmelden", { pin });
    const wert = new RegExp(`${ELTERN_COOKIE_NAME}=([^;]+)`).exec(res.headers.get("set-cookie") ?? "")?.[1];
    return { headers: { cookie: `${ELTERN_COOKIE_NAME}=${wert ?? ""}` }, wert: wert ?? "" };
  };
  return { app, server, zeit, ma, logger, ausgaben, absender, uhr, holen, befehle, socketVon, anfrage, post, elternCookie, antworten };
}
