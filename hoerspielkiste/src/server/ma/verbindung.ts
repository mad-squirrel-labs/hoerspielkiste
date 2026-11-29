/**
 * Eine WebSocket-Verbindung zu Music Assistant mit Handshake, Auth, Anfragen (inkl. partial),
 * Events, Status, Schema-Prüfung und automatischem Reconnect.
 *
 * Verhalten (dokumentiert, getestet):
 * - Anfragen vor Bereitschaft werden SOFORT mit MaNichtVerbundenFehler abgewiesen (keine Pufferung),
 *   damit Aufrufer nie auf eine unbestimmte Verbindung warten.
 * - Jeder Socket bekommt eine Generations-ID; Handler alter Sockets (z. B. ein verspätetes close)
 *   werden ignoriert.
 * - Zeitlimits für Handshake (Server-Info), Auth und jede Anfrage; alle Timer werden bei Erfolg,
 *   Fehler, Abbruch und close bereinigt.
 * - Auth-Fehler → Zustand „auth-fehler“ und nächster Versuch mit maximalem Backoff.
 * - Nach erfolgreicher Anmeldung wird der Backoff zurückgesetzt; schliesse() beendet alle Versuche.
 */
import { erzeugeMaskierer, maskierenderLogger, maskiereZuText, STUMMER_LOGGER } from "../maskierung.ts";
import type { Logger, Maskierer } from "../maskierung.ts";
import { berechneBackoff, STANDARD_BACKOFF } from "./backoff.ts";
import type { BackoffEinstellungen } from "./backoff.ts";
import { CLIENT_SCHEMA_VERSION, GETESTETER_SCHEMA_BEREICH, MA_BEFEHLE } from "./befehle.ts";
import {
  MaAuthFehler,
  MaBefehlsFehler,
  MaKonfigurationsFehler,
  MaNichtVerbundenFehler,
  MaVerbindungAbgebrochenFehler,
  MaZeitueberschreitungFehler,
  MaZugriffsFehler,
} from "./fehler.ts";
import type { MaEreignis, MaServerInfo, VerbindungsStatus, VerbindungsZustand } from "./typen.ts";

/** Injizierbarer Zeitgeber (Fake in Tests). */
export interface Zeitgeber {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  jetzt(): number;
}

export const ECHTER_ZEITGEBER: Zeitgeber = {
  setTimeout: (fn, ms) => {
    const h = setTimeout(fn, ms);
    h.unref?.();
    return h;
  },
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  jetzt: () => Date.now(),
};

export interface SocketHandler {
  beiOffen(): void;
  beiNachricht(daten: string): void;
  beiSchliessen(grund?: string): void;
  beiFehler(fehler: unknown): void;
}

export interface MaSocket {
  send(daten: string): void;
  close(): void;
}

/** Injizierbare WebSocket-Fabrik. */
export type SocketFabrik = (url: string, handler: SocketHandler) => MaSocket;

interface WebSocketLike {
  send(daten: string): void;
  close(): void;
  addEventListener(typ: string, fn: (ev: { data?: unknown; code?: number; reason?: string }) => void): void;
}

/** Standardfabrik mit dem in Node 22 eingebauten WebSocket-Client (keine Zusatzabhängigkeit). */
export const nodeSocketFabrik: SocketFabrik = (url, handler) => {
  const Ws = (globalThis as { WebSocket?: new (url: string) => WebSocketLike }).WebSocket;
  if (Ws === undefined) {
    throw new MaKonfigurationsFehler("Kein eingebauter WebSocket-Client verfügbar (Node 22 oder neuer nötig).");
  }
  const ws = new Ws(url);
  ws.addEventListener("open", () => handler.beiOffen());
  ws.addEventListener("message", (ev) => handler.beiNachricht(typeof ev.data === "string" ? ev.data : String(ev.data)));
  ws.addEventListener("close", (ev) => handler.beiSchliessen(`Code ${ev.code ?? "?"}`));
  ws.addEventListener("error", () => handler.beiFehler(new Error("WebSocket-Fehler")));
  return { send: (d) => ws.send(d), close: () => ws.close() };
};

