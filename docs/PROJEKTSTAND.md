# Familien-Musiksystem – Projektstand

Stand: 27.11.2026

## Ziel

Zwei unabhängige Kinder-Oberflächen (Kind 1, Kind 2) auf einem Tablet.
Jede ist fest mit einem Deezer-Family-Kinderprofil und einem WiiM-Lautsprecher verbunden.
Die Wiedergabe läuft nahtlos und unabhängig vom Tablet. Das eigene Deezer-Profil auf dem Samsung läuft parallel weiter.

## Infrastruktur

| Gerät | IP (fest in FRITZ!Box) | Anbindung | Protokolle in Music Assistant |
|---|---|---|---|
| Raspberry Pi 5 (8 GB), Home Assistant OS 18.5 | <PI-IP> | LAN | – |
| WiiM Kind 1 (`WiiM-Sound-XXXX`) | <IP-Lautsprecher-Kind-1> | LAN | Chromecast, Sendspin |
| WiiM Kind 2 (`WiiM-Sound-XXXX`) | <IP-Lautsprecher-Kind-2> | LAN | Chromecast, Sendspin, DLNA |
| WiiM Küche (`WiiM-Sound-XXXX`) | <IP-Küche> | WLAN 5 GHz | Chromecast, Sendspin, DLNA |
| WiiM Wohnzimmer (`WiiM-Sound-XXXX`) | <IP-Wohnzimmer> | WLAN 5 GHz über Repeater | Chromecast, Sendspin, DLNA |

Erreichbare Dienste:

- Home Assistant: `http://<PI-IP>:8123`
- Music Assistant (API/Web): `http://<PI-IP>:8095`
- Music Assistant Stream-Server: `http://<PI-IP>:8097`
- Ausschließlich im Heimnetz, kein Fernzugriff eingerichtet (bewusst).

## Software

- Home Assistant OS 18.5, installiert per Raspberry Pi Imager auf die SD-Karte (SanDisk Ultra 64 GB).
- Music Assistant 2.10.13 als HA-App (stabile Version).
  - App-Optionen: Beim Booten starten, Watchdog und In der Seitenleiste anzeigen sind an. Automatische Updates sind bewusst aus.
  - Die Korrekturen für Deezer-Family-Profile sind ab Version 2.10.6 enthalten:
    - music-assistant/support#6617
    - music-assistant/server#6213
- Datensicherung: tägliche automatische Backups, lokal. Das Notfallkit liegt im Passwort-Manager.

## Deezer

- Zwei Music-Assistant-Quellen, beide mit dem ARL des Family-Hauptkontos:
  - Quelle „Kind 1“ ist mit dem Profil Kind 1 verknüpft.
  - Quelle „Kind 2“ ist mit dem Profil Kind 2 verknüpft.
- Der ARL liegt nur lokal in Music Assistant, nie im Chat oder im Repo.
- Abgleich-Optionen: alle Medientypen an, 2-Wege-Synchronisierung an.
- **Bestätigt:** Die Favoriten werden pro Profil getrennt gelesen.
  - Bibi und Tina ist bei Kind 1 und Kind 2 favorisiert.
  - Die Haferhorde und Was Ist Was Junior sind nur bei Kind 2 favorisiert.
  - Prüfen lässt sich das in den Anbieterdetails: Die Markierung „Bibliothek“ steht pro Quelle.

## Player-Einstellungen

- Die Google-Home-Gruppen „EG“ und „Kinderzimmer“ sind in Music Assistant deaktiviert, damit niemand versehentlich beide Kinder gleichzeitig unterbricht.
- Bevorzugtes Ausgabeprotokoll: Automatische Auswahl. Der Wohnzimmer-Test lief über Chromecast im Queue-Flow-Modus mit `crossfade: disabled` und war nahtlos.
- Kind 1: Intelligente Zufallswiedergabe ist deaktiviert.

## Erkenntnisse (auch für die spätere App)

1. Neue Deezer-Favoriten erscheinen erst nach einem Abgleich:
   - manuell über Musikquellen → ⋮ → **„Änderungen synchronisieren“**;
   - oder automatisch alle 3 Stunden.
   - „Anbieter neu laden“ startet die Quelle nur neu und gleicht nicht ab.
2. Die Bibliothek in Music Assistant ist gemeinsam für alle Quellen. Die App muss nach der Bibliotheks-Markierung pro Provider-Instanz filtern:
   - `deezer--<instanz-kind-1>` = Kind 1
   - `deezer--<instanz-kind-2>` = Kind 2
3. Deezer führt viele Hörspiele intern als Hörbücher (`CheckAudiobookIds` im Log). Das ist bei Suche und Filterung zu beachten.
4. Ein Profilwechsel im Deezer-Browser ist möglich, aber unintuitiv. Ein Klick auf das Profil öffnet zunächst nur die Profilseite.
5. Die automatische Wiedergabe wird pro Queue in der Player-Steuerung geschaltet. In den Queue-Einstellungen wählt man nur die Quelle der Titel. Die eigene App sollte sie weglassen bzw. auslassen.

## Offen

- [ ] Test A: Kind 1 und Kind 2 hören gleichzeitig, mindestens 30 Minuten.
- [ ] Test B: zusätzlich das eigene Profil auf dem Samsung.
- [ ] Test C: Übergänge auf den Kinderlautsprechern.
- [ ] Test D: Tablet bzw. Handy sperren, die Wiedergabe läuft weiter.
- [ ] Test E: Kindersicherheit
  - Suche in Music Assistant und Altersfilter prüfen.
  - Prüfen, ob die 2-Wege-Synchronisierung in das richtige Profil schreibt.
- [ ] Automatische Wiedergabe bei Kind 1 und Kind 2 verifizieren bzw. ausschalten.
- [ ] Backup zusätzlich auf einen USB-Stick an der FRITZ!Box (Netzwerkspeicher).
- [ ] Optional: NVMe-SSD statt SD-Karte.
- [ ] Danach: eigene Tablet-Oberfläche (über MAD SQUIRREL), lokal ausgeliefert.
