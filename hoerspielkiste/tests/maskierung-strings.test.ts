import { describe, expect, it } from "vitest";
import { maskiereStrings, PLATZHALTER } from "../src/server/maskierung.ts";

describe("maskiereStrings", () => {
  it("maskiert verschachtelt in Arrays und Objekten (Schlüssel bleiben); Zahlen/Booleans/null bleiben", () => {
    const e = maskiereStrings({ a: ["x-geheim-y", { b: "geheim", n: 5, ok: true, z: null }], "geheim-key": 1 }, ["geheim", ""]);
    expect(e).toEqual({ a: [`x-${PLATZHALTER}-y`, { b: PLATZHALTER, n: 5, ok: true, z: null }], "geheim-key": 1 });
  });
  it("leeres Geheimnis ändert nichts", () => {
    expect(maskiereStrings({ t: "Titel" }, [""])).toEqual({ t: "Titel" });
  });
  it("Schlüssel bleiben unverändert, auch wenn ein Geheimnis wie ein Schlüssel lautet (keine Kollision)", () => {
    expect(maskiereStrings({ status: "ok", version: "0.2.0" }, ["status"])).toEqual({ status: "ok", version: "0.2.0" });
    expect(maskiereStrings({ a: "x", b: "a" }, ["a"])).toEqual({ a: "x", b: PLATZHALTER });
  });
});
