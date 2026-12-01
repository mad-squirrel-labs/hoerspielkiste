import { LAUTSTAERKE_MAX, LAUTSTAERKE_MIN, type JetztLaeuft, type KindId, type SseEreignis } from "../../../src/shared/api-typen";

/** Schrittweite der Lautstärke-Knöpfe. */
export const LAUTSTAERKE_SCHRITT = 5;

/** Wirksames Maximum: nie über dem Vertragsmaximum, nie über dem Server-Maximum. */
export function wirksamesMaximum(...maxima: (number | null | undefined)[]): number {
  const gueltig = maxima.filter((m): m is number => typeof m === "number" && Number.isFinite(m));
  if (gueltig.length === 0) return LAUTSTAERKE_MIN;
  return Math.max(LAUTSTAERKE_MIN, Math.min(LAUTSTAERKE_MAX, ...gueltig.map(Math.floor)));
}

/**
 * Begrenzt einen (ggf. manipulierten) Wert auf 0..max und rundet ganzzahlig.
 * Nicht-Zahlen (NaN, Text) ergeben den aktuellen Wert, ebenfalls begrenzt.
 */
export function begrenzeLautstaerke(wert: unknown, max: number, aktuell: number): number {
  const obergrenze = wirksamesMaximum(max);
  const zahl = typeof wert === "number" ? wert : typeof wert === "string" && wert.trim() !== "" ? Number(wert) : NaN;
  const basis = Number.isFinite(zahl) ? zahl : aktuell;
  const sicher = Number.isFinite(basis) ? Math.round(basis) : LAUTSTAERKE_MIN;
  return Math.min(obergrenze, Math.max(LAUTSTAERKE_MIN, sicher));
}

/** Zeit als m:ss bzw. h:mm:ss. */
export function formatZeit(sekunden: number | null | undefined): string {
  if (typeof sekunden !== "number" || !Number.isFinite(sekunden) || sekunden < 0) return "0:00";
  const s = Math.floor(sekunden);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

export interface FortschrittAnzeige {
  aktuell: number;
  gesamt: number;
  prozent: number;
  /** Deutscher Text für aria-valuetext. */
  text: string;
  bezug: "Folge" | "Titel";
}

export function fortschrittAnzeige(status: JetztLaeuft): FortschrittAnzeige | null {
  const gesamt = status.dauerSekunden;
  if (typeof gesamt !== "number" || !(gesamt > 0)) return null;
  const aktuell = Math.min(gesamt, Math.max(0, status.fortschrittSekunden ?? 0));
  return {
    aktuell: Math.floor(aktuell),
    gesamt: Math.floor(gesamt),
    prozent: Math.round((aktuell / gesamt) * 1000) / 10,
    text: `${formatZeit(aktuell)} von ${formatZeit(gesamt)}`,
    bezug: status.fortschrittBezug === "folge" ? "Folge" : "Titel",
  };
}

/** Läuft für dieses Kind gerade etwas (bzw. ist eine Warteschlange geladen)? */
export function hatWiedergabe(status: JetztLaeuft | undefined): status is JetztLaeuft & { folge: NonNullable<JetztLaeuft["folge"]> } {
  return !!status && status.folge !== null;
}

/** Zeile für Kapitel/Track. */
export function kapitelText(status: JetztLaeuft): string | null {
  if (!status.titel) return null;
  return status.titel.nummer !== undefined ? `${status.titel.nummer}. ${status.titel.titel}` : status.titel.titel;
}

export type StatusSammlung = Readonly<Record<KindId, JetztLaeuft>>;

/** Wendet ein SSE-Ereignis auf die Statussammlung an (rein, ohne Fetch). */
export function wendeEreignisAn(stati: StatusSammlung, e: SseEreignis): StatusSammlung {
  switch (e.typ) {
    case "jetzt_laeuft":
      return { ...stati, [e.kind]: e.daten };
    case "fortschritt": {
      const alt = stati[e.kind];
      return alt ? { ...stati, [e.kind]: { ...alt, fortschrittSekunden: e.fortschrittSekunden, stand: e.stand } } : stati;
    }
    case "lautstaerke": {
      const alt = stati[e.kind];
      return alt ? { ...stati, [e.kind]: { ...alt, lautstaerke: e.lautstaerke, maxLautstaerke: e.maxLautstaerke } } : stati;
    }
    case "player_status": {
      const alt = stati[e.kind];
      return alt ? { ...stati, [e.kind]: { ...alt, erreichbar: e.erreichbar } } : stati;
    }
    default:
      return stati;
  }
}

/** Zählt den Fortschritt lokal hoch, solange "spielt" (zwischen Ereignissen, ohne Polling). */
export function zaehleFortschritt(stati: StatusSammlung, sekunden: number): StatusSammlung {
  let geaendert = false;
  const neu: Record<KindId, JetztLaeuft> = { ...stati };
  for (const [schluessel, s] of Object.entries(stati)) {
    if (s.zustand !== "spielt" || s.fortschrittSekunden === null) continue;
    const ziel = s.fortschrittSekunden + sekunden;
    const begrenzt = s.dauerSekunden ? Math.min(s.dauerSekunden, ziel) : ziel;
    if (begrenzt !== s.fortschrittSekunden) {
      neu[Number(schluessel)] = { ...s, fortschrittSekunden: begrenzt };
      geaendert = true;
    }
  }
  return geaendert ? neu : stati;
}

/** Schlüssel für den Zustand der Wiedergabeleiste (zugeklappt) auf diesem Gerät. */
export const LEISTE_ZU_SCHLUESSEL = "hoerspielkiste.leisteZu";

/** Ist die Wiedergabeleiste auf diesem Gerät zugeklappt? Unlesbarer Speicher ergibt „aufgeklappt“. */
export function leseLeisteZu(speicher: Pick<Storage, "getItem"> | null): boolean {
  try {
    return speicher?.getItem(LEISTE_ZU_SCHLUESSEL) === "ja";
  } catch {
    return false;
  }
}

/** Merkt sich den Zustand der Wiedergabeleiste; Fehler des Speichers werden ignoriert. */
export function schreibeLeisteZu(speicher: Pick<Storage, "setItem"> | null, zu: boolean): void {
  try {
    speicher?.setItem(LEISTE_ZU_SCHLUESSEL, zu ? "ja" : "nein");
  } catch {
    // Ohne Speicher gilt der Zustand nur bis zum Neuladen.
  }
}
