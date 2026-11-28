# Screenshots erzeugen

Die vier Bilder (`startbildschirm.png`, `kinderbereich.png`, `jetzt-laeuft.png`, `elternbereich.png`) müssen **echt** aus der
laufenden App entstehen, verbunden mit einer Music-Assistant-Testinstanz mit erfundenen Beispieldaten (keine echten Namen,
IPs, Tokens). Platzhalter- oder Mock-Bilder sind nicht zulässig.

1. App mit Testoptionen starten (siehe README, „Lokale Entwicklung“) und im Browser öffnen.
2. Mit `scripts/screenshots.sh <URL> <Datei.png>` je eine Ansicht aufnehmen (benötigt `chromium`):
   `scripts/screenshots.sh http://<PI-IP>:8099/ docs/screenshots/startbildschirm.png`.
3. Elternbereich und „Jetzt läuft“ erreicht man nur per Klick; dort per Browser-Screenshot (F12 → Strg+Umschalt+P → „Screenshot“) aufnehmen.
4. Dateien hier ablegen und den Vermerk „noch nicht erzeugt“ im README entfernen.
