/** Reine, testbare Backoff-Logik für den Reconnect (R7, AK8). */

export interface BackoffEinstellungen {
  /** Wartezeit für Versuch 0 in ms. */
  readonly startMs: number;
  /** Multiplikator je Versuch (≥ 1). */
  readonly faktor: number;
  /** Obergrenze in ms; wird nie überschritten. */
  readonly maxMs: number;
  /**
   * Optionaler Jitter-Anteil 0…1: die Wartezeit wird um bis zu diesen Anteil verkürzt
   * (zufall() ∈ [0,1)), damit mehrere Verbindungen nicht gleichzeitig neu verbinden.
   */
  readonly jitter?: number;
}

export const STANDARD_BACKOFF: BackoffEinstellungen = Object.freeze({
  startMs: 1_000,
  faktor: 2,
  maxMs: 60_000,
  jitter: 0.2,
});

/** Wartezeit vor Versuch `versuch` (0-basiert). Ohne Jitter deterministisch und monoton steigend. */
export function berechneBackoff(
  versuch: number,
  einstellungen: BackoffEinstellungen = STANDARD_BACKOFF,
  zufall: () => number = Math.random,
): number {
  const { startMs, maxMs } = einstellungen;
  const faktor = Math.max(1, einstellungen.faktor);
  const n = Math.max(0, Math.floor(Number.isFinite(versuch) ? versuch : 0));
  const basis = Math.min(maxMs, startMs * Math.pow(faktor, n));
  const jitter = Math.min(1, Math.max(0, einstellungen.jitter ?? 0));
  if (jitter === 0) return Math.round(basis);
  const z = Math.min(1, Math.max(0, zufall()));
  return Math.round(basis * (1 - jitter * z));
}
