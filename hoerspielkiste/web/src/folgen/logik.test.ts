import { describe, expect, it } from "vitest";
import { eintrag } from "../testhilfe";
import { folgenLabel, nummerAusTitel, sortiereFolgen } from "./logik";

const titel = (l: { titel: string }[]) => l.map((e) => e.titel);

describe("sortiereFolgen", () => {
  const folgen = [eintrag({ titel: "C", folgenNummer: 3 }), eintrag({ titel: "L", folgenNummer: 12 }), eintrag({ titel: "A", folgenNummer: 1 })];

  it("neueste zuerst: 12, 3, 1 – umgeschaltet: 1, 3, 12", () => {
    expect(sortiereFolgen(folgen, "neueste").map((f) => f.folgenNummer)).toEqual([12, 3, 1]);
    expect(sortiereFolgen(folgen, "aelteste").map((f) => f.folgenNummer)).toEqual([1, 3, 12]);
  });

  it("Folgen ohne Nummer sortieren nach Erscheinungsdatum, nach den nummerierten", () => {
    const l = [
      eintrag({ titel: "alt", erscheinungsdatum: "2001-01-01" }),
      eintrag({ titel: "neu", erscheinungsdatum: "2020-05-01" }),
      eintrag({ titel: "nr", folgenNummer: 2 }),
    ];
    expect(titel(sortiereFolgen(l, "neueste"))).toEqual(["nr", "neu", "alt"]);
    expect(titel(sortiereFolgen(l, "aelteste"))).toEqual(["nr", "alt", "neu"]);
  });

  it("ohne Nummernfeld: Nummer aus dem Titel, vor dem Datum", () => {
    const l = [
      eintrag({ titel: "Folge 3: Der Ausflug", erscheinungsdatum: "2024-01-01" }),
      eintrag({ titel: "ohne Nummer", erscheinungsdatum: "2025-01-01" }),
      eintrag({ titel: "Folge 12: Das Fest" }),
      eintrag({ titel: "001 – Der Anfang" }),
    ];
    expect(titel(sortiereFolgen(l, "neueste"))).toEqual(["Folge 12: Das Fest", "Folge 3: Der Ausflug", "001 – Der Anfang", "ohne Nummer"]);
    expect(titel(sortiereFolgen(l, "aelteste"))).toEqual(["001 – Der Anfang", "Folge 3: Der Ausflug", "Folge 12: Das Fest", "ohne Nummer"]);
  });

  it("Nummernfeld aus dem Vertrag hat Vorrang vor dem Titel", () => {
    const l = [eintrag({ titel: "Folge 99", folgenNummer: 1 }), eintrag({ titel: "Folge 2" })];
    expect(titel(sortiereFolgen(l, "neueste"))).toEqual(["Folge 2", "Folge 99"]);
  });

  it("bleibt bei Gleichstand stabil und verändert die Eingabe nicht", () => {
    const l = [eintrag({ titel: "x1", folgenNummer: 5 }), eintrag({ titel: "x2", folgenNummer: 5 }), eintrag({ titel: "x3", folgenNummer: 5 })];
    const kopie = [...l];
    expect(titel(sortiereFolgen(l, "neueste"))).toEqual(["x1", "x2", "x3"]);
    expect(titel(sortiereFolgen(l, "aelteste"))).toEqual(["x1", "x2", "x3"]);
    expect(l).toEqual(kopie);
  });

  it("ignoriert ungültige Nummern und Daten", () => {
    const l = [eintrag({ titel: "b", folgenNummer: Number.NaN, erscheinungsdatum: "kaputt" }), eintrag({ titel: "a", folgenNummer: 1 })];
    expect(titel(sortiereFolgen(l, "neueste"))).toEqual(["a", "b"]);
  });
});

describe("nummerAusTitel", () => {
  it("erkennt übliche Schreibweisen", () => {
    expect(nummerAusTitel("Folge 12: Das Fest")).toBe(12);
    expect(nummerAusTitel("Reihe – Folge 7")).toBe(7);
    expect(nummerAusTitel("Teil 3")).toBe(3);
    expect(nummerAusTitel("Nr. 5 Der Schatz")).toBe(5);
    expect(nummerAusTitel("012/Der Anfang")).toBe(12);
    expect(nummerAusTitel("#7 Abenteuer")).toBe(7);
  });

  it("liefert null ohne erkennbare Nummer und ignoriert Jahreszahlen am Anfang", () => {
    expect(nummerAusTitel("Der Schatz")).toBeNull();
    expect(nummerAusTitel("2024 Live")).toBeNull();
    expect(nummerAusTitel("")).toBeNull();
  });
});

describe("folgenLabel", () => {
  it("beschreibt Nummer, Titel, gehört und Aktion", () => {
    expect(folgenLabel(eintrag({ titel: "Der Test", folgenNummer: 12, gehoert: true }))).toBe("Folge 12, Der Test, schon gehört, abspielen");
    expect(folgenLabel(eintrag({ titel: "Ohne" }))).toBe("Ohne, abspielen");
  });
});

describe("titelNenntNummer", () => {
  it("erkennt die Nummer im Titel, damit sie nicht doppelt erscheint", async () => {
    const { titelNenntNummer } = await import("./logik");
    expect(titelNenntNummer("Folge 127: Ein Kumpel für Alex", 127)).toBe(true);
    expect(titelNenntNummer("127/Der Ausflug", 127)).toBe(true);
    expect(titelNenntNummer("Folge 1270: Anders", 127)).toBe(false);
    expect(titelNenntNummer("Der Ausflug", 12)).toBe(false);
  });
});
