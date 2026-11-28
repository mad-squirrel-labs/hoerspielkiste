# Screenshots erzeugen

Im Lauf dieser Aufgabe wurden **keine Screenshots erzeugt** (kein Headless-Browser in der Sandbox); es gibt keine Platzhalterbilder.

1. App mit echter Konfiguration starten (`npm run build && npm start` in `hoerspielkiste/`, Port 8099).
2. Playwright einmalig außerhalb des Projekts installieren (keine Projektabhängigkeit): `npm i --no-save playwright && npx playwright install chromium`.
3. `node scripts/screenshots.mjs http://127.0.0.1:8099 docs/screenshots` (in `hoerspielkiste/`).

Für den Elternbereich (PIN, Diagnose aufgeklappt) die Seite im Skript um Interaktionen erweitern.
