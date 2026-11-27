# Auftrag: Kinder-Musikplayer (Arbeitstitel „Hörspielkiste“)

Auftraggeber: Inhaber von MAD SQUIRREL · Stand: 27.11.2026
Umsetzung: MAD SQUIRREL, durchgehend in einem Auftrag (kein Stufenmodell)
Vorbild für Aufbau, Stil, Tests und Doku: Repository `mad-squirrel-labs/familienplaner-2`

---

## 1. Ziel

Eine kindgerechte Bedien-App für zu Hause, mit der **Kind 1** und **Kind 2** unabhängig voneinander Hörspiele
und Musik aus ihrem eigenen **Deezer-Family-Kinderprofil** auf ihrem eigenen **WiiM-Lautsprecher** hören.

- Eine App mit zwei Bereichen: **Kind 1** und **Kind 2**.
- Jeder Bereich ist **fest** mit genau einem Deezer-Profil und genau einem Lautsprecher verbunden. Es gibt keine Auswahl.
- Läuft auf einem Android-Tablet (noch nicht gekauft) und auf dem Samsung Galaxy S25 des Inhabers.
- Das Gerät ist **nur Fernbedienung**. Die Wiedergabe läuft auf dem Lautsprecher weiter, wenn das Gerät gesperrt
  oder aus ist.
- **Nur im Heimnetz.** Kein Zugriff aus dem Internet, keine Cloud-Komponente.

## 2. Bestehende, verifizierte Umgebung (nicht Teil des Auftrags)

| Komponente | Stand |
|---|---|
| Raspberry Pi 5 (8 GB) | Home Assistant OS 18.5, feste IP `<PI-IP>`, LAN |
| Music Assistant (MA) | 2.10.13 als Home-Assistant-App. API und Web: `http://<PI-IP>:8095`, Streams: `:8097` |
| Deezer | Zwei MA-Musikquellen mit dem ARL des Family-Hauptkontos: Quelle **„Kind 1“** (Instanz-ID `deezer--<instanz-kind-1>`) und Quelle **„Kind 2“** (Instanz-ID `deezer--<instanz-kind-2>`) |
| WiiM Kind 1 | `<IP-Lautsprecher-Kind-1>`, LAN, MA-Player „Kind 1“ (Chromecast, Sendspin) |
| WiiM Kind 2 | `<IP-Lautsprecher-Kind-2>`, LAN, MA-Player „Kind 2“ (Chromecast, Sendspin, DLNA) |
| WiiM Küche / Wohnzimmer | eigene IPs, WLAN, für diese App nicht relevant |

**Verifiziert am 27.11.2026:**
- MA liest die Favoriten der beiden Kinderprofile getrennt. In den Anbieterdetails eines Interpreten trägt nur die
  Quelle des Kindes, das ihn favorisiert hat, die Markierung „Bibliothek“.
- Die Wiedergabe Deezer → MA → WiiM funktioniert über Chromecast im Queue-Flow-Modus ohne Crossfade, mit nahtlosen
  Übergängen (getestet auf dem Wohnzimmer-WiiM).
- Neue Deezer-Favoriten erscheinen erst nach einem Abgleich. Der läuft alle 3 Stunden automatisch oder manuell über
  Musikquelle → „Änderungen synchronisieren“.
- Deezer führt viele Hörspiele intern als **Hörbücher** (`CheckAudiobookIds` im MA-Log).

**Noch nicht verifiziert (Tests laufen parallel beim Inhaber):**
- Test A: Kind 1 und Kind 2 spielen gleichzeitig ohne gegenseitigen Abbruch.
- Test B: Das eigene Deezer-Profil auf dem Samsung läuft parallel.
- Test E: Altersfilter der Kinderprofile bei Suche und Wiedergabe über MA.

Die App muss so gebaut sein, dass ein negatives Ergebnis dieser Tests **keinen Umbau** erfordert. Sie zeigt Fehler
von MA ehrlich an, statt sie zu verstecken.

## 3. Architektur (entschieden)

