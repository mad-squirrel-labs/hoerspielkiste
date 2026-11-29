/**
 * Reine Logik: MA-Elemente → Vertragstypen (MedienEintrag), Suchgruppierung, Folgensortierung,
 * strenge Instanzprüfung und Bild-URLs über den App-Server-Bildproxy.
 */
import type { FolgenReihenfolge, KindId, MedienArt, MedienEintrag, SucheAntwort } from "../../shared/api-typen.ts";
import type { MaProviderMapping } from "../../shared/ma-zugehoerigkeit.ts";
import type { MaMedienElement, MaSuchergebnis } from "../ma/typen.ts";

/** Bild-Angabe, wie MA sie liefert (metadata.images[] bzw. image). */
export interface MaBild {
  type?: string;
  path?: string;
  provider?: string;
  /** MA 2.10: Kennung für `/imageproxy/<proxy_id>` (64 Hex-Zeichen). */
  proxy_id?: string | null;
}

/** Gültige proxy_id von MA: genau 64 Hex-Zeichen. */
export const BILD_ID_MUSTER = /^[0-9a-f]{64}$/;

/** Größe, die der MA-Bildproxy liefert (MA erlaubt 0, 80, 160, 256, 512, 1024). */
export const BILD_GROESSE = 256;

function hatProxyId(b: MaBild | null | undefined): b is MaBild & { proxy_id: string } {
  return !!b && typeof b.proxy_id === "string" && BILD_ID_MUSTER.test(b.proxy_id.toLowerCase());
}

/** Zusätzlich gelesene, optionale Felder (nur lesend, keine Änderung am MA-Modul). */
export type MaElementErweitert = MaMedienElement & {
  image?: MaBild | null;
  year?: number | null;
  track_number?: number | null;
  metadata?: (MaMedienElement["metadata"] & { release_date?: string | null }) | null;
  album?: (NonNullable<MaMedienElement["album"]> & { image?: MaBild | null }) | null;
};

/** Pfad des MA-Bildproxys auf dem MA-Host. */
export const MA_BILDPROXY_PFAD = "/imageproxy";

/**
 * Strenge Instanzprüfung (Inhaberentscheidung 1): erlaubt nur, wenn provider_mappings einen Eintrag mit
 * provider_instance === Instanz des Kindes enthalten. Kein Rückfall auf den URI-Text.
 */
export function instanzMapping(element: unknown, instanz: string): MaProviderMapping | undefined {
  if (instanz === "" || typeof element !== "object" || element === null) return undefined;
  const liste = (element as { provider_mappings?: unknown }).provider_mappings;
  if (!Array.isArray(liste)) return undefined;
  return (liste as MaProviderMapping[]).find(
    (m) => typeof m === "object" && m !== null && m.provider_instance === instanz && typeof m.item_id === "string" && m.item_id !== "",
  );
}

/** URI des Elements in der Quelle des Kindes: `<instanz>://<media_type>/<item_id>`. */
export function kindUri(element: MaMedienElement, mapping: MaProviderMapping): string {
  return `${mapping.provider_instance}://${element.media_type}/${mapping.item_id}`;
}

function bildAus(element: MaElementErweitert): (MaBild & { proxy_id: string }) | undefined {
  const direkt = element.image;
  if (hatProxyId(direkt)) return direkt;
  const liste = element.metadata?.images;
  if (Array.isArray(liste)) {
    const passend = liste.find((b) => b?.type === "thumb" && hatProxyId(b)) ?? liste.find((b) => hatProxyId(b));
    if (hatProxyId(passend)) return passend;
  }
  const album = element.album?.image;
  if (hatProxyId(album)) return album;
  return undefined;
}

/** Basis-URL von MA (Protokoll, Host, Port) aus ma_url; ws/wss werden zu http/https. */
export function maHttpBasis(maUrl: string): string {
  const url = new URL(maUrl);
  const protokoll = url.protocol === "wss:" || url.protocol === "https:" ? "https:" : "http:";
  return `${protokoll}//${url.host}`;
}

/**
 * Bild-URL für den Browser: immer über /api/kinder/:kind/bild?id=<proxy_id>, nie mit Token.
 * MA 2.10 liefert Bilder nur noch unter /imageproxy/<proxy_id> (der alte ?path=-Weg antwortet 400).
 */
export function bildUrlFuer(element: MaElementErweitert, kindId: KindId, _maBasis?: string): string | undefined {
  const bild = bildAus(element);
  if (!bild) return undefined;
  return `/api/kinder/${kindId}/bild?id=${bild.proxy_id.toLowerCase()}`;
}

