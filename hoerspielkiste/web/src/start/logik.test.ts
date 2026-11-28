import { describe, expect, it } from "vitest";
import { testSpeicher } from "../testhilfe";
import { GERAETESTART_SCHLUESSEL, initiale, kachelFarben, kontrastVerhaeltnis, leseGeraetestart, schreibeGeraetestart, startRoute, TEXT_DUNKEL, TEXT_HELL } from "./logik";

describe("Gerätestart", () => {
  it("liest gültige, verwirft unbekannte, leere und kaputte Werte", () => {
    expect(leseGeraetestart(testSpeicher({ [GERAETESTART_SCHLUESSEL]: "2" }), [1, 2])).toBe(2);
    expect(leseGeraetestart(testSpeicher({ [GERAETESTART_SCHLUESSEL]: "7" }), [1, 2])).toBeNull();
    expect(leseGeraetestart(testSpeicher({ [GERAETESTART_SCHLUESSEL]: "start" }), [1, 2])).toBeNull();
    expect(leseGeraetestart(testSpeicher({ [GERAETESTART_SCHLUESSEL]: "<script>" }), [1, 2])).toBeNull();
    expect(leseGeraetestart(testSpeicher(), [1, 2])).toBeNull();
    expect(leseGeraetestart(null, [1, 2])).toBeNull();
    const kaputt = { getItem: () => { throw new Error("gesperrt"); } };
    expect(leseGeraetestart(kaputt, [1])).toBeNull();
  });

  it("schreibt Kind oder Startbildschirm", () => {
    const s = testSpeicher();
    expect(schreibeGeraetestart(s, 1)).toBe(true);
    expect(s.getItem(GERAETESTART_SCHLUESSEL)).toBe("1");
    schreibeGeraetestart(s, null);
    expect(s.getItem(GERAETESTART_SCHLUESSEL)).toBe("start");
    expect(schreibeGeraetestart(null, 1)).toBe(false);
  });
});

describe("startRoute", () => {
  it("Gerätestart hat Vorrang vor einem fremden Hash", () => {
    expect(startRoute({ seite: "eltern" }, 2)).toEqual({ seite: "kind", kind: 2, ansicht: "bibliothek" });
    expect(startRoute({ seite: "start" }, 2)).toEqual({ seite: "kind", kind: 2, ansicht: "bibliothek" });
    expect(startRoute({ seite: "kind", kind: 1, ansicht: "suche" }, 2)).toEqual({ seite: "kind", kind: 2, ansicht: "bibliothek" });
  });

  it("behält Ansichten innerhalb des gemerkten Kinderbereichs", () => {
    expect(startRoute({ seite: "kind", kind: 2, ansicht: "suche" }, 2)).toEqual({ seite: "kind", kind: 2, ansicht: "suche" });
    expect(startRoute({ seite: "folgen", kind: 2, uri: "lib://a/1" }, 2)).toEqual({ seite: "folgen", kind: 2, uri: "lib://a/1" });
  });

  it("ohne Gerätestart: Hash, sonst Startbildschirm", () => {
    expect(startRoute({ seite: "eltern" }, null)).toEqual({ seite: "eltern" });
    expect(startRoute(null, null)).toEqual({ seite: "start" });
  });
});

describe("Kachelfarben und Initiale", () => {
  it("wählt die kontraststärkere Textfarbe mit mindestens 4,5:1, wo möglich", () => {
    for (const farbe of ["#3366cc", "#cc6633", "#ffee00", "#111111", "#204b78", "#e0e0e0"]) {
      const f = kachelFarben(farbe);
      expect([TEXT_DUNKEL, TEXT_HELL]).toContain(f.text);
      if (!f.auflage) expect(kontrastVerhaeltnis(farbe, f.text)).toBeGreaterThanOrEqual(4.5);
    }
    expect(kachelFarben("#ffee00").text).toBe(TEXT_DUNKEL);
    expect(kachelFarben("#111111").text).toBe(TEXT_HELL);
  });

  it("setzt bei unzureichendem Kontrast die Auflage", () => {
    // Mittelgrau: weder Schwarz (#111827) noch Weiß erreicht 4,5:1.
    expect(kachelFarben("#777777").auflage).toBe(true);
  });

  it("Initiale ist der erste Buchstabe, groß", () => {
    expect(initiale("kind 1")).toBe("K");
    expect(initiale("  ölf")).toBe("Ö");
    expect(initiale("")).toBe("?");
  });
});
