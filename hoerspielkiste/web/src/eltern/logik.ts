import { ELTERN_ZUGANG_GUELTIG_MINUTEN, type ElternStatusAntwort, type KindId, type OeffentlichesKind } from "../../../src/shared/api-typen";

/** Ab so vielen Tagen bis zum Ablauf (oder weniger) erscheint die Token-Warnung. */
export const TOKEN_WARN_TAGE = 30;
/** Höchstlänge einer PIN-Eingabe. */
export const PIN_MAX_LAENGE = 12;

export const ELTERN_TEXTE = {
  pinFalsch: "Die PIN stimmt nicht. Versuch es noch einmal.",
  pinGesperrt: "Zu viele Versuche. Bitte kurz warten und dann noch einmal versuchen.",
  abgleichNichtMoeglich: "Favoriten können gerade nicht abgeglichen werden.",
  schemaTitel: "Music-Assistant-Schema prüfen",
  tokenTitel: "Token läuft bald ab",
  pinSetzenTitel: "Bitte PIN setzen",
  pinSetzenText: "Ohne admin_pin kann jede Person im Heimnetz den Elternbereich öffnen, auch den Not-Stopp.",
  sitzungAbgelaufen: "Der Elternbereich wurde aus Sicherheitsgründen geschlossen.",
} as const;

const TAG_MS = 24 * 60 * 60 * 1000;

/** Ganze Tage bis zum Ablauf (aufgerundet); null, wenn unbekannt oder ungültig. */
export function tageBisAblauf(ablauf: string | null, jetzt: number): number | null {
  if (ablauf === null) return null;
  const ms = Date.parse(ablauf);
  if (!Number.isFinite(ms)) return null;
  return Math.ceil((ms - jetzt) / TAG_MS);
}

export interface TokenWarnung {
  kind: KindId;
  name: string;
  tage: number | null;
}

/** Warnung, wenn ein Token in ≤ 30 Tagen abläuft (oder der Server selbst warnt). */
export function tokenWarnungen(status: ElternStatusAntwort, kinder: readonly OeffentlichesKind[], jetzt: number): TokenWarnung[] {
  const liste = Array.isArray(status.tokenAblauf) ? status.tokenAblauf : [];
  return liste
    .map((t) => ({ t, tage: tageBisAblauf(t.ablauf, jetzt) }))
    .filter(({ t, tage }) => t.warnung === true || (tage !== null && tage <= TOKEN_WARN_TAGE))
    .map(({ t, tage }) => ({ kind: t.kind, name: kinder.find((k) => k.id === t.kind)?.name ?? `#${t.kind}`, tage }));
}

export function tokenWarnText(w: TokenWarnung): string {
  if (w.tage === null) return `Der Zugang für ${w.name} sollte erneuert werden.`;
  if (w.tage <= 0) return `Der Zugang für ${w.name} ist abgelaufen.`;
  return `Der Zugang für ${w.name} läuft in ${w.tage} ${w.tage === 1 ? "Tag" : "Tagen"} ab.`;
}

/** Schema-Warnung: Der Server kennt den getesteten Bereich und meldet ihn als Kennzeichen. */
export function schemaWarnung(status: ElternStatusAntwort): boolean {
  return status.ma?.schemaWarnung === true;
}

export function erreichbarText(wert: boolean | null | undefined): "Erreichbar" | "Nicht erreichbar" | "Unbekannt" {
  return wert === true ? "Erreichbar" : wert === false ? "Nicht erreichbar" : "Unbekannt";
}

/** Hängt eine Ziffer an die PIN-Eingabe an (begrenzt auf PIN_MAX_LAENGE). */
export function pinAnhaengen(pin: string, ziffer: string): string {
  return /^\d$/.test(ziffer) && pin.length < PIN_MAX_LAENGE ? pin + ziffer : pin;
}

/**
 * Ablaufzeitpunkt (ms) einer Eltern-Sitzung. Nutzt `gueltigBis` vom Server; fehlt es oder ist es ungültig,
 * gilt vorsichtshalber die Standarddauer ab jetzt.
 */
export function sitzungsAblauf(gueltigBis: string | undefined, jetzt: number): number {
  const ms = gueltigBis ? Date.parse(gueltigBis) : Number.NaN;
  const standard = jetzt + ELTERN_ZUGANG_GUELTIG_MINUTEN * 60_000;
  return Number.isFinite(ms) ? Math.min(ms, standard) : standard;
}