export interface Zeitlimits {
  /** Warten auf die Server-Info nach dem Verbindungsaufbau. */
  handshakeMs: number;
  /** Warten auf die Antwort auf auth. */
  authMs: number;
  /** Standard-Zeitlimit je Anfrage (wird bei jedem partial-Teil neu gestartet). */
  anfrageMs: number;
}

/** Feste message_id der Anmeldung (MA verlangt das Feld auch bei auth). */
export const AUTH_MESSAGE_ID: string = MA_BEFEHLE.auth;

export const STANDARD_ZEITLIMITS: Zeitlimits = Object.freeze({ handshakeMs: 10_000, authMs: 10_000, anfrageMs: 30_000 });

export interface VerbindungsOptionen {
  /** Bezeichnung ohne Geheimnisse, z. B. „Kind 1“ oder „Admin“. */
  name: string;
  url: string;
  token: string;
  socketFabrik?: SocketFabrik;
  zeitgeber?: Zeitgeber;
  logger?: Logger;
  /** Zentraler Maskierer mit allen bekannten Geheimnissen; der eigene Token wird immer ergänzt. */
  maskierer?: Maskierer;
  backoff?: BackoffEinstellungen;
  zufall?: () => number;
  zeitlimits?: Partial<Zeitlimits>;
  /**
   * Optionale Erlaubnisliste: Ist sie gesetzt, weist sende() jeden anderen Befehl ohne Senden mit
   * MaZugriffsFehler ab (Admin-Verbindung: nur music/sync, R6).
   */
  erlaubteBefehle?: ReadonlySet<string>;
}

/** Schnittstelle, über die Fassaden Befehle senden (erleichtert Tests). */
export interface MaAnfrager {
  sende<T = unknown>(command: string, args?: Record<string, unknown>, zeitlimitMs?: number): Promise<T>;
  status(): VerbindungsStatus;
}

type EreignisListener = (ereignis: MaEreignis) => void;

interface OffeneAnfrage {
  command: string;
  teile: unknown[];
  hatTeile: boolean;
  zeitlimitMs: number;
  timer: unknown;
  resolve(wert: unknown): void;
  reject(fehler: Error): void;
}

/** Reine Schema-Prüfung (R9): liefert eine deutsche Warnung oder null. */
export function pruefeSchema(info: MaServerInfo): string | null {
  const { min, max } = GETESTETER_SCHEMA_BEREICH;
  const warnungen: string[] = [];
  if (info.schemaVersion < min || info.schemaVersion > max) {
    warnungen.push(
      `Music Assistant meldet Schema-Version ${info.schemaVersion} (Server ${info.serverVersion}); ` +
        `getestet ist ${min}–${max} (MA 2.10.x). Einzelne Funktionen können abweichen – bitte Diagnose ausführen.`,
    );
  }
  if (info.minSupportedSchemaVersion > CLIENT_SCHEMA_VERSION) {
    warnungen.push(
      `Music Assistant unterstützt erst Clients ab Schema ${info.minSupportedSchemaVersion}; ` +
        `diese App spricht Schema ${CLIENT_SCHEMA_VERSION}.`,
    );
  }
  return warnungen.length > 0 ? warnungen.join(" ") : null;
}

type Roh = Record<string, unknown>;
const istObjekt = (w: unknown): w is Roh => typeof w === "object" && w !== null && !Array.isArray(w);

export class MaVerbindung implements MaAnfrager {
  readonly name: string;
  private readonly url: string;
  private readonly token: string;
  private readonly fabrik: SocketFabrik;
  private readonly zeit: Zeitgeber;
  private readonly maskierer: Maskierer;
  private readonly log: Logger;
  private readonly backoff: BackoffEinstellungen;
  private readonly zufall: () => number;
  private readonly limits: Zeitlimits;
  private readonly erlaubteBefehle: ReadonlySet<string> | null;

