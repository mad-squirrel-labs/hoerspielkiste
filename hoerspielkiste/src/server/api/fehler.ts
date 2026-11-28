/**
 * Einheitliche API-Fehler: kindgerechte deutsche Meldung mit konkretem Grund + technisches Detail.
 * Das Detail wird ausschließlich in Elternbereich-Antworten ausgeliefert (siehe alsAntwort) und läuft
 * immer durch den zentralen Maskierer – Tokens und PIN erscheinen nie.
 */
import type { FehlerAntwort, FehlerCode } from "../../shared/api-typen.ts";
import {
  MaAuthFehler,
  MaBefehlsFehler,
  MaEingabeFehler,
  MaNichtVerbundenFehler,
  MaVerbindungAbgebrochenFehler,
  MaZeitueberschreitungFehler,
  MaZugriffsFehler,
} from "../ma/fehler.ts";
import { maskiereZuText, type Maskierer } from "../maskierung.ts";

export type HttpStatus = 400 | 401 | 403 | 404 | 429 | 500 | 502 | 503;

export class ApiFehler extends Error {
  readonly status: HttpStatus;
  readonly code: FehlerCode;
  readonly nachricht: string;
  readonly detail: string | undefined;
  constructor(status: HttpStatus, code: FehlerCode, nachricht: string, detail?: string) {
    super(nachricht);
    this.name = "ApiFehler";
    this.status = status;
    this.code = code;
    this.nachricht = nachricht;
    this.detail = detail;
  }
}

export const TEXTE = {
  maNichtErreichbar: "Music Assistant ist gerade nicht erreichbar.",
  playerAntwortetNicht: (name: string) => `Der Lautsprecher von ${name} antwortet nicht.`,
  maFehler: "Music Assistant konnte das gerade nicht erledigen.",
  verboten: (name: string) => `Das gehört nicht zu ${name}.`,
  fremdeQueue: (name: string) =>
    `Der Lautsprecher von ${name} spielt gerade zusammen mit einem anderen Lautsprecher. Bitte die Gruppe in Music Assistant auflösen.`,
  unbekanntesKind: "Dieses Kind gibt es in der Hörspielkiste nicht.",
  intern: "Es ist ein interner Fehler aufgetreten.",
  ungueltig: "Die Anfrage ist ungültig.",
} as const;

function istPlayerBefehl(befehl: string | undefined): boolean {
  return typeof befehl === "string" && (befehl.startsWith("players/") || befehl.startsWith("player_queues/"));
}

const PLAYER_WEG = /unavailable|not available|not found|offline|powered off|timed? ?out|nicht erreichbar|no player/i;

/**
 * Bildet einen beliebigen Fehler auf einen ApiFehler ab. `name` ist der Anzeigename des Kindes aus den
 * Optionen (für "Der Lautsprecher von <Name> antwortet nicht").
 */
export function bildeFehlerAb(fehler: unknown, name: string, maskierer: Maskierer): ApiFehler {
  if (fehler instanceof ApiFehler) {
    return fehler.detail === undefined
      ? fehler
      : new ApiFehler(fehler.status, fehler.code, fehler.nachricht, maskiereZuText(maskierer, fehler.detail));
  }
  const detail = maskiereZuText(maskierer, fehler instanceof Error ? `${fehler.name}: ${fehler.message}` : String(fehler));
  if (fehler instanceof MaNichtVerbundenFehler || fehler instanceof MaVerbindungAbgebrochenFehler || fehler instanceof MaAuthFehler) {
    return new ApiFehler(503, "MA_NICHT_ERREICHBAR", TEXTE.maNichtErreichbar, detail);
  }
  if (fehler instanceof MaZeitueberschreitungFehler) {
    return istPlayerBefehl(fehler.vorgang)
      ? new ApiFehler(503, "PLAYER_NICHT_ERREICHBAR", TEXTE.playerAntwortetNicht(name), detail)
      : new ApiFehler(503, "MA_NICHT_ERREICHBAR", TEXTE.maNichtErreichbar, detail);
  }
  if (fehler instanceof MaBefehlsFehler) {
    if (istPlayerBefehl(fehler.command) && PLAYER_WEG.test(fehler.details)) {
      return new ApiFehler(503, "PLAYER_NICHT_ERREICHBAR", TEXTE.playerAntwortetNicht(name), detail);
    }
    return new ApiFehler(502, "MA_FEHLER", TEXTE.maFehler, detail);
  }
  if (fehler instanceof MaZugriffsFehler) return new ApiFehler(403, "VERBOTEN", TEXTE.verboten(name), detail);
  if (fehler instanceof MaEingabeFehler) return new ApiFehler(400, "UNGUELTIGE_ANFRAGE", TEXTE.ungueltig, detail);
  return new ApiFehler(500, "INTERNER_FEHLER", TEXTE.intern, detail);
}

/**
 * Fehlerantwort für den Browser. Kinder-Endpunkte (mitDetail=false) erhalten NIE ein detail-Feld.
 */
export function alsAntwort(fehler: ApiFehler, mitDetail: boolean): FehlerAntwort {
  const f: FehlerAntwort["fehler"] = { code: fehler.code, nachricht: fehler.nachricht };
  if (mitDetail && fehler.detail !== undefined && fehler.detail !== "") f.detail = fehler.detail;
  return { fehler: f };
}
