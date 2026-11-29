import { describe, expect, it } from "vitest";
import { istErlaubterFotoTyp, verkleinereFoto, zielGroesse } from "./foto";

describe("Kinderfotos vorbereiten", () => {
  it("verkleinert auf höchstens 800 px, Seitenverhältnis bleibt, nie vergrößern", () => {
    expect(zielGroesse(4000, 3000)).toEqual({ breite: 800, hoehe: 600 });
    expect(zielGroesse(1200, 1600)).toEqual({ breite: 600, hoehe: 800 });
    expect(zielGroesse(300, 200)).toEqual({ breite: 300, hoehe: 200 });
    expect(zielGroesse(0, 10)).toEqual({ breite: 0, hoehe: 0 });
  });

  it("erlaubt nur JPEG, PNG und WebP", () => {
    expect(istErlaubterFotoTyp("image/jpeg")).toBe(true);
    expect(istErlaubterFotoTyp("image/webp")).toBe(true);
    expect(istErlaubterFotoTyp("image/svg+xml")).toBe(false);
    expect(istErlaubterFotoTyp("image/gif")).toBe(false);
  });

  it("ohne Canvas: kleine erlaubte Datei unverändert, sonst verständlicher Fehler", async () => {
    const klein = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" });
    expect(await verkleinereFoto(klein)).toBe(klein);
    await expect(verkleinereFoto(new Blob(["<svg/>"], { type: "image/svg+xml" }))).rejects.toThrow(/JPEG, PNG oder WebP/);
    await expect(verkleinereFoto(new Blob([new Uint8Array(2 * 1024 * 1024 + 1)], { type: "image/jpeg" }))).rejects.toThrow(/zu groß/);
  });
});
