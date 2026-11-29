import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { APP_VERSION } from "../src/server/version.ts";

const APP = fileURLToPath(new URL("..", import.meta.url));
const REPO = join(APP, "..");
const lies = (pfad: string) => readFileSync(join(APP, pfad), "utf8");

describe("package.json – exakt gepinnte Abhängigkeiten", () => {
  const pakete = [join(APP, "package.json"), join(REPO, "package.json")].filter(existsSync);
  const EXAKT = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

  for (const datei of pakete) {
    it(`${relative(REPO, datei)} enthält nur exakte Versionen`, () => {
      const pkg = JSON.parse(readFileSync(datei, "utf8")) as Record<string, Record<string, string> | undefined>;
      for (const feld of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
        for (const [name, version] of Object.entries(pkg[feld] ?? {})) {
          expect(version, `${feld}.${name}`).toMatch(EXAKT);
        }
      }
    });
  }

  it("enthält die vorgegebenen Versionen", () => {
    const pkg = JSON.parse(lies("package.json")) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
    const alle = { ...pkg.dependencies, ...pkg.devDependencies };
    expect(alle).toMatchObject({
      react: "19.3.1",
      "react-dom": "19.3.1",
      vite: "8.3.7",
      "@vitejs/plugin-react": "6.3.0",
      typescript: "5.9.3",
      vitest: "4.1.12",
      hono: "4.13.17",
      jsdom: "27.4.0",
      "@testing-library/react": "16.3.3",
      "@testing-library/jest-dom": "6.9.1",
      "@testing-library/user-event": "14.6.9",
      "@types/node": "22.20.5",
    });
    expect(Object.keys(pkg.dependencies).sort()).toEqual(["@hono/node-server", "hono", "react", "react-dom"]);
  });

  it("package-lock.json ist vorhanden und passt zur Version", () => {
    const lock = JSON.parse(lies("package-lock.json")) as { version: string; lockfileVersion: number };
    expect(lock.version).toBe(APP_VERSION);
    expect(lock.lockfileVersion).toBeGreaterThanOrEqual(3);
  });
});

