import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { basisRouten, eintrag, testKonfiguration, testStatus, type Route } from "../testhilfe";
import { rendereApp } from "../testhilfe/app";

// Vitest läuft im App-Ordner (hoerspielkiste/).
const WEB_SRC = join(process.cwd(), "web", "src");
const konfiguration = testKonfiguration({ favoritenSchreibenVerfuegbar: true, abgleichVerfuegbar: true });
const routen: Route[] = [
  ...basisRouten({ konfiguration, status: { 1: testStatus(), 2: testStatus({ kind: 2, zustand: "pausiert" }) } }),
  { pfad: "/api/kinder/1/bibliothek", antwort: { kind: 1, eintraege: [eintrag({ titel: "A" }), eintrag({ titel: "R", art: "reihe" })] } },
  { pfad: "/api/kinder/1/zuletzt", antwort: { kind: 1, eintraege: [eintrag({ titel: "Z", gehoert: true })] } },
  { pfad: "/api/kinder/1/folgen", antwort: { kind: 1, reihe: eintrag({ titel: "R", art: "reihe" }), reihenfolge: "neueste", folgen: [eintrag({ titel: "F", folgenNummer: 1 })] } },
  { pfad: "/api/eltern/sitzung", antwort: { pinErforderlich: true, angemeldet: true } },
  { pfad: "/api/eltern/status", antwort: { app: { version: "1" }, ma: { verbunden: true, serverVersion: "2", schemaVersion: 1, schemaWarnung: false }, player: [], abgleichVerfuegbar: true, tokenAblauf: [] } },
  { pfad: "/api/eltern/diagnose", antwort: { stand: "x", pruefungen: [{ befehl: "players/all", kind: null, ok: true }] } },
];

const ANSICHTEN: [string, string, () => Promise<unknown>][] = [
  ["Startbildschirm", "", () => screen.findByRole("button", { name: `Wiedergabe pausieren: Kind 1` })],
  ["Kinderbereich", "#/kind/1", () => screen.findByRole("button", { name: `A, abspielen` })],
  ["Folgenliste", `#/kind/1/folgen/${encodeURIComponent(eintrag({ titel: "R" }).uri)}`, () => screen.findByRole("button", { name: `Folge 1, F, abspielen` })],
  ["Suche", "#/kind/1/suche", () => screen.findByLabelText("Hörspiele suchen")],
  [
    "Elternbereich",
    "#/eltern",
    async () => {
      (await screen.findByRole("button", { name: `Diagnose starten` })).click();
      return screen.findByRole("table");
    },
  ],
];

describe("Barrierefreiheit", () => {
  it.each(ANSICHTEN)("%s: jedes Bedienelement hat einen Namen und liegt unter der 64-px-Basisregel", async (_n, hash, bereit) => {
    rendereApp(routen, { hash });
    await bereit();
    const elemente = [...document.querySelectorAll<HTMLElement>("button, input, a, select, summary")];
    expect(elemente.length).toBeGreaterThan(0);
    for (const el of elemente) {
      if (el.tagName === "SUMMARY") expect(el.textContent?.trim()).not.toBe("");
      else expect(el, el.outerHTML.slice(0, 120)).toHaveAccessibleName();
      // Englische Standardtexte wären ein Hinweis auf fehlende deutsche Labels.
      expect(el).not.toHaveAccessibleName(/^(play|pause|next|previous|close|menu|search|volume)$/i);
      // Basisregel greift für button/input/a/summary; Radios liegen in einer .ziel-Bedienfläche.
      if (el instanceof HTMLInputElement && el.type === "radio") expect(el.closest(".ziel")).not.toBeNull();
    }
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });
});

describe("Zentrale CSS-Regeln", () => {
  const css = readFileSync(join(WEB_SRC, "styles.css"), "utf8");

  it("definiert --zielgroesse: 64px und die Basisregel für interaktive Elemente", () => {
    expect(css).toMatch(/--zielgroesse:\s*64px/);
    const basis = /button,\s*input[^{]*,\s*select,\s*summary,\s*a,\s*\.ziel\s*\{([^}]*)\}/.exec(css);
    expect(basis).not.toBeNull();
    expect(basis![1]).toMatch(/min-width:\s*var\(--zielgroesse\)/);
    expect(basis![1]).toMatch(/min-height:\s*var\(--zielgroesse\)/);
    expect(css).toMatch(/\.pin__taste\s*\{[^}]*72px/);
  });

  it("enthält keine Verläufe, keine externen Ressourcen, ist bewusst hell (wie der Familienplaner) und respektiert Bewegung", () => {
    expect(css).not.toMatch(/gradient/i);
    expect(css).not.toMatch(/@import|url\(\s*["']?(https?:)?\/\//i);
    // Entscheidung des Inhabers (0.4.0): Gestaltung wie im Familienplaner, nur helles Erscheinungsbild.
    expect(css).toMatch(/color-scheme: light;/);
    expect(css).not.toMatch(/@media \(prefers-color-scheme: dark\)/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css).not.toMatch(/@font-face/);
  });
});

describe("Quelltext ohne feste Kinderdaten und ohne Mocks", () => {
  const dateien = (v: string): string[] =>
    readdirSync(v).flatMap((n) => {
      const p = join(v, n);
      return statSync(p).isDirectory() ? dateien(p) : [p];
    });
  const produktiv = dateien(WEB_SRC).filter(
    (d) => /\.(ts|tsx|css|html)$/.test(d) && !/\.test\.tsx?$/.test(d) && !d.includes("testhilfe") && !d.endsWith("test-setup.ts"),
  );

  it("enthält keine Testnamen, keine festen Kinderfarben und importiert keine Testhilfen", () => {
    expect(produktiv.length).toBeGreaterThan(10);
    for (const d of produktiv) {
      const text = readFileSync(d, "utf8");
      const ort = relative(WEB_SRC, d);
      expect(text, ort).not.toMatch(/\bKind [12]\b|Testkind/);
      expect(text, ort).not.toMatch(/#3366cc|#cc6633/i);
      expect(text, ort).not.toMatch(/testhilfe|vitest|FakeEventQuelle/);
      expect(text, ort).not.toMatch(/https?:\/\//);
    }
  });

  it("Farbkonstanten in TS sind nur Text-/Markenfarben, keine Kinderfarben", () => {
    const erlaubt = new Set(["#111827", "#ffffff", "#204b78"]);
    for (const d of produktiv.filter((x) => /\.tsx?$/.test(x))) {
      for (const m of readFileSync(d, "utf8").matchAll(/#[0-9a-f]{6}\b/gi)) expect(erlaubt, relative(WEB_SRC, d)).toContain(m[0].toLowerCase());
    }
  });
});
