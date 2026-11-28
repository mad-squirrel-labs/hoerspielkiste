import { describe, expect, it } from "vitest";
import { eintrag } from "../testhilfe";
import { gruppiereErgebnisse, spracherkennungKlasse, suchbegriff } from "./logik";

describe("Suche-Logik", () => {
  it("gruppiert in fester Reihenfolge und lässt leere Gruppen weg", () => {
    const g = gruppiereErgebnisse({ titel: [eintrag({ titel: "t" })], alben: [eintrag({ titel: "a" })], reihen: [] });
    expect(g.map((x) => x.titel)).toEqual(["Hörspiele und Alben", "Titel"]);
    expect(gruppiereErgebnisse({}).length).toBe(0);
  });

  it("leere Eingabe ergibt keinen Suchbegriff", () => {
    expect(suchbegriff("   ")).toBeNull();
    expect(suchbegriff(" Hase ")).toBe("Hase");
    expect(suchbegriff("x".repeat(150))?.length).toBe(100);
  });

  it("erkennt Spracheingabe nur, wenn vorhanden", () => {
    expect(spracherkennungKlasse({})).toBeNull();
    class F {}
    expect(spracherkennungKlasse({ webkitSpeechRecognition: F })).toBe(F);
  });
});