  private zustand: VerbindungsZustand = "getrennt";
  private socket: MaSocket | null = null;
  private generation = 0;
  private gestartet = false;
  private serverInfo: MaServerInfo | null = null;
  private schemaWarnung: string | null = null;
  private letzterFehler: string | null = null;
  private letzterFehlerZeit: number | null = null;
  private naechsterVersuch: number | null = null;
  private fehlversuche = 0;
  private naechsteId = 0;
  private phasenTimer: unknown = null;
  private reconnectTimer: unknown = null;
  private readonly offen = new Map<string, OffeneAnfrage>();
  private readonly ereignisListener = new Map<string, Set<EreignisListener>>();
  private readonly statusListener = new Set<(status: VerbindungsStatus) => void>();

  constructor(optionen: VerbindungsOptionen) {
    this.name = optionen.name;
    this.url = optionen.url;
    this.token = optionen.token;
    this.fabrik = optionen.socketFabrik ?? nodeSocketFabrik;
    this.zeit = optionen.zeitgeber ?? ECHTER_ZEITGEBER;
    const eigener = erzeugeMaskierer([optionen.token]);
    const zentral = optionen.maskierer;
    this.maskierer = zentral ? (w) => eigener(zentral(w)) : eigener;
    this.log = maskierenderLogger(optionen.logger ?? STUMMER_LOGGER, this.maskierer);
    this.backoff = optionen.backoff ?? STANDARD_BACKOFF;
    this.zufall = optionen.zufall ?? Math.random;
    this.limits = { ...STANDARD_ZEITLIMITS, ...optionen.zeitlimits };
    this.erlaubteBefehle = optionen.erlaubteBefehle ? new Set(optionen.erlaubteBefehle) : null;
  }

  // ------------------------------------------------------------------ öffentliche Schnittstelle

  status(): VerbindungsStatus {
    return {
      name: this.name,
      zustand: this.zustand,
      serverInfo: this.serverInfo ? { ...this.serverInfo } : null,
      schemaWarnung: this.schemaWarnung,
      letzterFehler: this.letzterFehler,
      letzterFehlerZeit: this.letzterFehlerZeit,
      naechsterVersuch: this.naechsterVersuch,
      fehlversuche: this.fehlversuche,
    };
  }

  /** Startet die Verbindung (idempotent). */
  starte(): void {
    if (this.gestartet) return;
    this.gestartet = true;
    this.verbinde();
  }

  /** Schließt die Verbindung endgültig: offene Anfragen scheitern, keine weiteren Reconnects. */
  schliesse(): void {
    this.gestartet = false;
    this.loescheTimer("reconnect");
    this.naechsterVersuch = null;
    this.beendeSocket("Verbindung wurde von der App geschlossen", "explizit");
  }

  /** Sendet einen Befehl; vor Bereitschaft sofortige Ablehnung mit MaNichtVerbundenFehler. */
  sende<T = unknown>(command: string, args: Record<string, unknown> = {}, zeitlimitMs?: number): Promise<T> {
    if (this.erlaubteBefehle !== null && !this.erlaubteBefehle.has(command)) {
      return Promise.reject(
        new MaZugriffsFehler(`Die Verbindung „${this.name}“ darf den Befehl „${command}“ nicht ausführen.`),
      );
    }
    if (this.zustand !== "bereit" || this.socket === null) {
      return Promise.reject(new MaNichtVerbundenFehler(command, this.zustand));
    }
    const id = this.neueId();
    const limit = zeitlimitMs ?? this.limits.anfrageMs;
    return new Promise<T>((resolve, reject) => {
      const anfrage: OffeneAnfrage = {
        command,
        teile: [],
        hatTeile: false,
        zeitlimitMs: limit,
        timer: null,
        resolve: resolve as (w: unknown) => void,
        reject,
      };
      this.offen.set(id, anfrage);
      this.starteAnfrageTimer(id, anfrage);
      try {
        this.sendeRoh({ message_id: id, command, args });
      } catch (e) {
        this.beendeAnfrage(id);
        reject(new MaVerbindungAbgebrochenFehler(command, maskiereZuText(this.maskierer, e)));
      }
    });
  }

