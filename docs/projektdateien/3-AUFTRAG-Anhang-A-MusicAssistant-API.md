## Anhang A – Music-Assistant-API (Recherche)

Recherche aus dem MA-Quellcode vom 27.11.2026:
- Server-Branch `stable`;
- Modelle aus `music-assistant/models` `main`.

Markierungen:
- **[V]** im Quelltext gelesen;
- **[Z]** aus einer Zusammenfassung abgeleitet;
- **[?]** nicht verifiziert.

**Verbindlich ist immer `/api-docs/commands.json`, `/api-docs/openapi.json` und `/api-docs/schemas.json` des laufenden
Servers.** Die Schema-Version meldet der Server beim Verbindungsaufbau. Die App prüft sie und warnt im Elternbereich,
wenn sie außerhalb des getesteten Bereichs liegt.

### A.1 Transport
- WebSocket: `ws://<host>:8095/ws` [V]. Unverschlüsselt (HTTP) by design.
- Beim Verbinden schickt der Server zuerst eine Server-Info ohne `message_id` [V]:
  - `server_id`, `server_version`, `schema_version`, `min_supported_schema_version`, `base_url`, `onboard_done` und weitere.
- Anfrage: `{"message_id": "<str>", "command": "<str>", "args": {…}}` [V].
- Erfolg: `{"message_id", "result", "partial"?}`. Große Ergebnisse kommen in Teilen zu je 500 mit `partial: true` [V].
- Fehler: `{"message_id", "error_code", "details", …}`, generisch `error_code` 999 [V].
- Events: `{"event", "object_id", "data"}` [V]. Es gibt **keinen Subscribe-Befehl**: Nach erfolgreichem `auth` kommen
  Events automatisch [V].
  - Relevante Events: `player_updated`, `queue_updated`, `queue_time_updated`, `queue_items_updated` [V/Z].
- HTTP-Alternative: `POST /api` mit `Authorization: Bearer <token>` und demselben JSON-Körper. Antwort ist das nackte
  Ergebnis [V]. Für Browser ungeeignet, weil keine CORS-Preflight-Route existiert [Z]. Spielt für uns keine Rolle,
  denn nur der App-Server spricht mit MA.

### A.2 Anmeldung
- Erste Nachricht nach dem Verbinden: `{"command": "auth", "args": {"token": "<token>"}}` (alternativ der Schlüssel
  `access_token`) [V].
  - Erfolg: `{"authenticated": true, "user": {…}}`.
  - Vorher liefern alle Befehle `AuthenticationRequired` [V].
- Der WebSocket liest **keine** Header und prüft **kein** `Origin`. Der Token ist die einzige Sperre [V].
- Langlebige Token:
  - Befehl `auth/token/create(name, user_id?)` [Z]. Für einen fremden `user_id` braucht man `users.manage`, also Admin [Z].
  - **Für Gast-Benutzer gibt es keine langlebigen Token** [Z]. Deshalb bekommen `kind1`/`kind2` die Rolle `user`.
  - **Gültigkeit 365 Tage ohne Verlängerung** [V].
    - Die App zeigt im Elternbereich das Ablaufdatum, falls ermittelbar.
    - Ab 30 Tagen vor Ablauf erscheint ein deutlicher Hinweis.
    - Der README beschreibt die jährliche Erneuerung.
  - Weitere Befehle: `auth/tokens` (Liste) und `auth/token/revoke(token_id)` [Z].
  - Laut Client-Doku erzeugt man Token im MA-UI unter **Einstellungen → Profil** [?].

### A.3 Benutzer, Rollen, Filter
- `User`-Felder [V]:
  - `user_id`, `username`, `role`, `enabled`, `display_name`;
  - `provider_filter: list[str]` und `player_filter: list[str]`. Eine leere Liste bedeutet „alles erlaubt“;
  - **`allow_explicit: bool`**: für die Kinder auf `false` setzen. Das ist relevant für Test E.