describe("HA-App-Struktur", () => {
  it("alle Pflichtdateien existieren", () => {
    expect(existsSync(join(REPO, "repository.yaml"))).toBe(true);
    for (const d of ["config.yaml", "Dockerfile", "run.sh", "icon.png", "logo.png", "DOCS.md", "CHANGELOG.md"]) {
      expect(existsSync(join(APP, d)), d).toBe(true);
    }
  });

  it("repository.yaml hat name, url und maintainer", () => {
    const text = readFileSync(join(REPO, "repository.yaml"), "utf8");
    expect(text).toMatch(/^name: \S.*$/m);
    expect(text).toMatch(/^url: https:\/\/github\.com\/mad-squirrel-labs\/\S+$/m);
    expect(text).toMatch(/^maintainer: MAD SQUIRREL$/m);
  });

  it("DOCS.md ist deutsch und beschreibt alle Optionen", () => {
    const docs = lies("DOCS.md");
    for (const wort of ["Optionen", "Kind", "Lautstärke", "maskiert", "Heimnetz"]) expect(docs).toContain(wort);
    for (const o of ["ma_url", "kinder", "max_lautstaerke", "admin_pin", "ma_admin_token", "d5369777-music-assistant"]) {
      expect(docs).toContain(o);
    }
  });

  it("CHANGELOG.md enthält 0.1.0, 0.2.0 und 0.3.0", () => {
    expect(lies("CHANGELOG.md")).toMatch(/^## 0\.1\.0$/m);
    expect(lies("CHANGELOG.md")).toMatch(/^## 0\.2\.0$/m);
    expect(lies("CHANGELOG.md")).toMatch(/^## 0\.3\.0$/m);
  });

  it("App-Version stimmt in config.yaml, package.json, Dockerfile-Label und Server überein", () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(lies("config.yaml")).toMatch(new RegExp(`^version: "${APP_VERSION.replace(/\./g, "\\.")}"$`, "m"));
    expect((JSON.parse(lies("package.json")) as { version: string }).version).toBe(APP_VERSION);
    expect(lies("Dockerfile")).toContain(`io.hass.version="${APP_VERSION}"`);
  });

  function pngGroesse(datei: string): { breite: number; hoehe: number } {
    const b = readFileSync(join(APP, datei));
    expect(b.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    return { breite: b.readUInt32BE(16), hoehe: b.readUInt32BE(20) };
  }

  it("icon.png ist quadratisch ca. 128×128, logo.png ca. 250×100", () => {
    expect(pngGroesse("icon.png")).toEqual({ breite: 128, hoehe: 128 });
    expect(pngGroesse("logo.png")).toEqual({ breite: 250, hoehe: 100 });
  });

  it("Dockerfile: feste Node-22-Version, npm ci, kein latest", () => {
    const df = lies("Dockerfile");
    expect(df).toMatch(/^ARG NODE_IMAGE=node:22\.\d+\.\d+-slim$/m);
    expect(df).not.toMatch(/:latest\b/);
    expect(df).toMatch(/^RUN npm ci$/m);
    expect(df).toMatch(/npm ci --omit=dev/);
    expect(df).not.toMatch(/\.env/);
  });

  it(".dockerignore schließt .env, node_modules und dist aus", () => {
    const di = lies(".dockerignore");
    for (const e of ["node_modules", "dist", ".env"]) expect(di.split("\n")).toContain(e);
  });

  it("run.sh startet auf Port 8099 mit /data/options.json und gibt keine Optionswerte aus", () => {
    const sh = lies("run.sh");
    expect(sh.startsWith("#!/bin/sh")).toBe(true);
    expect(sh).toMatch(/^export PORT=8099$/m);
    expect(sh).toMatch(/^export HOERSPIELKISTE_OPTIONS=\/data\/options\.json$/m);
    const code = sh.split("\n").filter((z) => !z.trim().startsWith("#")).join("\n");
    expect(code).not.toMatch(/set -[a-z]*x|cat |echo |printf |bashio::config/);
    expect(statSync(join(APP, "run.sh")).mode & 0o111).not.toBe(0);
  });
});

describe("config.yaml (Textabgleich inkl. Einrückung)", () => {
  const yaml = lies("config.yaml");
  const zeilen = yaml.split("\n");

  it("ist sauber formatiert: nur Leerzeichen, gerade Einrückung, keine Tabs", () => {
    for (const z of zeilen) {
      expect(z).not.toMatch(/\t/);
      expect(z).not.toMatch(/\s+$/);
      const einzug = /^( *)/.exec(z)![1]!.length;
      expect(einzug % 2, z).toBe(0);
    }
  });

  it("Grunddaten, Port, webui, arch", () => {
    for (const z of [
      "name: Hörspielkiste",
      'version: "0.5.0"',
      "slug: hoerspielkiste",
      "startup: application",
      "boot: auto",
      "init: true",
      "ports:",
      "  8099/tcp: 8099",
      'webui: "http://[HOST]:[PORT:8099]/"',
      "arch:",
      "  - aarch64",
    ]) {
      expect(zeilen, z).toContain(z);
    }
    expect(yaml).toMatch(/^description: .*(Hörspiel|Kind).*$/m);
    expect(yaml).toMatch(/^version: "\d+\.\d+\.\d+"$/m);
  });

  it("options mit Standardwerten und Platzhaltern", () => {
    expect(yaml).toContain(
      [
        "options:",
        '  ma_url: "http://d5369777-music-assistant:8095"',
        "  kinder:",
        '    - name: "Kind 1"',
        '      farbe: "#3366CC"',
        '      ma_token: ""',
        '      player_id: ""',
        '      provider_instance: ""',
        '    - name: "Kind 2"',
        '      farbe: "#CC6633"',
        '      ma_token: ""',
        '      player_id: ""',
        '      provider_instance: ""',
        "  max_lautstaerke: 60",
        '  admin_pin: ""',
        '  ma_admin_token: ""',
      ].join("\n"),
    );
  });

  it("schema mit allen fünf Optionen und password-Feldern", () => {
    expect(yaml).toContain(
      [
        "schema:",
        "  ma_url: url",
        "  kinder:",
        "    - name: str",
        "      farbe: match(^#[0-9A-Fa-f]{6}$)",
        "      ma_token: password",
        "      player_id: str",
        "      provider_instance: str",
        "  max_lautstaerke: int(0,100)",
        "  admin_pin: password",
        "  ma_admin_token: password?",
      ].join("\n"),
    );
  });

  it("Platzhalterfarben passieren das Schema-Muster", () => {
    for (const f of yaml.matchAll(/farbe: "(#[^"]*)"/g)) expect(f[1]).toMatch(/^#[0-9A-Fa-f]{6}$/);
  });
});

function dateienUnter(verzeichnis: string, ausschluss: Set<string>): string[] {
  return readdirSync(verzeichnis).flatMap((name) => {
    if (ausschluss.has(name)) return [];
    const pfad = join(verzeichnis, name);
    return statSync(pfad).isDirectory() ? dateienUnter(pfad, ausschluss) : [pfad];
  });
}

describe("src/shared ist frei von Laufzeitabhängigkeiten", () => {
  const shared = dateienUnter(join(APP, "src/shared"), new Set()).filter((d) => d.endsWith(".ts"));

  it("enthält Dateien", () => {
    expect(shared.length).toBeGreaterThan(0);
  });

  for (const datei of shared) {
    it(`${relative(APP, datei)} importiert weder node:*, hono noch react und nichts außerhalb von src/shared`, () => {
      const text = readFileSync(datei, "utf8");
      const importe = [...text.matchAll(/(?:import|export)[^"';]*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']|require\(\s*["']([^"']+)["']/g)].map(
        (m) => m[1] ?? m[2] ?? m[3] ?? "",
      );
      for (const imp of importe) {
        expect(imp, imp).toMatch(/^\.\/[^/]+$/);
      }
      expect(text).not.toMatch(/from\s+["'](node:|hono|react|@hono)/);
    });
  }
});

describe("API-Vertrag (src/shared/api-typen.ts)", () => {
  const text = lies("src/shared/api-typen.ts");

  it("deckt alle geplanten Endpunkte ab", () => {
    for (const pfad of [
      "/api/health",
      "/api/kinder",
      "/api/kinder/:kind/bibliothek",
      "/api/kinder/:kind/zuletzt",
      "/api/kinder/:kind/suche",
      "/api/kinder/:kind/folgen",
      "/api/kinder/:kind/abspielen",
      "/api/kinder/:kind/steuerung",
      "/api/kinder/:kind/lautstaerke",
      "/api/kinder/:kind/jetzt-laeuft",
      "/api/ereignisse",
      "/api/eltern/anmelden",
      "/api/eltern/status",
      "/api/eltern/abgleich",
      "/api/eltern/not-stopp",
      "/api/eltern/diagnose",
    ]) {
      expect(text).toContain(`pfad: "${pfad}"`);
    }
    expect(text).toMatch(/export type SseEreignis =/);
    expect(text).toMatch(/export interface FehlerAntwort/);
  });

  it("enthält keine Token-, PIN-, Player-ID- oder Provider-Instanz-Felder in Antworttypen", () => {
    // Erlaubt: das Anfragefeld "pin" (nur Browser → Server) sowie die wertfreien Statusfelder
    // "pinErforderlich" (boolean) und "tokenAblauf" (nur Ablaufdatum, kein Token-Wert).
    const ohneKommentare = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const felder = [...ohneKommentare.matchAll(/^\s*([A-Za-z_]+)\??\s*:/gm)].map((m) => m[1]!);
    const verdaechtig = felder.filter((f) => /token|pin|player_?id|provider|instanz|instance|passwort|password/i.test(f));
    expect(verdaechtig.sort()).toEqual(["pin", "pinErforderlich", "tokenAblauf"]);
    expect(ohneKommentare).toMatch(/pinErforderlich: boolean;/);
    expect(ohneKommentare).toMatch(/tokenAblauf: \{ kind: KindId; ablauf: string \| null; warnung: boolean \}\[\];/);
    expect(ohneKommentare).toMatch(/interface ElternAnmeldenAnfrage \{\s*pin: string;\s*\}/);
  });
});

describe("Datenschutz im Repository", () => {
  const AUSSCHLUSS = new Set(["node_modules", "dist", ".git", "package-lock.json", "coverage", "test-results"]);
  const dateien = dateienUnter(REPO, AUSSCHLUSS).filter((d) => !/\.(png|jpg|jpeg|gif|ico|woff2?)$/i.test(d));
  // Eigene Testdatei enthält die Suchmuster selbst.
  const zuPruefen = dateien.filter((d) => d !== fileURLToPath(import.meta.url));

  const ERLAUBTE_IPS = [/^127\.0\.0\.1$/, /^0\.0\.0\.0$/, /^192\.0\.2\.\d+$/, /^198\.51\.100\.\d+$/, /^203\.0\.113\.\d+$/];

  it("keine IPv4-Adressen außer 127.0.0.1, 0.0.0.0 und RFC-5737-Adressen", () => {
    const funde: string[] = [];
    for (const d of zuPruefen) {
      for (const m of readFileSync(d, "utf8").matchAll(/(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])/g)) {
        const ip = m[1]!;
        if (ip.split(".").some((t) => Number(t) > 255)) continue;
        if (!ERLAUBTE_IPS.some((r) => r.test(ip))) funde.push(`${relative(REPO, d)}: ${ip}`);
      }
    }
    expect(funde).toEqual([]);
  });

  it("keine MAC-Adressen", () => {
    const funde = zuPruefen.filter((d) => /\b[0-9A-Fa-f]{2}(?:[:-][0-9A-Fa-f]{2}){5}\b/.test(readFileSync(d, "utf8")));
    expect(funde.map((d) => relative(REPO, d))).toEqual([]);
  });

  it("keine echt wirkenden Tokens (JWT, lange Hex/Base64-Werte, Bearer)", () => {
    const MUSTER = [
      /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, // JWT
      /\b[0-9a-f]{32,}\b/i, // lange Hex-Werte
      /Bearer\s+[A-Za-z0-9._-]{16,}/,
      /\b(?:ghp|gho|github_pat|sk|xox[bp])_[A-Za-z0-9_]{16,}/,
      /\barl\s*[:=]\s*["']?[A-Za-z0-9]{20,}/i,
    ];
    const funde: string[] = [];
    for (const d of zuPruefen) {
      const text = readFileSync(d, "utf8");
      for (const m of MUSTER) if (m.test(text)) funde.push(`${relative(REPO, d)}: ${m.source}`);
    }
    expect(funde).toEqual([]);
  });

  it("Beispielnamen in Code und Tests sind nur Kind 1/Kind 2", () => {
    const code = zuPruefen.filter((d) => /\.(ts|tsx|json|yaml|yml)$/.test(d) && !d.includes(`${join(REPO, "docs")}`));
    const funde: string[] = [];
    for (const d of code) {
      for (const m of readFileSync(d, "utf8").matchAll(/(?<![A-Za-z_])name:\s*["']([^"']+)["']/g)) {
        if (!/^Kind \d$|^Hörspielkiste|^[a-z@][\w./-]*$|^(server|web)$/.test(m[1]!)) funde.push(`${relative(REPO, d)}: ${m[1]}`);
      }
    }
    expect(funde).toEqual([]);
  });
});

describe("README Diagnose-Abnahme", () => {
  it("erwartet nicht, dass alle Diagnosezeilen OK zeigen, und nennt übersprungene Befehle", () => {
    const readme = readFileSync(join(REPO, "README.md"), "utf8");
    expect(readme).not.toMatch(/alle Zeilen der Tabelle zeigen OK/);
    expect(readme).toMatch(/absichtlich übersprungene Befehle/i);
  });
});
