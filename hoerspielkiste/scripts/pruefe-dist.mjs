// Prüft den Web-Build auf Verweise zu fremden Hosts (keine CDNs, keine Telemetrie).
// Erlaubt sind nur bekannte, nie abgerufene Kennungen: XML-Namespaces (w3.org) und
// Fehlerseiten-Links in React-Fehlermeldungen (react.dev/errors). Alles andere bricht den Build ab.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const webDist = fileURLToPath(new URL("../dist/web", import.meta.url));
const ERLAUBT = [/^https?:\/\/www\.w3\.org\//, /^https:\/\/react\.dev\/errors\//];
const URL_MUSTER = /(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"'`)<>]*/gi;

function dateien(verzeichnis) {
  return readdirSync(verzeichnis).flatMap((name) => {
    const pfad = join(verzeichnis, name);
    return statSync(pfad).isDirectory() ? dateien(pfad) : [pfad];
  });
}

const verstoesse = [];
let anzahl = 0;
for (const datei of dateien(webDist)) {
  if (!/\.(html|js|css|svg|json|webmanifest)$/.test(datei)) continue;
  anzahl++;
  const inhalt = readFileSync(datei, "utf8");
  for (const treffer of inhalt.matchAll(URL_MUSTER)) {
    const url = treffer[0];
    if (!/^https?:/i.test(url)) continue;
    if (!ERLAUBT.some((m) => m.test(url))) verstoesse.push(`${datei}: ${url}`);
  }
}

// Testnamen und Mock-Kennungen dürfen nie im Produktions-Bundle landen.
const VERBOTEN = [/\bKind [12]\b/, /Testkind/, /FakeEventQuelle|FakeEventSource|testhilfe|__tests__|vi\.fn|vitest/];
for (const datei of dateien(webDist)) {
  if (!/\.(html|js|css|json|webmanifest)$/.test(datei)) continue;
  const inhalt = readFileSync(datei, "utf8");
  for (const m of VERBOTEN) if (m.test(inhalt)) verstoesse.push(`${datei}: Test-/Mock-Kennung ${m.source}`);
}

// PWA: Manifest mit Vollbild und vorhandenen lokalen Icons, in index.html eingebunden.
const manifestPfad = join(webDist, "manifest.webmanifest");
if (!existsSync(manifestPfad)) verstoesse.push("manifest.webmanifest fehlt");
else {
  const manifest = JSON.parse(readFileSync(manifestPfad, "utf8"));
  if (manifest.display !== "fullscreen") verstoesse.push("manifest: display ist nicht fullscreen");
  if (manifest.start_url !== "/") verstoesse.push("manifest: start_url ist nicht /");
  for (const groesse of ["192x192", "512x512"]) {
    const icon = (manifest.icons ?? []).find((i) => i.sizes === groesse);
    if (!icon || !existsSync(join(webDist, icon.src.replace(/^\//, "")))) verstoesse.push(`manifest: Icon ${groesse} fehlt`);
  }
}
const indexHtml = readFileSync(join(webDist, "index.html"), "utf8");
if (!/<link rel="manifest" href="\/manifest\.webmanifest"/.test(indexHtml)) verstoesse.push("index.html bindet das Manifest nicht ein");

if (verstoesse.length > 0) {
  console.error("Prüfung des Web-Builds fehlgeschlagen:\n" + verstoesse.join("\n"));
  process.exit(1);
}
console.log(`pruefe-dist: ${anzahl} Dateien geprüft, keine fremden Hosts, keine Testnamen, Manifest ok.`);