/** Folgennummer aus dem Titel, z. B. "Folge 101: …", "101/Der …", "Episode 7". */
export function folgenNummerAusTitel(titel: string): number | undefined {
  const m = /(?:folge|episode|teil|nr\.?)\s*(\d{1,4})\b/i.exec(titel) ?? /^\s*(\d{1,4})\s*[/:.\-–]/.exec(titel);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isInteger(n) ? n : undefined;
}

function medienArt(mediaType: string): MedienArt {
  if (mediaType === "artist") return "reihe";
  if (mediaType === "track") return "titel";
  // Hörbücher (audiobook) und Alben werden für die Oberfläche gleich dargestellt.
  return "album";
}

/** MA-Element → MedienEintrag. Die URI zeigt immer auf die Quelle des Kindes, falls bekannt. */
export function alsMedienEintrag(element: MaElementErweitert, kindId: KindId, maBasis: string, instanz: string): MedienEintrag {
  const mapping = instanzMapping(element, instanz);
  const art = medienArt(String(element.media_type));
  const eintrag: MedienEintrag = {
    uri: mapping ? kindUri(element, mapping) : element.uri,
    art,
    titel: element.name,
  };
  const interpret = element.artists?.map((a) => a?.name).filter((n): n is string => typeof n === "string" && n !== "").join(", ");
  if (interpret) eintrag.untertitel = interpret;
  const bild = bildUrlFuer(element, kindId, maBasis);
  if (bild) eintrag.bildUrl = bild;
  if (art === "album") {
    const nummer = folgenNummerAusTitel(element.name);
    if (nummer !== undefined) eintrag.folgenNummer = nummer;
  }
  if (typeof element.fully_played === "boolean") eintrag.gehoert = element.fully_played;
  if (typeof element.duration === "number" && element.duration > 0) eintrag.dauerSekunden = Math.round(element.duration);
  const datum = element.metadata?.release_date;
  if (typeof datum === "string" && /^\d{4}-\d{2}-\d{2}/.test(datum)) eintrag.erscheinungsdatum = datum.slice(0, 10);
  if (typeof element.favorite === "boolean") eintrag.favorit = element.favorite;
  return eintrag;
}

/** Suchgruppierung: Hörspiele/Alben (inkl. Hörbücher), Reihen/Interpreten, Einzeltitel. */
export function gruppiereSuche(
  ergebnis: Pick<MaSuchergebnis, "albums" | "audiobooks" | "artists" | "tracks">,
  umwandeln: (e: MaMedienElement) => MedienEintrag,
): Omit<SucheAntwort, "kind"> {
  return {
    alben: [...(ergebnis.albums ?? []), ...(ergebnis.audiobooks ?? [])].map(umwandeln),
    reihen: (ergebnis.artists ?? []).map(umwandeln),
    titel: (ergebnis.tracks ?? []).map(umwandeln),
  };
}

/** Sortierschlüssel-Datum: ISO-Datum oder Jahr; undefined, wenn unbekannt. */
function datumsSchluessel(e: MedienEintrag & { jahr?: number }): string | undefined {
  if (e.erscheinungsdatum) return e.erscheinungsdatum;
  if (typeof e.jahr === "number") return `${String(e.jahr).padStart(4, "0")}-00-00`;
  return undefined;
}

/**
 * Folgensortierung: "neueste" = höchste Folgennummer zuerst (ohne Nummern: neuestes Datum zuerst),
 * "aelteste" umgekehrt. Ohne Vergleichsschlüssel bleibt die MA-Reihenfolge erhalten (stabil).
 */
export function sortiereFolgen<T extends MedienEintrag & { jahr?: number }>(folgen: readonly T[], reihenfolge: FolgenReihenfolge): T[] {
  const richtung = reihenfolge === "neueste" ? -1 : 1;
  return folgen
    .map((f, i) => ({ f, i }))
    .sort((a, b) => {
      const na = a.f.folgenNummer;
      const nb = b.f.folgenNummer;
      if (na !== undefined && nb !== undefined && na !== nb) return (na - nb) * richtung;
      const da = datumsSchluessel(a.f);
      const db = datumsSchluessel(b.f);
      if (da !== undefined && db !== undefined && da !== db) return (da < db ? -1 : 1) * richtung;
      return a.i - b.i;
    })
    .map(({ f }) => f);
}

export const FOLGEN_STANDARD: FolgenReihenfolge = "neueste";

/** Prüft den Query-Parameter reihenfolge; undefined → Standard, Unbekanntes → null. */
export function leseReihenfolge(wert: string | undefined): FolgenReihenfolge | null {
  if (wert === undefined || wert === "") return FOLGEN_STANDARD;
  return wert === "neueste" || wert === "aelteste" ? wert : null;
}
