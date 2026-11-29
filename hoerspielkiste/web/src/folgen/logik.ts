import type { FolgenReihenfolge, MedienEintrag } from "../../../src/shared/api-typen";

export const SORTIER_TEXTE: Record<FolgenReihenfolge, string> = {
  neueste: "Neueste zuerst",
  aelteste: "Älteste zuerst",
};

function gueltigeNummer(e: MedienEintrag): number | null {
  return typeof e.folgenNummer === "number" && Number.isFinite(e.folgenNummer) ? e.folgenNummer : null;
}

/** Folgennummer aus dem Titel, z. B. "Folge 12: …", "Teil 3", "Nr. 5", "012 – …" oder "#7 …"; sonst null. */
export function nummerAusTitel(titel: string): number | null {
  const treffer =
    /(?:^|[\s(\[,:–-])(?:folge|teil|episode|nr\.?|band|kapitel)\s*#?\s*(\d{1,4})(?!\d)/i.exec(titel) ??
    /^\s*#?(\d{1,3})(?=\s*[:.)/–-]|\s)/.exec(titel);
  if (!treffer) return null;
  const n = Number(treffer[1]);
  return Number.isFinite(n) ? n : null;
}

/** Sortiernummer: Vertragsfeld folgenNummer, sonst die aus dem Titel geparste Nummer. */
function sortierNummer(e: MedienEintrag): number | null {
  return gueltigeNummer(e) ?? (typeof e.titel === "string" ? nummerAusTitel(e.titel) : null);
}

function datumMs(e: MedienEintrag): number | null {
  if (typeof e.erscheinungsdatum !== "string") return null;
  const ms = Date.parse(e.erscheinungsdatum);
  return Number.isFinite(ms) ? ms : null;
}

const titelVergleich = new Intl.Collator("de-DE", { numeric: true, sensitivity: "base" });

/**
 * Sortiert Folgen (R8): primär nach folgenNummer aus dem Vertrag, sonst nach der aus dem Titel geparsten Nummer,
 * sonst nach Erscheinungsdatum. Gruppen: 1) mit Nummer, 2) ohne Nummer mit Datum, 3) Rest nach Titel.
 * "neueste" kehrt Nummer und Datum um; Titel bleiben alphabetisch. Gleichstand → ursprüngliche Reihenfolge.
 */
export function sortiereFolgen(folgen: readonly MedienEintrag[], reihenfolge: FolgenReihenfolge): MedienEintrag[] {
  const richtung = reihenfolge === "neueste" ? -1 : 1;
  const mitSchluessel = folgen.map((folge, index) => {
    const nummer = sortierNummer(folge);
    const datum = datumMs(folge);
    const gruppe = nummer !== null ? 0 : datum !== null ? 1 : 2;
    return { folge, index, gruppe, wert: nummer ?? datum ?? 0 };
  });
  mitSchluessel.sort((a, b) => {
    if (a.gruppe !== b.gruppe) return a.gruppe - b.gruppe;
    let v = 0;
    if (a.gruppe < 2) v = (a.wert - b.wert) * richtung;
    else v = titelVergleich.compare(a.folge.titel, b.folge.titel);
    return v !== 0 ? v : a.index - b.index;
  });
  return mitSchluessel.map((s) => s.folge);
}

/** Datum für die Anzeige (deutsch), nur wenn gültig. */
export function datumText(e: MedienEintrag): string | null {
  const ms = datumMs(e);
  if (ms === null) return null;
  return new Date(ms).toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** Zugänglicher Name einer Folgenzeile, z. B. "Folge 12, Titel, schon gehört, abspielen". */
export function folgenLabel(e: MedienEintrag): string {
  const teile: string[] = [];
  const nummer = gueltigeNummer(e);
  if (nummer !== null) teile.push(`Folge ${nummer}`);
  teile.push(e.titel);
  if (e.gehoert === true) teile.push("schon gehört");
  teile.push("abspielen");
  return teile.join(", ");
}


/** true, wenn der Titel die Folgennummer schon enthält (z. B. "Folge 127: …") – dann keine doppelte Nummer. */
export function titelNenntNummer(titel: string, nummer: number): boolean {
  return new RegExp(`(^|\\D)${nummer}(\\D|$)`).test(titel);
}
