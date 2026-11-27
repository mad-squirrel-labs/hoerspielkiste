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

