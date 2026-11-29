# Hörspielkiste

Die Hörspielkiste ist eine kindgerechte Fernbedienung für Hörspiele und Musik aus **Music Assistant**.
Jedes Kind bekommt einen eigenen Bereich, der fest mit einem eigenen Music-Assistant-Benutzer, einem eigenen
Lautsprecher und einer eigenen Musikquelle verbunden ist. Die Wiedergabe läuft auf dem Lautsprecher weiter,
auch wenn das Tablet oder Handy gesperrt ist.

Die App läuft ausschließlich im Heimnetz. Sie lädt nichts aus dem Internet nach, sendet keine Telemetrie und
zeigt nur Daten an, die Music Assistant liefert.

## Aufruf

Nach dem Start ist die Oberfläche unter `http://<PI-IP>:8099/` erreichbar
(in Home Assistant über **„Web-UI öffnen“** auf der Seite der App).

## Optionen

Alle Optionen werden in Home Assistant unter **Einstellungen → Apps → Hörspielkiste → Konfiguration** eingetragen.
Felder vom Typ *password* (`ma_token`, `admin_pin`, `ma_admin_token`) werden in Home Assistant maskiert angezeigt.
Die App schreibt diese Werte nie ins Protokoll, nie in Fehlermeldungen und schickt sie nie an den Browser.
Zusätzlich werden alle erfolgreichen JSON-Antworten unter `/api/` vor dem Versand maskiert: Taucht ein konfigurierter
Wert (`ma_token` eines Kindes, `ma_admin_token`, `admin_pin`) in einem Text auf, etwa in einem von Music Assistant
gelieferten Namen, steht dort `***`. Schlüssel, Zahlen und die Struktur der Antwort bleiben unverändert; leere
optionale Werte (z. B. ein nicht gesetztes `ma_admin_token`) lösen keine Maskierung aus.

### `ma_url` (Pflicht)

Adresse von Music Assistant. Standard: `http://d5369777-music-assistant:8095`.

Das ist der interne Hostname der offiziellen Music-Assistant-App im Home-Assistant-Netz. Er funktioniert nur,
wenn Music Assistant als App in derselben Home-Assistant-Installation läuft. Den Hostnamen findest du unter
**Einstellungen → Apps → Music Assistant** in der App-Info (Feld *Hostname*). Alternativ kannst du die feste
IP-Adresse des Raspberry Pi eintragen: `http://<PI-IP>:8095`.

Erlaubt sind Adressen mit `http://`, `https://`, `ws://` oder `wss://`, ohne Benutzername oder Passwort.

### `kinder` (Pflicht, mindestens ein Eintrag)

Je Kind ein Eintrag mit:

| Feld | Bedeutung |
|---|---|
| `name` | Anzeigename, z. B. „Kind 1“. Nicht leer, höchstens 40 Zeichen, eindeutig. |
| `farbe` | Farbe des Kindes im Format `#RRGGBB`, z. B. `#3366CC`. |
| `ma_token` | Langlebiger Token des Music-Assistant-Benutzers dieses Kindes (*password*, maskiert). |
| `player_id` | ID des Lautsprechers in Music Assistant. Eindeutig über alle Kinder. |
| `provider_instance` | Instanz-ID der Musikquelle des Kindes in Music Assistant (z. B. `deezer--…`). |

Die vorbelegten Einträge „Kind 1“ und „Kind 2“ haben leere Tokens und IDs. Ohne echte Eingaben startet die App
deshalb nicht und meldet im Protokoll, welche Felder fehlen.

### `max_lautstaerke` (Pflicht)

Obergrenze der Lautstärke für die Kinder, ganze Zahl von 0 bis 100. Standard: 60.

### `admin_pin` (Pflicht, *password*)

Schützt den Elternbereich (Status, Diagnose, Favoriten-Abgleich, Not-Stopp). 4 bis 64 Zeichen. Ohne gültige PIN
startet die App nicht und nennt im Protokoll den Grund (ohne den Wert). So sind die Elternfunktionen nie ohne
Anmeldung vom Kinder-Tablet aus erreichbar.

### `ma_admin_token` (optional, *password*)

Token eines Music-Assistant-Administrators. Wird ausschließlich für den Favoriten-Abgleich verwendet.
Leer lassen, wenn der Abgleich nicht aus der App heraus ausgelöst werden soll.

## Fotos der Kinder

