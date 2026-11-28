import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("../web/src/styles.css", import.meta.url)), "utf8");

/** Liest den Deklarationsblock eines Selektors (erstes Vorkommen ab `ab`). */
function block(selektor: string, ab = 0): string {
  const start = css.indexOf(`${selektor} {`, ab);
  expect(start, `${selektor} fehlt`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start));
}
function wert(b: string, eigenschaft: string): string {
  const m = new RegExp(`(?:^|[;{\\s])${eigenschaft.replace(/[-]/g, "\\-")}\\s*:\\s*([^;]+);`).exec(b);
  expect(m, `${eigenschaft} fehlt`).not.toBeNull();
  return m![1]!.trim();
}
function luminanz(hex: string): number {
  const k = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = k.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function kontrast(a: string, b: string): number {
  const [h, d] = [luminanz(a), luminanz(b)].sort((x, y) => y - x) as [number, number];
  return (h + 0.05) / (d + 0.05);
}

describe("Ladeindikator – Kontrast ≥ 3:1 in Hell- und Dunkelmodus", () => {
  const dunkelStart = css.indexOf("@media (prefers-color-scheme: dark)");
  const hell = block(":root");
  const dunkel = block(":root", dunkelStart);
  const variable = (name: string, modus: "hell" | "dunkel"): string => {
    const quelle = modus === "dunkel" && dunkel.includes(`${name}:`) ? dunkel : hell;
    const v = wert(quelle, name);
    const ref = /^var\((--[\w-]+)\)$/.exec(v);
    return ref ? variable(ref[1]!, modus) : v;
  };
  const laden = block(".statussymbol--laden");
  const aufloesen = (v: string, modus: "hell" | "dunkel"): string => {
    const ref = /^var\((--[\w-]+)(?:,.*)?\)$/.exec(v);
    if (!ref) return v;
    return laden.includes(`${ref[1]}:`) ? aufloesen(wert(laden, ref[1]!), modus) : variable(ref[1]!, modus);
  };

  for (const modus of ["hell", "dunkel"] as const) {
    it(modus, () => {
      const hintergrund = aufloesen(wert(laden, "background"), modus);
      const rahmen = wert(block(".ladeindikator"), "border").replace(/^\d+px\s+solid\s+/, "");
      const vordergrund = aufloesen(rahmen, modus);
      expect(hintergrund).toMatch(/^#[0-9a-f]{6}$/i);
      expect(vordergrund).toMatch(/^#[0-9a-f]{6}$/i);
      expect(kontrast(vordergrund, hintergrund)).toBeGreaterThanOrEqual(3);
    });
  }
});
