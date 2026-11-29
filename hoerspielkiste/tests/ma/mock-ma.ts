/**
 * Testhilfen: gemockter Music-Assistant-WebSocket und Fake-Zeitgeber.
 * NUR für Tests. Alle Namen, Tokens und IDs sind erfunden.
 */
import type { MaSocket, SocketFabrik, SocketHandler, Zeitgeber } from "../../src/server/ma/verbindung.ts";
import type { Logger } from "../../src/server/maskierung.ts";

export const TEST_TOKEN_A = "tok-geheim-123";
export const TEST_TOKEN_B = "tok-geheim-b-777";
export const TEST_ADMIN_TOKEN = "adm-geheim-456";
export const TEST_PIN = "9876";
export const GEHEIMNISSE = [TEST_TOKEN_A, TEST_TOKEN_B, TEST_ADMIN_TOKEN, TEST_PIN];

export const INSTANZ_A = "deezer--testinstanz-a";
export const INSTANZ_B = "deezer--testinstanz-b";
export const PLAYER_A = "player-testkind-a";
export const PLAYER_B = "player-testkind-b";

export const TEST_KONFIG = {
  maUrl: "http://ma-testhost:8095",
  kinder: [
    { name: "Kind 1", maToken: TEST_TOKEN_A, playerId: PLAYER_A, providerInstance: INSTANZ_A },
    { name: "Kind 2", maToken: TEST_TOKEN_B, playerId: PLAYER_B, providerInstance: INSTANZ_B },
  ],
  maAdminToken: TEST_ADMIN_TOKEN,
  adminPin: TEST_PIN,
};

/** Wartet, bis ausstehende Microtasks abgearbeitet sind. */
export async function tick(runden = 10): Promise<void> {
  for (let i = 0; i < runden; i++) await Promise.resolve();
}

interface FakeTimer {
  id: number;
  zeit: number;
  ms: number;
  fn: () => void;
}

export class FakeZeitgeber implements Zeitgeber {
  jetztMs = 1_000_000;
  private naechsteId = 1;
  readonly timer = new Map<number, FakeTimer>();
  /** Protokoll aller geplanten Wartezeiten (ms) in Reihenfolge. */
  readonly geplant: number[] = [];

  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.naechsteId++;
    this.timer.set(id, { id, zeit: this.jetztMs + ms, ms, fn });
    this.geplant.push(ms);
    return id;
  }

  clearTimeout(handle: unknown): void {
    this.timer.delete(handle as number);
  }

  jetzt(): number {
    return this.jetztMs;
  }

  get ausstehend(): number {
    return this.timer.size;
  }

  /** Spult die Zeit vor und führt fällige Timer in zeitlicher Reihenfolge aus. */
  vorspulen(ms: number): void {
    const ende = this.jetztMs + ms;
    for (;;) {
      const faellig = [...this.timer.values()].filter((t) => t.zeit <= ende).sort((a, b) => a.zeit - b.zeit || a.id - b.id)[0];
      if (!faellig) break;
      this.timer.delete(faellig.id);
      this.jetztMs = faellig.zeit;
      faellig.fn();
    }
    this.jetztMs = ende;
  }
}

export type Antwort =
  | { ergebnis: unknown }
  | { teile: unknown[][] }
  | { fehler: { code: number; details: string } }
  | "still";

export interface MockOptionen {
  serverInfo?: Record<string, unknown> | null;
  /** 'ok' (Standard), 'fehler' (error_code) oder 'abgelehnt' (authenticated:false). */
  auth?: "ok" | "fehler" | "abgelehnt" | "still";
  /** Antwort als nacktes {authenticated:true} ohne message_id. */
  authOhneId?: boolean;
  /** Verbindungsversuch scheitert sofort (Socket schließt nach dem Öffnen). */
  verbindungScheitert?: boolean;
  antworten?: (command: string, args: Record<string, unknown>) => Antwort;
}

export const STANDARD_SERVER_INFO = {
  server_id: "testserver",
  server_version: "2.10.99-test",
  schema_version: 40,
  min_supported_schema_version: 24,
  base_url: "http://ma-testhost:8095",
  onboard_done: true,
};

export class MockSocket implements MaSocket {
  readonly gesendet: Record<string, unknown>[] = [];
  geschlossen = false;
  readonly server: MockMaServer;
  readonly url: string;
  readonly handler: SocketHandler;
  constructor(server: MockMaServer, url: string, handler: SocketHandler) {
    this.server = server;
    this.url = url;
    this.handler = handler;
  }