Im Elternbereich unter **„Fotos der Kinder“** kann für jedes Kind ein Foto gewählt, ersetzt oder entfernt werden.
Die Oberfläche verkleinert das Foto vorher auf höchstens 800 px. Gespeichert wird es nur auf dem Pi im Datenordner
der App (`/data/fotos`); es ist damit in der Datensicherung von Home Assistant enthalten und verlässt das
Heimnetz nicht. Angenommen werden JPEG, PNG und WebP bis 2 MB.

## Fehler beim Start

Sind Optionen ungültig, beendet sich die App. Im Reiter **Protokoll** steht dann z. B.:

```
Die App-Optionen sind ungültig (2 Fehler):
  - kinder[0].ma_token: darf nicht leer sein
  - kinder[1].farbe: muss eine Farbe im Format #RRGGBB sein (z. B. #3366CC)
```

Die Zählung der Kinder beginnt bei 0: `kinder[0]` ist der erste Eintrag. Die Meldungen nennen nur das Feld und
den Grund, nie den eingetragenen Wert.

## Sicherheit und Elternbereich

- **Nur Heimnetz:** Die App beantwortet API-Anfragen nur von Geräten aus privaten Netzen (10.x, 172.16–31.x inkl.
  HA-Supervisor-Netz 172.30.x, 192.168.x) und vom Gerät selbst (127.x, ::1, auch in der Form `::ffff:…`). Maßgeblich
  ist die tatsächliche Absenderadresse der Verbindung. Header wie `X-Forwarded-For` werden bewusst ignoriert, weil
  jeder Absender sie frei setzen kann. IPv6-ULA (`fd…`), Link-Local und CGNAT (100.64.x) sind nicht freigegeben.
- **Gruppierte Lautsprecher:** Steuern darf die App nur die eigene Warteschlange des Kinderlautsprechers
  (Warteschlangen-ID = Player-ID). Ist der Lautsprecher in Music Assistant mit einem anderen gruppiert, lehnt die App
  Abspielen, Steuerung und Not-Stopp für dieses Kind ab und meldet „Der Lautsprecher von <Name> spielt gerade zusammen
  mit einem anderen Lautsprecher.“ – so wird nie ein fremder Raum gesteuert.
- **PIN und Sitzung:** Nach richtiger PIN gilt eine Sitzung 15 Minuten (nur im Arbeitsspeicher, nach Neustart weg,
  als HttpOnly-Cookie). Nach 5 falschen PINs von derselben Adresse ist die Anmeldung 60 Sekunden gesperrt (jede weitere
  Sperre doppelt so lang, höchstens 15 Minuten). Diagnose, Abgleich und
  Not-Stopp nehmen nur Anfragen aus der App selbst an (gleiche Herkunft), nicht von fremden Webseiten. Läuft die Sitzung ab, schließt die App den Elternbereich von selbst und meldet
  „Der Elternbereich wurde aus Sicherheitsgründen geschlossen.“
- **Elternbereich:** Abschnitte Status, Diagnose, Gerätestart („Dieses Gerät startet im Bereich …“), Favoriten
  (Abgleich), Not-Stopp („Beide Lautsprecher stoppen“) und Hinweise.
- **Diagnose:** Startet nur über den Knopf „Diagnose starten“. Danach zeigt der Elternbereich eine Tabelle „Befehl → OK/Fehler“ für alle lesenden Music-Assistant-Befehle,
  die die App je Kind nutzt, und prüft, ob der Bibliotheksfilter für beide Kinder unterschiedliche Ergebnisse
  liefert. Steuernde Befehle (Abspielen, Lautstärke) werden dabei nicht ausgelöst. Technische Details je Befehl sind
  eingeklappt und lassen sich über den Knopf „Technische Details zu <Befehl> anzeigen“ per Klick, Enter oder
  Leertaste öffnen und wieder schließen.
- **Herz (Favoriten) ausgeblendet:** Favoriten setzen oder entfernen ist abgeschaltet. Es ist noch nicht geprüft,
  dass Music Assistant einen Favoriten, den die App mit dem Token eines Kindes setzt, im Profil genau dieses Kindes
  speichert und nicht im Profil des anderen Kindes oder für alle. Bis das am echten Server geprüft ist, meldet die
  App „nicht verfügbar“ und zeigt kein Herz. Favoriten pflegt ihr weiter in Music Assistant oder Deezer; „Favoriten
  jetzt abgleichen“ holt sie in die App (braucht `ma_admin_token`).
