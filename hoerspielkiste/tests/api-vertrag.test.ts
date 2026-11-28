import { describe, expect, expectTypeOf, it } from "vitest";
import {
  ENDPUNKTE,
  SSE_EREIGNIS_TYPEN,
  type EndpunktName,
  type EndpunktTypen,
  type OeffentlichesKind,
  type SseEreignisTyp,
} from "../src/shared/api-typen.ts";

describe("API-Vertrag", () => {
  it("jeder Endpunkt hat Typen, und jeder Typ-Eintrag hat einen Endpunkt", () => {
    expectTypeOf<keyof EndpunktTypen>().toEqualTypeOf<EndpunktName>();
    expectTypeOf<(typeof SSE_EREIGNIS_TYPEN)[number]>().toEqualTypeOf<SseEreignisTyp>();
  });

  it("alle Pfade liegen unter /api und sind eindeutig", () => {
    const schluessel = Object.values(ENDPUNKTE).map((e) => `${e.methode} ${e.pfad}`);
    expect(new Set(schluessel).size).toBe(schluessel.length);
    for (const e of Object.values(ENDPUNKTE)) expect(e.pfad.startsWith("/api/")).toBe(true);
  });

  it("Elternfunktionen sind geschützt", () => {
    for (const name of ["elternStatus", "abgleich", "notStopp", "diagnose"] as const) {
      expect(ENDPUNKTE[name].geschuetzt).toBe(true);
    }
  });

  it("öffentliches Kind hat nur id, name und farbe", () => {
    expectTypeOf<keyof OeffentlichesKind>().toEqualTypeOf<"id" | "name" | "farbe">();
  });
});