  send(daten: string): void {
    if (this.geschlossen) throw new Error("Socket geschlossen");
    const nachricht = JSON.parse(daten) as Record<string, unknown>;
    this.gesendet.push(nachricht);
    this.server.alleGesendet.push(nachricht);
    this.server.verarbeite(this, nachricht);
  }

  close(): void {
    this.geschlossen = true;
  }

  /** Server → Client. */
  sende(nachricht: unknown): void {
    this.handler.beiNachricht(JSON.stringify(nachricht));
  }

  /** Server schließt die Verbindung. */
  schliesseVomServer(grund = "Code 1006"): void {
    this.geschlossen = true;
    this.handler.beiSchliessen(grund);
  }

  get befehle(): Record<string, unknown>[] {
    return this.gesendet.filter((n) => n.command !== "auth");
  }
}

export class MockMaServer {
  readonly sockets: MockSocket[] = [];
  readonly alleGesendet: Record<string, unknown>[] = [];
  optionen: MockOptionen;

  constructor(optionen: MockOptionen = {}) {
    this.optionen = optionen;
  }

  readonly fabrik: SocketFabrik = (url, handler) => {
    const socket = new MockSocket(this, url, handler);
    this.sockets.push(socket);
    queueMicrotask(() => {
      if (socket.geschlossen) return;
      handler.beiOffen();
      if (this.optionen.verbindungScheitert) {
        socket.schliesseVomServer();
        return;
      }
      const info = this.optionen.serverInfo === undefined ? STANDARD_SERVER_INFO : this.optionen.serverInfo;
      if (info !== null) socket.sende(info);
    });
    return socket;
  };

  get letzter(): MockSocket {
    const s = this.sockets[this.sockets.length - 1];
    if (!s) throw new Error("kein Socket");
    return s;
  }

  /** Alle gesendeten Befehle ohne auth. */
  get befehle(): Record<string, unknown>[] {
    return this.alleGesendet.filter((n) => n.command !== "auth");
  }

  verarbeite(socket: MockSocket, nachricht: Record<string, unknown>): void {
    const id = nachricht.message_id;
    if (nachricht.command === "auth") {
      // Wie MA 2.10: ohne message_id scheitert CommandMessage.from_json, der Server schließt (Code 1000).
      if (typeof id !== "string") {
        queueMicrotask(() => socket.schliesseVomServer("Code 1000"));
        return;
      }
      const art = this.optionen.auth ?? "ok";
      queueMicrotask(() => {
        if (socket.geschlossen || art === "still") return;
        if (art === "fehler") {
          socket.sende({ message_id: id, error_code: 20, details: `Ungültiger Token ${(nachricht.args as { token: string }).token}` });
        } else if (art === "abgelehnt") {
          socket.sende({ message_id: id, result: { authenticated: false } });
        } else if (this.optionen.authOhneId) {
          socket.sende({ authenticated: true, user: { username: "testkind-a" } });
        } else {
          socket.sende({ message_id: id, result: { authenticated: true, user: { username: "testkind-a" } } });
        }
      });
      return;
    }
    const antwort = this.optionen.antworten?.(String(nachricht.command), (nachricht.args ?? {}) as Record<string, unknown>) ?? {
      ergebnis: null,
    };
    if (antwort === "still") return;
    queueMicrotask(() => {
      if (socket.geschlossen) return;
      if ("fehler" in antwort) {
        socket.sende({ message_id: id, error_code: antwort.fehler.code, details: antwort.fehler.details });
      } else if ("teile" in antwort) {
        antwort.teile.forEach((teil, i) => {
          const letzter = i === antwort.teile.length - 1;
          socket.sende(letzter ? { message_id: id, result: teil } : { message_id: id, result: teil, partial: true });
        });
      } else {
        socket.sende({ message_id: id, result: antwort.ergebnis });
      }
    });
  }
}

/** Logger, der alle Ausgaben als Text sammelt. */
export function fangLogger(): { logger: Logger; ausgaben: string[] } {
  const ausgaben: string[] = [];
  const schreib = (...teile: unknown[]) => {
    ausgaben.push(teile.map((t) => (typeof t === "string" ? t : JSON.stringify(t))).join(" "));
  };
  return { logger: { debug: schreib, info: schreib, warn: schreib, error: schreib }, ausgaben };
}

/** Prüft, dass keiner der Testgeheimnisse in den Texten vorkommt; liefert die Fundstellen. */
export function findeGeheimnisse(texte: readonly string[]): string[] {
  return texte.filter((t) => GEHEIMNISSE.some((g) => t.includes(g)));
}