- Rolle `user` hat [V]:
  - `library.read`/`library.write`;
  - `players.read`/`players.control`;
  - `queues.read`/`queues.control`;
  - `providers.read`, `config.providers.read`, `config.core.read`, `system.read`.
  - **Kein** `library.manage`: `music/sync` (Favoriten-Abgleich) braucht vermutlich Admin-Rechte [Z].
  - Der Knopf „Favoriten jetzt abgleichen“ bekommt deshalb einen **eigenen, optionalen Admin-Token** (`ma_admin_token`,
    password), der **ausschließlich** für `music/sync` verwendet wird. Fehlt er, wird der Knopf ausgeblendet und der
    Grund angezeigt.
- Player-Filter wird durchgesetzt [V/Z]:
  - in `players/all`, `players/get`, Queue-Befehlen inklusive `play_media`, `next`, `previous`, `seek` usw.;
  - bei Events.
  - **Nicht sicher** bei `players/cmd/*`, also auch Lautstärke [?]. Der App-Server muss den Player deshalb selbst prüfen.
- Provider-Filter: Er wird in Provider-Listen, „zuletzt gespielt“ und „in Bearbeitung“ durchgesetzt [Z].
  - **Bei der Suche ist er nicht sicher** [?].
  - Laut Webserver-README kommt der Zugriff auf Musikquellen über `config/providers/set_access` [Z]. Das ist ein
    Widerspruch zum Feld `provider_filter`. MAD SQUIRREL klärt das in der Diagnose.
  - Unabhängig davon gilt: **Der App-Server übergibt bei der Suche immer `providers: [<instanz des Kindes>]` und
    filtert Ergebnisse zusätzlich.**

### A.4 Befehle
| Zweck | Befehl und Argumente | Stand |
|---|---|---|
| Suche | `music/search(search_query, media_types, limit=25, library_only=false, providers=[…])` | V |
| Element per URI | `music/item_by_uri(uri)` | Z |
| Element | `music/item(media_type, item_id, provider_instance_id_or_domain)` | Z |
| Bibliothekslisten | `music/artists/library_items`, `music/albums/library_items`, Hörbücher, Alben eines Interpreten, Titel eines Albums | ? – **Namen aus `/api-docs/commands.json` holen** |
| Zuletzt gespielt | `music/recently_played_items`, `music/in_progress_items` | Z |
| Favorit setzen | `music/favorites/add_item` bzw. `music/library/add_item` | Z – Schreibweg ins richtige Kinderprofil prüfen |
| Abgleich | `music/sync` | Z, Admin |
| Player | `players/all`, `players/get(player_id)` | V |
| Lautstärke | `players/cmd/volume_set(player_id, volume_level 0–100)` | hohe Sicherheit, Befehlsname nicht wörtlich gelesen |
| Queue-Status | `player_queues/get(queue_id)`, `player_queues/items(queue_id, limit, offset)`, `player_queues/get_active_queue(player_id)` | V |
| Abspielen | `player_queues/play_media(queue_id, media, option, start_item?, shuffle?)`. Für uns `option: "replace"`, `shuffle: false`. `radio_mode` ist veraltet und wird nicht verwendet. | V |
| Steuerung | `player_queues/play_pause`, `next`, `previous`, `stop` (`queue_id`), `seek(queue_id, position)` | V |
| Automatische Wiedergabe | `player_queues/autoplay` | Z – beim Start einer Folge ausschalten |
| Crossfade | `player_queues/crossfade` | Z – aus lassen |

- Die Queue-ID entspricht in der Regel der Player-ID. Das verifiziert MAD SQUIRREL über `get_active_queue`.
- `provider_mappings` an vollständigen Elementen tragen die Instanz-ID und vermutlich `in_library` [Z/?].
  - Der Bibliotheksfilter pro Kind basiert darauf.
  - Die Diagnose prüft, dass es für Kind 1 und Kind 2 unterschiedliche Ergebnisse liefert. Erwartet werden die
    Haferhorde nur bei Kind 2 und Bibi und Tina bei beiden.