```
Tablet / Samsung (Browser, Heimnetz)
        │  HTTP, gleiche Herkunft
        ▼
Home-Assistant-App „Hörspielkiste“ auf dem Pi  (Docker-Container, vom HA-Supervisor verwaltet)
   ├─ liefert die React-Oberfläche aus (statische Dateien)
   └─ kleiner Server (Node.js + Hono): /api/<kind>/…  ──WebSocket──►  Music Assistant :8095
         (hält die MA-Tokens; der Browser sieht sie nie)
```

Begründung:
- **Lokal statt Cloudflare.** Das ist eine Vorgabe des Inhabers. Die MA-Zugangsdaten bleiben im Heimnetz. Eine
  HTTPS-Seite aus dem Internet dürfte ohnehin nicht auf das unverschlüsselte MA im Heimnetz zugreifen
  (Mixed Content, Private Network Access).
- **Eigener kleiner Server statt direkter Browser→MA-Verbindung:**
  - Die Tokens liegen nicht im Browser.
  - Es gibt kein CORS- oder Origin-Problem.
  - Die Kind→Player→Quelle-Zuordnung wird serverseitig erzwungen und nicht nur in der Oberfläche.
- **Als Home-Assistant-App:**
  - Installation, Updates, Autostart, Watchdog und Backup laufen über das HA-UI, das der Inhaber kennt.
  - Es kommt kein weiterer Dienst auf dem Pi dazu.
  - Konfiguration über die App-Optionen im HA-UI.

Technik, angelehnt an den Familienplaner:
- **Oberfläche:** React + Vite + TypeScript, gleiche Versionen wie `familienplaner-2`.
- **Server:** Hono auf Node.js 22 (`@hono/node-server`), TypeScript.
- **Tests:** Vitest. UI in jsdom, Server mit gemocktem MA-WebSocket.
- **Gemeinsame reine Logik** (Filter, Zuordnung, Formatierung) in `src/shared`, ohne Laufzeitabhängigkeiten.
- **Konventionen wie im Familienplaner:**
  - Feature-Ordner (`web/src/<bereich>/`) mit `logik.ts` + Tests;
  - Fachbegriffe und UI-Texte auf Deutsch;
  - README mit Abschnitt „Inbetriebnahme“ für den Inhaber;
  - CI über GitHub Actions (`typecheck`, `test`, `build`).

### 3.1 Home-Assistant-App (Add-on)

- Im Repository liegt eine gültige HA-App-Struktur:
  - `repository.yaml` im Wurzelverzeichnis;
  - Ordner `hoerspielkiste/` mit `config.yaml`, `Dockerfile`, `run.sh` bzw. Startbefehl, `icon.png`, `logo.png` und `DOCS.md` auf Deutsch.
- Unterstützte Architektur: mindestens `aarch64` (Pi 5).
- Der Docker-Build läuft auf dem Pi, aus dem Repository.
  - Alternativ: Ein GitHub-Actions-Workflow baut ein Image nach GHCR.
  - Entscheidung durch MAD SQUIRREL mit Begründung im README. Bevorzugt wird das einfachste robuste Verfahren.
- Port: fest **8099**, `webui: http://[HOST]:[PORT:8099]/`.
- Optional zusätzlich Ingress, damit die App in der HA-Seitenleiste erscheint. Das ist nicht erforderlich.
- App-Optionen (`options`/`schema` in `config.yaml`):

  | Option | Typ | Bedeutung |
  |---|---|---|
  | `ma_url` | url | Standard `http://<PI-IP>:8095`. Prüfen, ob von der App aus der interne Hostname besser ist, und das dokumentieren. |
  | `kinder` | Liste | Je Eintrag: `name` (z. B. „Kind 1“), `farbe`, `ma_token` (password), `player_id`, `provider_instance` |
  | `max_lautstaerke` | int 0–100 | Obergrenze für Kinder, Standard 60 |
  | `admin_pin` | password, optional | Schützt den Elternbereich in der App |
  | `ma_admin_token` | password, optional | Nur für den Favoriten-Abgleich (`music/sync`), siehe Anhang A.3 |

  `ma_token` und `admin_pin` sind als `password` deklariert, damit HA sie maskiert. Sie werden nie geloggt und nie
  an den Browser geschickt.
