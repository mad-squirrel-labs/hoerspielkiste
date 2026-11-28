/**
 * EINZIGE Datei mit Music-Assistant-Befehlsnamen (R10/AK19). Andere Dateien des MA-Moduls
 * verwenden ausschließlich diese Konstanten.
 *
 * Sicherheitsgrad (Anhang A):
 *   [V] im Quelltext gelesen, [Z] aus Zusammenfassung abgeleitet, [?] nicht verifiziert.
 *
 * Quellen (geprüft am 28.11.2026):
 *   - "client": PyPI-Paket music-assistant-client 1.7.0 (letzte Version vor MA 2.11-Befehlen,
 *     höchstes require_schema 46/47 → MA 2.10-Linie) und 1.8.1 zum Vergleich.
 *   - "models": PyPI-Paket music-assistant-models 1.1.254 (ServerInfoMessage, ProviderMapping).
 *   - "Anhang A": Recherche des Inhabers aus dem Server-Branch stable.
 *   Der Server-Quellcode 2.10.13 selbst ist nicht als Paket verfügbar; verbindlich bleibt
 *   /api-docs/commands.json des laufenden Servers – bestätigt wird über die Diagnose.
 */

export const MA_BEFEHLE = {
  /** [V] Anhang A.2 + client 1.7.0 (`send_command("auth", token=…)`). */
  auth: "auth",

  // --- Suche und Elemente --------------------------------------------------------------------
  /** [V] Anhang A.4 + client 1.7.0: search_query, media_types, limit, library_only; providers laut Anhang A [V]. */
  suche: "music/search",
  /** [V] client 1.7.0: item_by_uri(uri). Anhang A: [Z]. */
  elementPerUri: "music/item_by_uri",

  // --- Bibliothekslisten ---------------------------------------------------------------------
  /** [V] client 1.7.0: artists.library_items(favorite, search, limit, offset, order_by, …) → Liste. */
  bibliothekInterpreten: "music/artists/library_items",
  /** [V] client 1.7.0: albums.library_items(…) → Liste. */
  bibliothekAlben: "music/albums/library_items",
  /** [V] client 1.7.0: audiobooks.library_items(…) → Liste. */
  bibliothekHoerbuecher: "music/audiobooks/library_items",
  /** [V] client 1.7.0: artist_albums(item_id, provider_instance_id_or_domain, …). */
  albenEinesInterpreten: "music/artists/artist_albums",
  /** [V] client 1.7.0: album_tracks(item_id, provider_instance_id_or_domain, in_library_only, …). */
  titelEinesAlbums: "music/albums/album_tracks",

  // --- Verlauf -------------------------------------------------------------------------------
  /** [V] client 1.7.0: recently_played_items(limit, media_types, …). Anhang A: [Z]. */
  zuletztGespielt: "music/recently_played_items",
  /** [V] client 1.7.0: in_progress_items(limit, all_users). Anhang A: [Z]. */
  inBearbeitung: "music/in_progress_items",

  // --- Favoriten (O4: Schreibweg ins richtige Kinderprofil unverifiziert) --------------------
  /** [V] Name aus client 1.7.0: add_item(item=<uri oder Element>). Wirkung pro Benutzer [?]. */
  favoritSetzen: "music/favorites/add_item",
  /** [V] Name aus client 1.7.0: remove_item(media_type, library_item_id). Wirkung pro Benutzer [?]. */
  favoritEntfernen: "music/favorites/remove_item",

  // --- Abgleich (nur Admin-Verbindung) -------------------------------------------------------
  /** [V] Name aus client 1.7.0: sync(media_types?, providers?). Admin-Recht laut Anhang A [Z]. */
  abgleich: "music/sync",

  // --- Player --------------------------------------------------------------------------------
  /** [V] Anhang A.4 + client 1.7.0. */
  playerAlle: "players/all",
  /** [V] Anhang A.4 (players/get(player_id)); im client 1.7.0 nicht direkt genutzt. */
  playerHolen: "players/get",
  /** [V] client 1.7.0: volume_set(player_id, volume_level). Anhang A: hohe Sicherheit. */
  lautstaerkeSetzen: "players/cmd/volume_set",

  // --- Queues --------------------------------------------------------------------------------
  /** [V] Anhang A.4 (player_queues/get(queue_id)). */
  queueHolen: "player_queues/get",
  /** [V] Anhang A.4 + client 1.7.0: items(queue_id, limit, offset). */
  queueElemente: "player_queues/items",
  /** [V] Anhang A.4 + client 1.7.0: get_active_queue(player_id) (ab Schema 27 nativ). */
  aktiveQueue: "player_queues/get_active_queue",
  /** [V] Anhang A.4 + client 1.7.0: play_media(queue_id, media, option, radio_mode, start_item, …). */
  abspielen: "player_queues/play_media",
  /** [V] Anhang A.4 + client 1.7.0. */
  playPause: "player_queues/play_pause",
  /** [V] Anhang A.4 + client 1.7.0. */
  weiter: "player_queues/next",
  /** [V] Anhang A.4 + client 1.7.0. */
  zurueck: "player_queues/previous",
  /** [V] Anhang A.4 + client 1.7.0. */
  stopp: "player_queues/stop",
  /** [V] Anhang A.4 + client 1.7.0: seek(queue_id, position). */
  springen: "player_queues/seek",

  // --- Autoplay (O1) -------------------------------------------------------------------------
  /**
   * [V] client 1.7.0: dont_stop_the_music(queue_id, dont_stop_the_music_enabled) – Autoplay-Befehl
   * der MA-2.10-Linie. `player_queues/autoplay` gibt es dort NICHT (erst client 1.8.0, Schema ≥ 101).
   */
  autoplay210: "player_queues/dont_stop_the_music",
  /**
   * [V] client 1.8.x: autoplay(queue_id, autoplay_enabled), require_schema=101 (MA 2.11-Linie).
   * Wird nur genutzt, wenn der Server schema_version ≥ AUTOPLAY_NEU_AB_SCHEMA meldet.
   */
  autoplayNeu: "player_queues/autoplay",
  // Crossfade (player_queues/crossfade) wird bewusst NIE gesendet (R13) und ist daher nicht aufgeführt.
} as const;

export type MaBefehl = (typeof MA_BEFEHLE)[keyof typeof MA_BEFEHLE];

/** [V] client 1.8.x: `player_queues/autoplay` hat require_schema=101. */
export const AUTOPLAY_NEU_AB_SCHEMA = 101;

/**
 * Getesteter Schema-Bereich (R9, O2). [V] models api.py: Felder „added in schema version 32 (MA v2.10)“
 * und „added in schema version 87 (MA v2.11)“ → MA 2.10.x liegt in 32…86. Der genaue Wert von
 * MA 2.10.13 ist ohne Server-Quellcode nicht sicher lesbar [?]; die Diagnose zeigt den echten Wert.
 */
export const GETESTETER_SCHEMA_BEREICH = Object.freeze({ min: 32, max: 86 });

/**
 * Schema, das dieser Client spricht (nur Befehle der 2.10-Linie). Meldet der Server ein höheres
 * min_supported_schema_version, wird gewarnt.
 */
export const CLIENT_SCHEMA_VERSION = GETESTETER_SCHEMA_BEREICH.min;

/** Befehle, die die Admin-Verbindung ausführen darf (R6). */
export const ADMIN_ERLAUBTE_BEFEHLE: ReadonlySet<string> = new Set([MA_BEFEHLE.abgleich]);