  /** Meldet einen Listener für ein MA-Ereignis an; Rückgabe meldet ab. */
  beiEreignis(name: string, listener: EreignisListener): () => void {
    let set = this.ereignisListener.get(name);
    if (!set) {
      set = new Set();
      this.ereignisListener.set(name, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }

  /** Meldet einen Listener für Statusänderungen an; Rückgabe meldet ab. */
  beiStatusAenderung(listener: (status: VerbindungsStatus) => void): () => void {
    this.statusListener.add(listener);
    return () => {
      this.statusListener.delete(listener);
    };
  }

  // ------------------------------------------------------------------ Verbindungsablauf

  private verbinde(): void {
    this.reconnectTimer = null;
    this.naechsterVersuch = null;
    const gen = ++this.generation;
    this.serverInfo = null;
    this.setzeZustand("verbinde");
    const pruefe = (fn: () => void) => () => {
      if (gen === this.generation) fn();
    };
    const handler: SocketHandler = {
      beiOffen: pruefe(() => this.log.debug(`[MA ${this.name}] WebSocket geöffnet`)),
      beiNachricht: (daten) => pruefe(() => this.verarbeiteNachricht(daten))(),
      beiSchliessen: (grund) =>
        pruefe(() => this.beendeSocket(grund ? `Server hat die Verbindung geschlossen (${grund})` : "Server hat die Verbindung geschlossen", "abbruch"))(),
      beiFehler: (fehler) =>
        pruefe(() => this.log.warn(`[MA ${this.name}] WebSocket-Fehler:`, maskiereZuText(this.maskierer, fehler)))(),
    };
    this.starteTimer("phase", this.limits.handshakeMs, () =>
      this.beendeSocket(new MaZeitueberschreitungFehler("Server-Info", this.limits.handshakeMs).message, "abbruch"),
    );
    try {
      const socket = this.fabrik(this.url, handler);
      if (gen === this.generation) {
        this.socket = socket;
      } else {
        // Der Socket wurde schon während der Erzeugung beendet (z. B. synchrones close).
        socket.close();
      }
    } catch (e) {
      this.beendeSocket(`Verbindungsaufbau fehlgeschlagen: ${maskiereZuText(this.maskierer, e)}`, "abbruch");
    }
  }

  private verarbeiteNachricht(daten: string): void {
    let nachricht: unknown;
    try {
      nachricht = JSON.parse(daten);
    } catch {
      this.log.warn(`[MA ${this.name}] Nachricht ist kein gültiges JSON und wird ignoriert.`);
      return;
    }
    if (!istObjekt(nachricht)) return;

    if (this.zustand === "verbinde") {
      if (!("message_id" in nachricht) && typeof nachricht.server_version === "string") {
        this.verarbeiteServerInfo(nachricht);
      } else {
        this.log.warn(`[MA ${this.name}] Unerwartete Nachricht vor der Server-Info wird ignoriert.`);
      }
      return;
    }
    if (this.zustand === "authentifiziere") {
      // Jede Antwort mit authenticated, result oder error_code ist die Auth-Antwort –
      // mit message_id AUTH_MESSAGE_ID oder ohne message_id (ältere Server, AK2).
      const zurAuth =
        typeof nachricht.event !== "string" &&
        ("authenticated" in nachricht || "result" in nachricht || "error_code" in nachricht);
      if (zurAuth) this.verarbeiteAuthAntwort(nachricht);
      else this.log.warn(`[MA ${this.name}] Unerwartete Nachricht während der Anmeldung wird ignoriert.`);
      return;
    }
    if (this.zustand !== "bereit") return;

    if (typeof nachricht.event === "string" && !("message_id" in nachricht)) {
      this.verteileEreignis({
        event: nachricht.event,
        object_id: typeof nachricht.object_id === "string" ? nachricht.object_id : null,
        data: nachricht.data,
      });
      return;
    }
    if ("message_id" in nachricht) this.verarbeiteAntwort(nachricht);
  }

  private verarbeiteServerInfo(roh: Roh): void {
    this.loescheTimer("phase");
    const info: MaServerInfo = {
      serverVersion: String(roh.server_version),
      schemaVersion: typeof roh.schema_version === "number" ? roh.schema_version : Number.NaN,
      minSupportedSchemaVersion:
        typeof roh.min_supported_schema_version === "number" ? roh.min_supported_schema_version : 0,
    };
    this.serverInfo = info;
    this.schemaWarnung = Number.isFinite(info.schemaVersion)
      ? pruefeSchema(info)
      : "Music Assistant hat keine gültige Schema-Version gemeldet – bitte Diagnose ausführen.";
    if (this.schemaWarnung) this.log.warn(`[MA ${this.name}] ${this.schemaWarnung}`);

    this.setzeZustand("authentifiziere");
    this.starteTimer("phase", this.limits.authMs, () =>
      this.beendeSocket(new MaZeitueberschreitungFehler(MA_BEFEHLE.auth, this.limits.authMs).message, "abbruch"),
    );
    // MA 2.10 verlangt message_id auch bei auth (CommandMessage.from_json, sonst MissingField und
    // Verbindungsabbruch mit Code 1000) – am echten System festgestellt am 29.11.2026.
    const auth = { message_id: AUTH_MESSAGE_ID, command: MA_BEFEHLE.auth, args: { token: this.token } };
    this.log.debug(`[MA ${this.name}] sende`, auth);
    try {
      this.sendeRoh(auth);
    } catch (e) {
      this.beendeSocket(`auth konnte nicht gesendet werden: ${maskiereZuText(this.maskierer, e)}`, "abbruch");
    }
  }

  private verarbeiteAuthAntwort(roh: Roh): void {
    this.loescheTimer("phase");
    if ("error_code" in roh) {
      const details = typeof roh.details === "string" ? roh.details : "unbekannter Fehler";
      this.authFehlgeschlagen(details);
      return;
    }
    const ergebnis = istObjekt(roh.result) ? roh.result : roh;
    if (ergebnis.authenticated !== true) {
      this.authFehlgeschlagen("Token ungültig oder abgelaufen");
      return;
    }
    this.fehlversuche = 0;
    this.naechsterVersuch = null;
    this.setzeZustand("bereit");
    this.log.info(
      `[MA ${this.name}] verbunden (Server ${this.serverInfo?.serverVersion}, Schema ${this.serverInfo?.schemaVersion}).`,
    );
  }

  private authFehlgeschlagen(details: string): void {
    const fehler = new MaAuthFehler(maskiereZuText(this.maskierer, details));
    this.log.error(`[MA ${this.name}] ${fehler.message}`);
    this.beendeSocket(fehler.message, "authFehler");
  }

  private verarbeiteAntwort(roh: Roh): void {
    const id = String(roh.message_id);
    const anfrage = this.offen.get(id);
    if (!anfrage) {
      this.log.debug(`[MA ${this.name}] Antwort ohne offene Anfrage (message_id ${id}) ignoriert.`);
      return;
    }
    if ("error_code" in roh) {
      this.beendeAnfrage(id);
      const code = typeof roh.error_code === "number" ? roh.error_code : Number(roh.error_code);
      const details = maskiereZuText(this.maskierer, typeof roh.details === "string" ? roh.details : roh.details ?? "");
      const fehler = new MaBefehlsFehler(anfrage.command, code, details);
      this.log.warn(`[MA ${this.name}] ${fehler.message}`);
      anfrage.reject(fehler);
      return;
    }
    const ergebnis = roh.result;
    if (roh.partial === true) {
      anfrage.hatTeile = true;
      if (Array.isArray(ergebnis)) {
        for (const e of ergebnis) anfrage.teile.push(e);
      } else if (ergebnis !== undefined) {
        anfrage.teile.push(ergebnis);
      }
      this.starteAnfrageTimer(id, anfrage);
      return;
    }
    this.beendeAnfrage(id);
    if (!anfrage.hatTeile) {
      anfrage.resolve(ergebnis);
      return;
    }
    if (Array.isArray(ergebnis)) {
      for (const e of ergebnis) anfrage.teile.push(e);
    } else if (ergebnis !== undefined && ergebnis !== null) {
      anfrage.teile.push(ergebnis);
    }
    anfrage.resolve(anfrage.teile);
  }

  private verteileEreignis(ereignis: MaEreignis): void {
    const set = this.ereignisListener.get(ereignis.event);
    if (!set) return;
    for (const listener of [...set]) {
      try {
        listener(ereignis);
      } catch (e) {
        this.log.error(`[MA ${this.name}] Listener für „${ereignis.event}“ hat einen Fehler geworfen:`, e);
      }
    }
  }

  /**
   * Beendet den aktuellen Socket (falls vorhanden), lehnt offene Anfragen ab und plant – außer bei
   * explizitem Schließen – den nächsten Versuch.
   */
  private beendeSocket(grund: string, art: "abbruch" | "authFehler" | "explizit"): void {
    this.generation++;
    const socket = this.socket;
    this.socket = null;
    this.loescheTimer("phase");
    if (socket) {
      try {
        socket.close();
      } catch (e) {
        this.log.debug(`[MA ${this.name}] Fehler beim Schließen ignoriert:`, e);
      }
    }
    const grundMaskiert = maskiereZuText(this.maskierer, grund);
    const offen = [...this.offen.entries()];
    for (const [id, anfrage] of offen) {
      this.beendeAnfrage(id);
      anfrage.reject(new MaVerbindungAbgebrochenFehler(anfrage.command, grundMaskiert, art !== "explizit"));
    }

    if (art === "explizit" || !this.gestartet) {
      this.setzeZustand("getrennt");
      return;
    }
    this.letzterFehler = grundMaskiert;
    this.letzterFehlerZeit = this.zeit.jetzt();
    const warte =
      art === "authFehler" ? this.backoff.maxMs : berechneBackoff(this.fehlversuche, this.backoff, this.zufall);
    this.fehlversuche++;
    this.naechsterVersuch = this.zeit.jetzt() + warte;
    this.log.warn(`[MA ${this.name}] ${grundMaskiert} – nächster Versuch in ${warte} ms.`);
    this.loescheTimer("reconnect");
    this.reconnectTimer = this.zeit.setTimeout(() => this.verbinde(), warte);
    this.setzeZustand(art === "authFehler" ? "auth-fehler" : "getrennt");
  }

  // ------------------------------------------------------------------ Hilfen

  private neueId(): string {
    this.naechsteId += 1;
    return String(this.naechsteId);
  }

  private sendeRoh(nachricht: Roh): void {
    if (!this.socket) throw new Error("kein Socket");
    this.socket.send(JSON.stringify(nachricht));
  }

  private starteAnfrageTimer(id: string, anfrage: OffeneAnfrage): void {
    if (anfrage.timer !== null) this.zeit.clearTimeout(anfrage.timer);
    anfrage.timer = this.zeit.setTimeout(() => {
      if (this.offen.get(id) !== anfrage) return;
      this.beendeAnfrage(id);
      const fehler = new MaZeitueberschreitungFehler(anfrage.command, anfrage.zeitlimitMs);
      this.log.warn(`[MA ${this.name}] ${fehler.message}`);
      anfrage.reject(fehler);
    }, anfrage.zeitlimitMs);
  }

  private beendeAnfrage(id: string): void {
    const anfrage = this.offen.get(id);
    if (!anfrage) return;
    if (anfrage.timer !== null) this.zeit.clearTimeout(anfrage.timer);
    anfrage.timer = null;
    this.offen.delete(id);
  }

  private starteTimer(art: "phase", ms: number, fn: () => void): void {
    this.loescheTimer(art);
    this.phasenTimer = this.zeit.setTimeout(() => {
      this.phasenTimer = null;
      fn();
    }, ms);
  }

  private loescheTimer(art: "phase" | "reconnect"): void {
    if (art === "phase" && this.phasenTimer !== null) {
      this.zeit.clearTimeout(this.phasenTimer);
      this.phasenTimer = null;
    }
    if (art === "reconnect" && this.reconnectTimer !== null) {
      this.zeit.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private setzeZustand(zustand: VerbindungsZustand): void {
    this.zustand = zustand;
    const status = this.status();
    for (const listener of [...this.statusListener]) {
      try {
        listener(status);
      } catch (e) {
        this.log.error(`[MA ${this.name}] Status-Listener hat einen Fehler geworfen:`, e);
      }
    }
  }
}
