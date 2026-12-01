import { describe, expect, it } from "vitest";
import { testStatus } from "../testhilfe";
import { testSpeicher } from "../testhilfe";
import {
  begrenzeLautstaerke,
  fortschrittAnzeige,
  LEISTE_ZU_SCHLUESSEL,
  leseLeisteZu,
  schreibeLeisteZu,
  wendeEreignisAn,
  wirksamesMaximum,
  zaehleFortschritt,
} from "./logik";

describe("begrenzeLautstaerke", () => {
  it("begrenzt auf 0..Maximum, NaN ergibt den aktuellen Wert", () => {
    expect(begrenzeLautstaerke(75, 60, 30)).toBe(60);
    expect(begrenzeLautstaerke(-5, 60, 30)).toBe(0);
    expect(begrenzeLautstaerke(Number.NaN, 60, 30)).toBe(30);
    expect(begrenzeLautstaerke("abc", 60, 30)).toBe(30);
    expect(begrenzeLautstaerke("999", 60, 30)).toBe(60);
    expect(begrenzeLautstaerke(60, 60, 0)).toBe(60);
    expect(begrenzeLautstaerke(0, 60, 10)).toBe(0);
    expect(begrenzeLautstaerke(Number.NaN, 60, 99)).toBe(60);
  });

  it("wirksames Maximum ist das kleinste gültige, höchstens 100", () => {
    expect(wirksamesMaximum(60, 80)).toBe(60);
    expect(wirksamesMaximum(200)).toBe(100);
    expect(wirksamesMaximum(undefined, null)).toBe(0);
  });
});

describe("Fortschritt und Ereignisse", () => {
  it("zeigt Fortschritt mit aktuellem und gesamtem Stand", () => {
    const f = fortschrittAnzeige(testStatus({ fortschrittSekunden: 30, dauerSekunden: 120 }));
    expect(f?.aktuell).toBe(30);
    expect(f?.gesamt).toBe(120);
    expect(f?.prozent).toBe(25);
  });

  it("zählt nur bei Zustand spielt hoch und nie über die Dauer", () => {
    const stati = { 1: testStatus({ fortschrittSekunden: 119 }), 2: testStatus({ kind: 2, zustand: "pausiert" }) };
    const n = zaehleFortschritt(zaehleFortschritt(stati, 1), 1);
    expect(n[1]?.fortschrittSekunden).toBe(120);
    expect(n[2]?.fortschrittSekunden).toBe(30);
  });

  it("ein jetzt_laeuft-Ereignis ersetzt den Status des Kindes", () => {
    const neu = testStatus({ folge: { uri: "x", art: "album", titel: "Neu" } });
    const n = wendeEreignisAn({ 1: testStatus() }, { typ: "jetzt_laeuft", kind: 1, daten: neu });
    expect(n[1]?.folge?.titel).toBe("Neu");
  });
});

describe("Zustand der Wiedergabeleiste", () => {
  it("ist ohne Eintrag aufgeklappt und merkt sich das Zuklappen", () => {
    const speicher = testSpeicher();
    expect(leseLeisteZu(speicher)).toBe(false);
    schreibeLeisteZu(speicher, true);
    expect(speicher.getItem(LEISTE_ZU_SCHLUESSEL)).toBe("ja");
    expect(leseLeisteZu(speicher)).toBe(true);
    schreibeLeisteZu(speicher, false);
    expect(leseLeisteZu(speicher)).toBe(false);
  });

  it("verträgt fehlenden oder kaputten Speicher", () => {
    const kaputt = {
      getItem: () => {
        throw new Error("gesperrt");
      },
      setItem: () => {
        throw new Error("gesperrt");
      },
    };
    expect(leseLeisteZu(null)).toBe(false);
    expect(leseLeisteZu(kaputt)).toBe(false);
    expect(() => schreibeLeisteZu(kaputt, true)).not.toThrow();
    expect(() => schreibeLeisteZu(null, true)).not.toThrow();
  });
});
