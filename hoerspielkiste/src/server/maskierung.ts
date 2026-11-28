/**
 * Zentrale Maskierung von Geheimnissen (R17): alle ma_token, ma_admin_token, admin_pin sowie
 * Felder wie token/access_token in (verschachtelten) Objekten werden durch PLATZHALTER ersetzt.
 * Alle Logausgaben und Fehlermeldungen des MA-Moduls laufen hier hindurch.
 */

export const PLATZHALTER = "***";

/** Feldnamen, deren Werte immer maskiert werden (Vergleich ohne Groß-/Kleinschreibung). */
const GEHEIME_FELDER = new Set([
  "token",
  "access_token",
  "refresh_token",
  "ma_token",
  "matoken",
  "ma_admin_token",
  "maadmintoken",
  "admin_pin",
  "adminpin",
  "pin",
  "password",
  "passwort",
  "authorization",
]);

export type Maskierer = (wert: unknown) => unknown;

/** Schlüsselnamen für die Textmaskierung (Query-Parameter, key=value, JSON-Text). */
const GEHEIME_SCHLUESSEL_MUSTER =
  "access_token|refresh_token|ma_admin_token|ma_token|token|admin_pin|pin|password|passwort";

/** `?token=…`, `&pin=…`, `token: …`, `"token":"…"` – auch bei unbekannten Werten. */
const SCHLUESSEL_WERT_MUSTER = new RegExp(
  `((?:^|[^A-Za-z0-9_])"?(?:${GEHEIME_SCHLUESSEL_MUSTER})"?\\s*[=:]\\s*"?)([^\\s"&;,}\\]]+)`,
  "gi",
);
/** `Authorization: Bearer …` bzw. `Bearer …`. */
const BEARER_MUSTER = /(\bBearer\s+)([^\s"&;,}\]]+)/gi;

/**
 * Ersetzt alle Vorkommen der Geheimnisse in einem Text (längere zuerst) und zusätzlich Werte
 * geheimer Schlüssel in URL-Query, key=value- und JSON-Texten sowie Bearer-Tokens.
 */
export function maskiereText(text: string, geheimnisse: readonly string[]): string {
  let ergebnis = text
    .replace(SCHLUESSEL_WERT_MUSTER, (_t, vor: string) => `${vor}${PLATZHALTER}`)
    .replace(BEARER_MUSTER, (_t, vor: string) => `${vor}${PLATZHALTER}`);
  const sortiert = [...new Set(geheimnisse.filter((g) => typeof g === "string" && g.length > 0))].sort(
    (a, b) => b.length - a.length,
  );
  for (const geheimnis of sortiert) {
    ergebnis = ergebnis.split(geheimnis).join(PLATZHALTER);
  }
  return ergebnis;
}

/**
 * Maskiert beliebige Werte: Texte (bekannte Geheimnisse), Fehler (Nachricht), Arrays und Objekte
 * (geheime Feldnamen komplett, übrige Werte rekursiv). Liefert eine Kopie, das Original bleibt unverändert.
 */
export function maskiere(wert: unknown, geheimnisse: readonly string[], tiefe = 0): unknown {
  if (tiefe > 20) return PLATZHALTER;
  if (typeof wert === "string") return maskiereText(wert, geheimnisse);
  if (typeof wert === "number" || typeof wert === "bigint") {
    const text = String(wert);
    return maskiereText(text, geheimnisse) === text ? wert : PLATZHALTER;
  }
  if (wert instanceof Error) {
    return `${wert.name}: ${maskiereText(wert.message, geheimnisse)}`;
  }
  if (Array.isArray(wert)) return wert.map((w) => maskiere(w, geheimnisse, tiefe + 1));
  if (typeof wert === "object" && wert !== null) {
    const kopie: Record<string, unknown> = {};
    for (const [schluessel, inhalt] of Object.entries(wert)) {
      kopie[schluessel] = GEHEIME_FELDER.has(schluessel.toLowerCase())
        ? PLATZHALTER
        : maskiere(inhalt, geheimnisse, tiefe + 1);
    }
    return kopie;
  }
  return wert;
}

/** Erzeugt einen Maskierer mit fest hinterlegten Geheimnissen. */
export function erzeugeMaskierer(geheimnisse: readonly (string | undefined)[]): Maskierer {
  const liste = geheimnisse.filter((g): g is string => typeof g === "string" && g.length > 0);
  return (wert) => maskiere(wert, liste);
}

/** Maskiert und liefert immer einen Text (für Fehlertexte/Status). */
export function maskiereZuText(maskierer: Maskierer, wert: unknown): string {
  const m = maskierer(wert instanceof Error ? wert.message : wert);
  return typeof m === "string" ? m : JSON.stringify(m);
}

/** Minimaler Logger (z. B. console). */
export interface Logger {
  debug(...teile: unknown[]): void;
  info(...teile: unknown[]): void;
  warn(...teile: unknown[]): void;
  error(...teile: unknown[]): void;
}

/** Logger-Wrapper: jedes Argument läuft vor der Ausgabe durch den Maskierer. */
export function maskierenderLogger(ziel: Logger, maskierer: Maskierer): Logger {
  const m = (teile: unknown[]) => teile.map((t) => maskierer(t));
  return {
    debug: (...t) => ziel.debug(...m(t)),
    info: (...t) => ziel.info(...m(t)),
    warn: (...t) => ziel.warn(...m(t)),
    error: (...t) => ziel.error(...m(t)),
  };
}

/** Logger ohne Ausgabe (Standard in Tests/Bibliothekscode). */
export const STUMMER_LOGGER: Logger = { debug() {}, info() {}, warn() {}, error() {} };

/**
 * Typtreue Maskierung für Ausgaben mit festem Vertrag (z. B. SSE-Ereignisse): wendet den Maskierer an,
 * stellt aber Zahlen, Wahrheitswerte und die serverseitig erzeugten Zeitstempel-Felder (`ausgenommen`)
 * wieder her. Diese Werte stammen nie aus Geheimnissen; ohne Wiederherstellung würde z. B. eine PIN "2026"
 * aus einem Zeitstempel "***-11-28…" oder aus einer Fortschrittszahl den Text "***" machen.
 * Geheime Feldnamen (Token, PIN, …) bleiben immer maskiert.
 */
export function maskiereTyptreu<T>(maskierer: Maskierer, wert: T, ausgenommen: ReadonlySet<string> = new Set()): T {
  return stelleTypenWiederHer(wert, maskierer(wert), ausgenommen) as T;
}

function stelleTypenWiederHer(original: unknown, maskiert: unknown, ausgenommen: ReadonlySet<string>): unknown {
  if (typeof original === "number" || typeof original === "boolean") return original;
  if (Array.isArray(original) && Array.isArray(maskiert)) {
    return original.map((o, i) => stelleTypenWiederHer(o, maskiert[i], ausgenommen));
  }
  if (typeof original === "object" && original !== null && typeof maskiert === "object" && maskiert !== null && !Array.isArray(maskiert)) {
    const m = maskiert as Record<string, unknown>;
    const kopie: Record<string, unknown> = {};
    for (const [k, o] of Object.entries(original)) {
      if (GEHEIME_FELDER.has(k.toLowerCase())) kopie[k] = m[k];
      else if (ausgenommen.has(k) && typeof o === "string") kopie[k] = o;
      else kopie[k] = stelleTypenWiederHer(o, m[k], ausgenommen);
    }
    return kopie;
  }
  return maskiert;
}

/** Ersetzt nur die exakt bekannten Geheimnisse (Teilstring, längere zuerst); keine Schlüssel-Heuristik. */
function ersetzeGeheimnisse(text: string, geheimnisse: readonly string[]): string {
  const sortiert = [...new Set(geheimnisse.filter((g) => typeof g === "string" && g.length > 0))].sort(
    (a, b) => b.length - a.length,
  );
  let ergebnis = text;
  for (const g of sortiert) ergebnis = ergebnis.split(g).join(PLATZHALTER);
  return ergebnis;
}

/**
 * Maskiert in (verschachtelten) Objekten und Arrays alle String-Werte per
 * Teilstring-Ersetzung der konfigurierten Geheimnisse. Schlüsselnamen, Zahlen, Booleans, null und die Struktur bleiben
 * unverändert; Nicht-Geheimnisse (auch Texte wie "Pin: …") werden nicht angefasst. Leere Geheimnisse werden ignoriert.
 */
export function maskiereStrings(wert: unknown, geheimnisse: readonly string[], tiefe = 0): unknown {
  if (typeof wert === "string") return ersetzeGeheimnisse(wert, geheimnisse);
  if (tiefe > 50) return PLATZHALTER;
  if (Array.isArray(wert)) return wert.map((w) => maskiereStrings(w, geheimnisse, tiefe + 1));
  if (typeof wert === "object" && wert !== null) {
    const kopie: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(wert)) kopie[k] = maskiereStrings(v, geheimnisse, tiefe + 1);
    return kopie;
  }
  return wert;
}
