# Änderungsprotokoll

Alle Änderungen der HA-App „Hörspielkiste“. Versionierung nach [SemVer](https://semver.org/lang/de/).

## 0.5.3

- Behoben: Nach einem Update zeigten Tablet und Android-App teils noch lange die alte Oberfläche, weil sie die
  Startseite aus dem Cache nahmen. Die Startseite wird jetzt bei jedem Laden neu geprüft; nur Dateien mit
  Inhalts-Hash unter `/assets/` bleiben dauerhaft im Cache.
- Logo in Home Assistant: Schrift weiß auf blauem Grund, damit sie auch im dunklen Modus lesbar ist.

## 0.5.2

- Startbildschirm: Der eckige Play-Knopf unten rechts ist weg. Läuft etwas, ist das Cover selbst der Knopf –
  mit einem großen runden Play/Pause-Symbol in der Kinderfarbe mittig darauf.
- Startbildschirm: Der Folgentitel unter dem Cover wird nicht mehr unten abgeschnitten (Unterlängen wie g, p, y).

## 0.5.1

- Neu: Die Wiedergabeleiste im Kinderbereich lässt sich mit dem Pfeil rechts zuklappen. Zugeklappt zeigt sie nur
  Cover, Titel und Play/Pause in einer Zeile, und die Seite hat mehr Platz für die Hörspiele. Der Zustand wird
  pro Gerät gemerkt.
- Android-App: Status- und Navigationsleiste bleiben sichtbar. Bisher lag die App im Vollbild, sodass die
  Android-Knöpfe beim Einblenden den Player überdeckten.

## 0.5.0

- Geändert: Die Gestaltung folgt jetzt dem Familienplaner.
  - Große, fette Seitenüberschrift links mit grauer Unterzeile: „Wer möchte hören?“, „Meine Hörspiele“
    bzw. der Name des Kindes in der Folgenliste.
  - Zurück, Suchen und Elternbereich stehen in einer eigenen Zeile darüber. So bricht der Name auf dem Handy
    nicht mehr um.
  - Abschnittstitel sind größer, und „Zuletzt gehört“ zeigt größere Cover.
  - Die Kinderkarten sind ruhiger: weiße Karte ohne Farbstreifen. Die Kinderfarbe erscheint als Ring ums Foto.
  - Der Sortierschalter hat weiße Knöpfe mit Schatten.
- Geändert: Das bisherige Logo (Kiste mit Schallwellen) ist entfernt. Das neue Symbol ist ein weißer Kopfhörer
  auf blauem Grund, für Browser, Startbildschirm und Home Assistant.
- Neu: eigene Android-App (`android/`, im Repo-Wurzelverzeichnis) für das Tablet.
  - Sie zeigt die Hörspielkiste im Vollbild ohne Adressleiste.
  - Beim ersten Start fragt sie nach der Adresse im Heimnetz.
  - Gebaut wird sie per GitHub Actions; die Anleitung steht in der README.

## 0.4.2

- Verbessert: Play/Pause nach einer längeren Pause. Music Assistant stoppt einen Lautsprecher, der länger als
  30 Sekunden pausiert ist; Play startet die Folge dann neu an der gemerkten Stelle, was einige Sekunden dauert.
  Bisher zeigte der Knopf in dieser Zeit nichts an, ein zweiter Druck schaltete wieder auf Pause. Jetzt zeigt der
  Knopf sofort eine Ladeanzeige und ist gesperrt, bis der Lautsprecher spielt bzw. pausiert (höchstens 15 Sekunden) –
  auf der Startkachel und in der Jetzt-läuft-Leiste.

## 0.4.1

- Geändert: Auch die Folgenliste einer Reihe zeigt die Folgen jetzt als große Cover im Raster (zwei Spalten,
  ab 700 px drei) statt als Liste untereinander; Play-Knopf auf dem Cover.
- Behoben: Die Folgennummer erscheint nicht mehr doppelt, wenn sie schon im Titel steht („127 Folge 127: …“).

## 0.4.0

- Neu: Fotos der Kinder. Im Elternbereich unter „Fotos der Kinder“ je Kind ein Foto wählen, ersetzen oder
  entfernen. Die Oberfläche verkleinert es vorher auf höchstens 800 px; gespeichert wird es nur auf dem Pi
  (`/data/fotos`, in der Home-Assistant-Datensicherung enthalten). Das Foto erscheint auf dem Startbildschirm
  und oben im Bereich des Kindes. Der Server nimmt nur JPEG, PNG und WebP bis 2 MB an (Typ an den Bytes geprüft).
- Neu: Gestaltung wie im Familienplaner – helle Fläche, weiße Karten mit weichem Schatten, Blau als Akzent,
  Kinderfarbe als Streifen auf der Startkachel. Nur noch helles Erscheinungsbild.
- Geändert: Cover in den Rastern höchstens drei nebeneinander (ab 700 px Breite), dadurch deutlich größer.

## 0.3.2

- Behoben: Cover wurden nicht angezeigt. MA 2.10 liefert Bilder nur noch unter `/imageproxy/<proxy_id>`;
  der alte Weg `/imageproxy?path=…` antwortet mit HTTP 400. Die App nutzt jetzt die `proxy_id` der Bilder.
- Sicherer: Der Browser übergibt dem Bildproxy nur noch die `proxy_id` (64 Hex-Zeichen), keine URL mehr.

## 0.3.1

- Behoben: Anmeldung bei Music Assistant scheiterte. MA 2.10 verlangt `message_id` auch beim `auth`-Befehl und
  schloss die Verbindung sonst sofort (Code 1000). Die App sendet jetzt `message_id` mit.

## 0.3.0

- Geändert: `admin_pin` ist jetzt Pflicht (4 bis 64 Zeichen). Ohne PIN startet die App nicht und meldet im
  Protokoll „admin_pin: fehlt – bitte in den App-Optionen eine PIN … setzen“. Damit sind Not-Stopp, Diagnose und
  Favoriten-Abgleich nie ohne Anmeldung vom Kinder-Tablet aus erreichbar.
  **Beim Update:** vor dem Neustart in den App-Optionen eine PIN eintragen.

## 0.2.0

- Behoben: Geheimnisse (`ma_token` je Kind, `ma_admin_token`, `admin_pin`) werden jetzt auch in erfolgreichen
  JSON-Antworten unter `/api/` maskiert (bisher nur in Fehlern und im Protokoll). Das gilt für alle Textwerte,
  auch verschachtelt; Schlüssel, Zahlen und Struktur bleiben unverändert. Leere Geheimnisse lösen keine Maskierung aus.
- Behoben: Im Elternbereich sind die technischen Diagnose-Details je Befehl standardmäßig eingeklappt und lassen
  sich per Klick, Enter oder Leertaste aufklappen („Technische Details zu <Befehl> anzeigen“). Die Tabelle
  „Befehl → OK/Fehler“ bleibt als Übersicht sichtbar.
- Dokumentation (`DOCS.md`) mit Optionen, Elternbereich, Maskierung und Verhalten bei leerer `admin_pin` abgeglichen.

## 0.1.0

- Erstes Projektgerüst: Server (Hono auf Node.js 22) mit Health-Endpunkt `GET /api/health`.
- App-Optionen `ma_url`, `kinder`, `max_lautstaerke`, `admin_pin`, `ma_admin_token` mit Prüfung beim Start.
  Ungültige oder fehlende Optionen beenden die App mit einer deutschen Meldung im Protokoll (ohne Geheimnisse).
- Minimale Oberfläche mit Startzustand; Inhalte folgen in späteren Versionen.
