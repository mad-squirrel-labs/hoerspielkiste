import { describe, expect, it } from "vitest";
import { berechneBackoff, STANDARD_BACKOFF } from "../../src/server/ma/backoff.ts";

describe("AK8 Backoff", () => {
  const e = { startMs: 1_000, faktor: 2, maxMs: 30_000 };

  it("ohne Jitter deterministisch, monoton steigend und nie über der Obergrenze", () => {
    const werte = Array.from({ length: 12 }, (_, i) => berechneBackoff(i, e));
    expect(werte.slice(0, 6)).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, 30_000]);
    for (let i = 1; i < werte.length; i++) expect(werte[i]!).toBeGreaterThanOrEqual(werte[i - 1]!);
    expect(Math.max(...werte)).toBe(30_000);
    expect(Array.from({ length: 12 }, (_, i) => berechneBackoff(i, e))).toEqual(werte);
  });

  it("mit Jitter über injizierte Zufallsfunktion: verkürzt, nie über der Obergrenze", () => {
    const mitJitter = { ...e, jitter: 0.5 };
    expect(berechneBackoff(0, mitJitter, () => 0)).toBe(1_000);
    expect(berechneBackoff(0, mitJitter, () => 0.5)).toBe(750);
    for (let i = 0; i < 50; i++) expect(berechneBackoff(i, mitJitter, () => 0.999)).toBeLessThanOrEqual(30_000);
    expect(berechneBackoff(99, mitJitter, () => 0)).toBe(30_000);
  });

  it("behandelt ungültige Versuchszahlen robust", () => {
    expect(berechneBackoff(-3, e)).toBe(1_000);
    expect(berechneBackoff(Number.NaN, e)).toBe(1_000);
    expect(berechneBackoff(Number.POSITIVE_INFINITY, e)).toBe(1_000);
    expect(berechneBackoff(1e9, e)).toBe(30_000);
  });

  it("Standardwerte haben Jitter (Verbindungen verbinden nicht gleichzeitig neu)", () => {
    expect(STANDARD_BACKOFF.jitter).toBeGreaterThan(0);
  });
});