- **Repository-Sichtbarkeit:** Der HA-Supervisor kann App-Repositories nur ohne Anmeldung klonen. MAD SQUIRREL prüft
  das und dokumentiert den gewählten Weg im README:
  - öffentliches Repository, das keinerlei Geheimnisse enthält;
  - oder ein öffentliches Image mit einem kleinen öffentlichen Repository nur für die App-Definition.

### 3.2 Benutzer und Rechte in Music Assistant

MA 2.10 hat eine Benutzerverwaltung mit Filtern für Musikquellen und Player pro Benutzer.

Die Trennung wird **doppelt** abgesichert:
1. In MA legt der Inhaber die Benutzer **„kind1“** und **„kind2“** an. Sie sind keine Gäste und keine Admins.
   - Kind 1 darf nur die Quelle „Kind 1“ und den Player „Kind 1“ nutzen, Kind 2 entsprechend.
   - Für beide gilt `allow_explicit = false`.
   - Je Benutzer gibt es einen langlebigen Token. Der README beschreibt Schritt für Schritt, wo man den Token im MA-UI
     erzeugt.
2. Der App-Server prüft zusätzlich bei **jedem** Aufruf:
   - Er spielt nur auf `player_id` des Kindes.
   - Er spielt nur Inhalte mit URI bzw. Provider-Zuordnung der `provider_instance` des Kindes.
   - Er zeigt nur Bibliothekseinträge, die für diese Instanz in der Bibliothek sind.

Falls die Filter in MA eine Funktion blockieren, die die App braucht, wird das dokumentiert. Die serverseitige Prüfung
(2) bleibt dann die verbindliche Absicherung. Der Fall wird nicht stillschweigend mit einem Admin-Token umgangen.

## 4. Funktionen

### 4.1 Startbildschirm
- Zwei große Kacheln „Kind 1“ und „Kind 2“, jeweils in der eigenen Farbe und mit Bild oder Initiale.
- Jede Kachel zeigt das gerade laufende Hörspiel: Cover, Titel und einen Play/Pause-Knopf.
- Ein Tipp öffnet den Bereich des Kindes.
- Die Auswahl wird pro Gerät gemerkt, z. B. öffnet das Tablet im Kinderzimmer direkt den Bereich „Kind 2“. Das ist
  optional pro Gerät im Elternbereich einstellbar.

### 4.2 Bereich eines Kindes
1. **Meine Hörspiele** (Bibliothek): Alle Favoriten des Kindesprofils als große Cover.
   - Ganz oben erscheint „Zuletzt gehört“.
   - Interpreten führen zu ihren Folgen bzw. Alben.
   - Deezer-Hörbücher und normale Alben werden **gleich** dargestellt.
2. **Suchen:**
   - Großes Suchfeld mit Bildschirmtastatur.
   - Optional Spracheingabe über die Browser-Spracherkennung, wie das Diktat in MAD SQUIRREL.
   - Die Suche läuft ausschließlich über die Quelle des Kindes.
   - Ergebnisse als Cover-Raster, gruppiert in „Hörspiele/Alben“ und „Reihen/Interpreten“. Einzeltitel kommen erst weiter unten.
3. **Folgenliste einer Reihe:**
   - Neueste bzw. höchste Folgennummer zuerst, umschaltbar.
   - Gehörte Folgen sind dezent markiert, wenn MA das liefert.
