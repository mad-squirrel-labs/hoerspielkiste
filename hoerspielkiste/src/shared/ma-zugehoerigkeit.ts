/**
 * Reine Logik zur Zugehörigkeit von Music-Assistant-Elementen zu einer Provider-Instanz
 * (Bibliotheksfilter, Instanz-Zugehörigkeit, URI-Prüfung). Ohne Laufzeitabhängigkeiten.
 *
 * Quelle der Feldnamen: music_assistant_models (ProviderMapping: item_id, provider_domain,
 * provider_instance, available, in_library: bool | None) und helpers.create_uri:
 * `<provider_instance_id_or_domain>://<media_type>/<item_id>`.
 */

/** Genutzte Felder eines provider_mapping-Eintrags. */
export interface MaProviderMapping {
  item_id?: string;
  provider_domain?: string;
  provider_instance?: string;
  available?: boolean;
  /** In MA ab models 1.1.x vorhanden; `null`/fehlend = unbekannt → sicher negativ. */
  in_library?: boolean | null;
}

/** Minimale Form eines Elements, das geprüft werden kann. */
export interface MaElementMitMappings {
  uri?: string;
  provider?: string;
  provider_mappings?: readonly MaProviderMapping[] | null;
}

function mappings(element: MaElementMitMappings): readonly MaProviderMapping[] {
  return Array.isArray(element.provider_mappings) ? element.provider_mappings : [];
}

/**
 * Bibliotheksfilter: Ein Element ist für eine Instanz „in der Bibliothek“, wenn ein provider_mapping
 * mit provider_instance === instanz und in_library === true existiert. Fehlende Daten ergeben `false`.
 */
export function istInBibliothek(element: MaElementMitMappings, instanz: string): boolean {
  if (instanz === "") return false;
  return mappings(element).some((m) => m.provider_instance === instanz && m.in_library === true);
}

/** Liefert nur die Elemente, die für die Instanz in der Bibliothek sind (Reihenfolge bleibt erhalten). */
export function filtereBibliothek<T extends MaElementMitMappings>(elemente: readonly T[], instanz: string): T[] {
  return elemente.filter((e) => istInBibliothek(e, instanz));
}

/** Zerlegt eine MA-URI `<instanz-oder-domain>://<media_type>/<item_id>`; unbekannte Formate → undefined. */
export function zerlegeMaUri(uri: string): { quelle: string; medienTyp: string; itemId: string } | undefined {
  const treffer = /^([A-Za-z0-9_-]+):\/\/([a-z_]+)\/(.+)$/.exec(uri);
  if (!treffer) return undefined;
  const [, quelle, medienTyp, itemId] = treffer;
  if (quelle === undefined || medienTyp === undefined || itemId === undefined) return undefined;
  return { quelle, medienTyp, itemId };
}

/**
 * URI-Zugehörigkeit: true nur, wenn die Quelle der URI exakt die Instanz ist.
 * `library://…`, reine Domain-URIs (z. B. `deezer://…`), fremde Instanzen und unbekannte Formate → false.
 */
export function uriGehoertZurInstanz(uri: string, instanz: string): boolean {
  if (instanz === "") return false;
  const teile = zerlegeMaUri(uri);
  return teile !== undefined && teile.quelle === instanz;
}

/**
 * Element-Zugehörigkeit: primär über provider_mappings (ein Mapping mit provider_instance === instanz).
 * Nur wenn ein Element gar keine provider_mappings hat, wird die URI exakt geprüft.
 */
export function elementGehoertZurInstanz(element: MaElementMitMappings, instanz: string): boolean {
  if (instanz === "") return false;
  const liste = mappings(element);
  if (liste.length > 0) return liste.some((m) => m.provider_instance === instanz);
  return typeof element.uri === "string" && uriGehoertZurInstanz(element.uri, instanz);
}
