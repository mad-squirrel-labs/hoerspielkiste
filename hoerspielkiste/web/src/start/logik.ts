import type { KindId } from "../../../src/shared/api-typen";
import type { Route } from "../gemeinsam/navigation";

/** localStorage-Schlüssel der pro Gerät gemerkten Startauswahl. Wert: "start" oder KindId als Dezimalzahl. */
export const GERAETESTART_SCHLUESSEL = "hoerspielkiste.geraetestart";

/** Liest die Startauswahl und prüft sie gegen die Server-Kinderliste. Ungültig → null (Startbildschirm). */
export function leseGeraetestart(speicher: Pick<Storage, "getItem"> | null, kinder: readonly KindId[]): KindId | null {
  let wert: string | null = null;
  try {
    wert = speicher?.getItem(GERAETESTART_SCHLUESSEL) ?? null;
  } catch {
    return null;
  }
  if (wert === null || !/^\d{1,3}$/.test(wert)) return null;
  const kind = Number(wert);
  return kinder.includes(kind) ? kind : null;
}

/** Speichert die Startauswahl (null = Startbildschirm). Gibt false zurück, wenn der Speicher nicht nutzbar ist. */
export function schreibeGeraetestart(speicher: Pick<Storage, "setItem"> | null, kind: KindId | null): boolean {
  try {
    speicher?.setItem(GERAETESTART_SCHLUESSEL, kind === null ? "start" : String(kind));
    return speicher !== null;
  } catch {
    return false;
  }
}

/**
 * Route beim App-Start. Der gespeicherte Gerätestart hat Vorrang vor einem (z. B. nach Neuladen
 * stehengebliebenen) Hash; nur Ansichten innerhalb des gemerkten Kinderbereichs bleiben erhalten.
 * Ohne Gerätestart gilt ein gültiger Hash, sonst der Startbildschirm.
 */
export function startRoute(ausHash: Route | null, geraetestart: KindId | null): Route {
  if (geraetestart !== null) {
    const imBereich = ausHash !== null && (ausHash.seite === "kind" || ausHash.seite === "folgen") && ausHash.kind === geraetestart;
    return imBereich ? ausHash : { seite: "kind", kind: geraetestart, ansicht: "bibliothek" };
  }
  return ausHash ?? { seite: "start" };
}

/** Erster Buchstabe des Namens (Unicode-sicher), groß geschrieben. */
export function initiale(name: string): string {
  const erstes = Array.from(name.trim())[0];
  return erstes ? erstes.toLocaleUpperCase("de-DE") : "?";
}

const HEX = /^#([0-9a-f]{6})$/i;

export function istHexFarbe(wert: unknown): wert is string {
  return typeof wert === "string" && HEX.test(wert);
}

function kanaele(hex: string): [number, number, number] {
  const h = hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

/** Relative Helligkeit nach WCAG 2.x. */
export function relativeHelligkeit(hex: string): number {
  const [r, g, b] = kanaele(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function kontrastVerhaeltnis(a: string, b: string): number {
  const [hell, dunkel] = [relativeHelligkeit(a), relativeHelligkeit(b)].sort((x, y) => y - x) as [number, number];
  return (hell + 0.05) / (dunkel + 0.05);
}

export const TEXT_DUNKEL = "#111827";
export const TEXT_HELL = "#FFFFFF";
const AA = 4.5;

function mische(a: string, b: string, anteilB: number): string {
  const ka = kanaele(a);
  const kb = kanaele(b);
  return `#${ka
    .map((c, i) => Math.round(c * (1 - anteilB) + kb[i]! * anteilB).toString(16).padStart(2, "0"))
    .join("")}`;
}

export interface KachelFarben {
  hintergrund: string;
  text: string;
  /** 2-px-Kontur: kontrastreiche Variante der Kachelfarbe. */
  kontur: string;
  /** true, wenn weder Schwarz noch Weiß 4,5:1 erreicht → Auflage in Textfarbe mit 12 % Opazität. */
  auflage: boolean;
}

/** Bestimmt aus der servergelieferten Kinderfarbe Text-, Kontur- und Auflagefarben. */
export function kachelFarben(farbe: string): KachelFarben {
  const hintergrund = istHexFarbe(farbe) ? farbe : "#204B78";
  const kDunkel = kontrastVerhaeltnis(hintergrund, TEXT_DUNKEL);
  const kHell = kontrastVerhaeltnis(hintergrund, TEXT_HELL);
  const text = kDunkel >= kHell ? TEXT_DUNKEL : TEXT_HELL;
  let kontur = mische(hintergrund, text, 0.6);
  if (kontrastVerhaeltnis(kontur, hintergrund) < 3) kontur = text;
  return { hintergrund, text, kontur, auflage: Math.max(kDunkel, kHell) < AA };
}