4. **Abspielen:**
   - Ein Tipp auf eine Folge spielt die **ganze Folge** (Album) auf dem Lautsprecher des Kindes ab.
   - Die laufende Warteschlange wird dabei **ersetzt**, nicht angehängt.
   - Es gibt keine automatische Wiedergabe danach („Radio-Modus“ bzw. „Don't stop the music“ aus) und kein Zufall.
5. **Jetzt läuft** (immer sichtbar, unten):
   - großes Cover, Folgentitel, Kapitel bzw. Track;
   - Fortschrittsbalken über die **ganze Folge**, falls MA das liefert, sonst über den Track;
   - Knöpfe: Play/Pause, Zurück, Weiter;
   - Lautstärke mit großen Knöpfen –/+ und Schieberegler, begrenzt auf `max_lautstaerke`;
   - Live-Aktualisierung über MA-Events, kein Polling im Sekundentakt.
6. **Favorit setzen/entfernen** (Herz):
   - Nur wenn verifiziert ist, dass MA das in das richtige Deezer-Kinderprofil schreibt (2-Wege-Synchronisierung).
   - Sonst wird das Herz nicht angezeigt. Ergebnis und Begründung kommen ins README.

### 4.3 Elternbereich (hinter `admin_pin`, falls gesetzt)
- Status: Verbindung zu MA, Erreichbarkeit beider Player, Version von MA und der App.
- Knopf „Favoriten jetzt abgleichen“: Er löst für beide Deezer-Quellen den Abgleich aus, damit neue Deezer-Favoriten
  sofort erscheinen.
- Einstellung pro Gerät: „Dieses Gerät startet im Bereich …“.
- Einen Not-Stopp für beide Lautsprecher.

### 4.4 Nicht im Umfang
- Kein Login-System für Familienmitglieder. Der Zugriff ist auf das Heimnetz begrenzt, Eltern werden per PIN
  geschützt.
- Keine Küche, kein Wohnzimmer, keine Gruppen.
- Kein eigenes Profil des Inhabers. Er nutzt die Deezer-App.
- Keine Cloud, kein Tunnel, kein Fernzugriff.

## 5. Gestaltung

- Kindgerecht: sehr große Touch-Ziele (mindestens 64 px), große Cover, wenig Text, klare Symbole.
- Funktioniert ohne Lesen.
- Querformat auf dem Tablet als Hauptziel. Hochformat auf dem Samsung muss ebenfalls gut bedienbar sein.
- Eigene Farbe pro Kind, in den Optionen einstellbar. Ruhige Grundfarben, dunkler Modus für abends.
- Keine Verläufe, keine Animationen, die ablenken.
- Läuft im Vollbild:
  - Web-App-Manifest und „Zum Startbildschirm hinzufügen“, auch ohne HTTPS als Verknüpfung;
  - der README erklärt die Einrichtung im Vollbild-/Kiosk-Modus auf Android.
- Barrierearm: ausreichender Kontrast und deutsche `aria-label`s.

## 6. Verbindliche Regeln

1. **Keine Simulation.** Die App zeigt nur Daten von MA. Status, Fortschritt und Cover kommen aus MA.
   - Fehler werden mit konkretem Grund auf Deutsch und kindgerecht angezeigt, z. B. „Der Lautsprecher von Kind 2
     antwortet nicht“, plus technisches Detail im Elternbereich.
   - Mock-Daten gibt es nur in Tests.
2. **Geheimnisse:**
   - Tokens und PIN stehen nur in den HA-App-Optionen.
   - Sie stehen nie im Repository, nie im Browser und nie in Logs, Fehlermeldungen oder API-Antworten.
3. **Durchsetzung serverseitig:**
   - Der Browser schickt nur `kind` + Aktion + Medien-URI.
   - Der Server ordnet `kind` → Token, Player und Provider-Instanz zu und weist alles andere mit 403 ab, z. B. eine
     fremde URI oder einen fremden Player.
4. **Nur Heimnetz:**
   - Der Server prüft die Absender-IP auf private Bereiche (RFC 1918, Loopback) und lehnt anderes ab.
   - Keine externen Requests außer zu MA. Cover lädt der Browser über die MA-Bildproxy-URL bzw. über den App-Server.
5. **Robustheit:**
   - Die WebSocket-Verbindung zu MA wird automatisch wiederhergestellt, mit Backoff.
   - Die App überlebt einen Neustart von MA, Pi oder Tablet ohne Eingriff.
6. **Keine Telemetrie, keine Fremd-CDNs.** Alles wird lokal ausgeliefert.
7. Abhängigkeiten werden mit exakten Versionen gepinnt, wie im Familienplaner.
8. **Öffentliches Repository:**
   - Keine personenbezogenen Daten im Repository: keine Namen der Kinder, keine echten IP- oder MAC-Adressen, keine
     Konto- oder Profilnamen.
   - Namen, Farben, Player-IDs und Instanz-IDs kommen ausschließlich aus den App-Optionen.
   - Tests und Screenshots verwenden erfundene Beispielnamen.

## 7. Schnittstelle zu Music Assistant

Siehe Anhang A (aus dem MA-Quellcode recherchiert). **Verbindlich ist die vom Server selbst generierte Doku unter
`http://<PI-IP>:8095/api-docs`.** MAD SQUIRREL hat keinen Zugriff auf das Heimnetz und muss daher:
- den MA-Zugriff in einem Modul `src/server/ma/` kapseln, mit typisierten Funktionen;
- Befehle und Antwortformen gegen den Quellcode bzw. das Paket der passenden MA-Version (2.10.x) prüfen;
- im README einen **Diagnose-Endpunkt** im Elternbereich beschreiben, mit dem der Inhaber auf dem echten System prüft,
  dass jeder benötigte Befehl funktioniert. Das Ergebnis wird als Tabelle „Befehl → OK/Fehler“ angezeigt, ohne
  Geheimnisse.

## 8. Abnahme

### 8.1 Automatisch (in CI, Pflicht)
- `npm run typecheck`, `npm test` und `npm run build` sind grün.
- Unit-Tests für:
  - Zuordnung Kind → Token, Player und Instanz, inklusive Abweisung fremder URIs und Player;
  - Bibliotheksfilter pro Instanz;
  - Lautstärkebegrenzung;
  - Privat-IP-Prüfung;
  - Reconnect-Logik;
  - Maskierung von Geheimnissen in Logs.
- UI-Tests: Startbildschirm, Bereich eines Kindes (Laden, Leer, Fehler, Daten), Jetzt-läuft-Leiste, Elternbereich mit
  PIN.
- Docker-Build der HA-App für `aarch64` in CI, z. B. per QEMU/buildx, ohne Push.

### 8.2 Beim Inhaber (Checkliste im README, Schritt für Schritt)
1. App-Repository in HA hinzufügen, App installieren, Optionen ausfüllen, starten.
2. In MA die Benutzer `kind1`/`kind2` anlegen, Filter setzen, Tokens erzeugen und in die App-Optionen eintragen.
3. Diagnose im Elternbereich: alle Befehle OK.
4. Kind 1: Bibi & Tina aus der Bibliothek starten → läuft auf WiiM Kind 1.
5. Kind 2: Die Fuchsbande starten → läuft auf WiiM Kind 2, Kind 1 läuft ungestört weiter.
6. Suche „Haferhorde“ im Bereich Kind 1 zeigt nur Treffer aus der Quelle von Kind 1. Eine Wiedergabe startet auf dem
   Lautsprecher von Kind 1.
7. Tablet sperren → beide laufen weiter. Entsperren → die Anzeige ist aktuell.
8. Lautstärke über das Maximum ziehen → bleibt beim Maximum.
9. MA-App in HA neu starten → die App verbindet sich selbst wieder und zeigt in der Zwischenzeit einen verständlichen
   Hinweis.
10. Aus einem Nicht-Heimnetz, z. B. über Mobilfunk, ist nichts erreichbar. Das ist durch die Architektur gegeben.

## 9. Lieferumfang

- Repository mit Code, Tests, CI und HA-App-Definition.
- `README.md` auf Deutsch:
  - Überblick und Architektur;
  - lokale Entwicklung;
  - Tests;
  - **Inbetriebnahme** für den Inhaber, klickgenau, mit HA-Begriffen („Einstellungen → Apps → App-Store → ⋮ →
    Repositories“);
  - Fehlerbehebung;
  - offene Punkte.
- `CLAUDE.md` mit Struktur und verbindlichen Regeln, im Stil von `agentfirm/CLAUDE.md`.
- Screenshots der Oberfläche mit Testdaten unter `docs/screenshots/`. Sie sind als Testdaten gekennzeichnet.
- Versionierung der HA-App nach SemVer. Jede Änderung, die der Inhaber installieren soll, erhöht `version` in
  `config.yaml` und bekommt einen Eintrag in `CHANGELOG.md`.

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
