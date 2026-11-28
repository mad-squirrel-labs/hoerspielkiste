/** Typen des MA-Moduls. Rückgabetypen decken nur die genutzten Felder ab (R11). */
import type { MaElementMitMappings, MaProviderMapping } from "../../shared/ma-zugehoerigkeit.ts";

export type { MaProviderMapping };

/** Server-Info, die MA beim Verbinden ohne message_id sendet. */
export interface MaServerInfo {
  serverVersion: string;
  schemaVersion: number;
  minSupportedSchemaVersion: number;
}

export type VerbindungsZustand = "getrennt" | "verbinde" | "authentifiziere" | "bereit" | "auth-fehler";

export interface VerbindungsStatus {
  /** Bezeichnung ohne Geheimnisse, z. B. „Kind 1“ oder „Admin“. */
  name: string;
  zustand: VerbindungsZustand;
  serverInfo: MaServerInfo | null;
  /** Deutsche Warnung, wenn die Schema-Version außerhalb des getesteten Bereichs liegt. */
  schemaWarnung: string | null;
  /** Letzter Fehlertext (maskiert). */
  letzterFehler: string | null;
  /** Zeitpunkt des letzten Fehlers (ms seit Epoche, vom Zeitgeber). */
  letzterFehlerZeit: number | null;
  /** Geplanter Zeitpunkt des nächsten Verbindungsversuchs (ms seit Epoche) oder null. */
  naechsterVersuch: number | null;
  /** Anzahl fehlgeschlagener Versuche seit der letzten erfolgreichen Verbindung. */
  fehlversuche: number;
}

export const MA_EREIGNISSE = ["player_updated", "queue_updated", "queue_time_updated", "queue_items_updated"] as const;
export type MaEreignisName = (typeof MA_EREIGNISSE)[number];

export interface MaEreignis<T = unknown> {
  event: string;
  object_id: string | null;
  data: T;
}

export type MedienTyp = "artist" | "album" | "track" | "playlist" | "radio" | "audiobook" | "podcast" | "folder";

/** Gemeinsame genutzte Felder eines MA-Medienelements. */
export interface MaMedienElement extends MaElementMitMappings {
  item_id: string;
  provider: string;
  name: string;
  uri: string;
  media_type: MedienTyp | string;
  favorite?: boolean;
  provider_mappings?: MaProviderMapping[];
  metadata?: { images?: { type?: string; path?: string; provider?: string }[] | null } | null;
  duration?: number | null;
  artists?: { name: string; item_id?: string; uri?: string }[];
  album?: { name: string; item_id?: string; uri?: string } | null;
  resume_position_ms?: number | null;
  fully_played?: boolean | null;
}

export interface MaSuchergebnis {
  artists: MaMedienElement[];
  albums: MaMedienElement[];
  tracks: MaMedienElement[];
  playlists: MaMedienElement[];
  radio: MaMedienElement[];
  audiobooks: MaMedienElement[];
  podcasts: MaMedienElement[];
}

export interface MaPlayer {
  player_id: string;
  name?: string;
  display_name?: string;
  available?: boolean;
  powered?: boolean | null;
  playback_state?: string;
  state?: string;
  volume_level?: number | null;
  active_source?: string | null;
}

export interface MaQueueElement {
  queue_item_id: string;
  name: string;
  duration?: number | null;
  media_item?: MaMedienElement | null;
}

export interface MaQueue {
  queue_id: string;
  active?: boolean;
  display_name?: string;
  state?: string;
  current_index?: number | null;
  elapsed_time?: number;
  current_item?: MaQueueElement | null;
  dont_stop_the_music_enabled?: boolean;
  items?: number;
}

/** Ergebnis von sync über die Admin-Verbindung. */
export type AbgleichErgebnis = { status: "gestartet" } | { status: "nicht konfiguriert"; grund: string };
