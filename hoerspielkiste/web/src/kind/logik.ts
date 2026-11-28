import type { BibliothekAntwort, MedienEintrag, ZuletztAntwort } from "../../../src/shared/api-typen";

export interface BibliothekDaten {
  zuletzt: MedienEintrag[];
  hoerspiele: MedienEintrag[];
}

function eintraege(wert: { eintraege?: unknown } | null | undefined): MedienEintrag[] {
  return Array.isArray(wert?.eintraege)
    ? (wert.eintraege as unknown[]).filter(
        (e): e is MedienEintrag => typeof e === "object" && e !== null && typeof (e as MedienEintrag).uri === "string" && typeof (e as MedienEintrag).titel === "string",
      )
    : [];
}

/** Führt Bibliothek und Zuletzt-gehört zusammen und verwirft ungültige Einträge. */
export function bibliothekDaten(bibliothek: BibliothekAntwort, zuletzt: ZuletztAntwort): BibliothekDaten {
  return { hoerspiele: eintraege(bibliothek), zuletzt: eintraege(zuletzt) };
}

export function istBibliothekLeer(d: BibliothekDaten): boolean {
  return d.hoerspiele.length === 0 && d.zuletzt.length === 0;
}

/** Reihen/Interpreten öffnen ihre Folgenliste; Alben und Titel werden abgespielt. */
export function kartenAktion(e: MedienEintrag): "folgen" | "abspielen" {
  return e.art === "reihe" ? "folgen" : "abspielen";
}

/** Zugänglicher Name einer Karte; beginnt mit dem sichtbaren Titel. */
export function kartenLabel(e: MedienEintrag): string {
  if (kartenAktion(e) === "folgen") return `${e.titel}, Folgen ansehen`;
  return `${e.titel}${e.gehoert === true ? ", schon gehört" : ""}, abspielen`;
}

export function favoritLabel(favorit: boolean): string {
  return favorit ? "Aus Favoriten entfernen" : "Zu Favoriten hinzufügen";
}
