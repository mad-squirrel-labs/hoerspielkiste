import type { MedienEintrag, SucheAntwort } from "../../../src/shared/api-typen";

/** Verzögerung, bevor eine Eingabe gesendet wird. */
export const SUCHE_DEBOUNCE_MS = 400;
/** Höchstlänge laut Vertrag (Query-Parameter q, 1–100 Zeichen). */
export const SUCHE_MAX_LAENGE = 100;

export interface ErgebnisGruppe {
  schluessel: "alben" | "reihen" | "titel";
  titel: string;
  eintraege: MedienEintrag[];
}

const GRUPPEN: readonly Omit<ErgebnisGruppe, "eintraege">[] = [
  { schluessel: "alben", titel: "Hörspiele und Alben" },
  { schluessel: "reihen", titel: "Reihen und Interpreten" },
  { schluessel: "titel", titel: "Titel" },
];

/** Gruppen in fester Reihenfolge; leere Gruppen fehlen. */
export function gruppiereErgebnisse(antwort: Partial<SucheAntwort>): ErgebnisGruppe[] {
  return GRUPPEN.map((g) => ({ ...g, eintraege: Array.isArray(antwort[g.schluessel]) ? antwort[g.schluessel]! : [] })).filter(
    (g) => g.eintraege.length > 0,
  );
}

/** Bereinigter Suchbegriff oder null, wenn nicht gesucht werden soll. */
export function suchbegriff(eingabe: string): string | null {
  const q = eingabe.trim().slice(0, SUCHE_MAX_LAENGE);
  return q.length > 0 ? q : null;
}

/** Minimale Schnittstelle der Browser-Spracherkennung. */
export interface Spracherkennung {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
}
export type SpracherkennungKlasse = new () => Spracherkennung;

/** Liefert die Spracherkennung des Browsers, falls vorhanden (sonst kein Mikrofon-Knopf). */
export function spracherkennungKlasse(fenster: object): SpracherkennungKlasse | null {
  const w = fenster as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  const k = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof k === "function" ? (k as SpracherkennungKlasse) : null;
}

/** Erster erkannter Text oder leerer Text. */
export function erkannterText(ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }): string {
  const t = ev.results[0]?.[0]?.transcript;
  return typeof t === "string" ? t.trim() : "";
}
