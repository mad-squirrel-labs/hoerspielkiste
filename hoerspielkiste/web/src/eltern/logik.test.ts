import { describe, expect, it } from "vitest";
import type { ElternStatusAntwort } from "../../../src/shared/api-typen";
import { testKonfiguration } from "../testhilfe";
import { erreichbarText, pinAnhaengen, schemaWarnung, tageBisAblauf, tokenWarnungen, sitzungsAblauf } from "./logik";

const JETZT = Date.parse("2026-01-01T00:00:00Z");
const tage = (n: number) => new Date(JETZT + n * 86400000).toISOString();
function status(ablauf: string | null, schema = false): ElternStatusAntwort {
  return {
    app: { version: "0.1.0" },
    ma: { verbunden: true, serverVersion: "2.0", schemaVersion: 28, schemaWarnung: schema },
    player: [],
    abgleichVerfuegbar: false,
    tokenAblauf: [{ kind: 1, ablauf, warnung: false }],
    ablaufHinweise: [],
    favoritenSchreibenVerfuegbar: false,
  };
}

describe("Eltern-Logik", () => {
  it("Token-Warnung bei 20 und 30 Tagen, nicht bei 40", () => {
    const k = testKonfiguration().kinder;
    expect(tokenWarnungen(status(tage(20)), k, JETZT)).toHaveLength(1);
    expect(tokenWarnungen(status(tage(30)), k, JETZT)).toHaveLength(1);
    expect(tokenWarnungen(status(tage(40)), k, JETZT)).toHaveLength(0);
    expect(tokenWarnungen(status(null), k, JETZT)).toHaveLength(0);
    expect(tageBisAblauf("kaputt", JETZT)).toBeNull();
  });

  it("Schema-Warnung folgt dem Server-Kennzeichen", () => {
    expect(schemaWarnung(status(null, true))).toBe(true);
    expect(schemaWarnung(status(null, false))).toBe(false);
  });

  it("Erreichbarkeit immer als Text", () => {
    expect(erreichbarText(true)).toBe("Erreichbar");
    expect(erreichbarText(false)).toBe("Nicht erreichbar");
    expect(erreichbarText(undefined)).toBe("Unbekannt");
  });

  it("PIN nimmt nur Ziffern bis zur Höchstlänge an", () => {
    expect(pinAnhaengen("12", "3")).toBe("123");
    expect(pinAnhaengen("12", "a")).toBe("12");
    expect(pinAnhaengen("1".repeat(12), "1")).toHaveLength(12);
  });
});

describe("sitzungsAblauf", () => {
  const jetzt = Date.parse("2026-01-01T12:00:00Z");
  it("nutzt gueltigBis vom Server", () => {
    expect(sitzungsAblauf("2026-01-01T12:10:00Z", jetzt)).toBe(jetzt + 10 * 60_000);
  });
  it("fehlend oder ungültig: Standarddauer ab jetzt", () => {
    expect(sitzungsAblauf(undefined, jetzt)).toBe(jetzt + 15 * 60_000);
    expect(sitzungsAblauf("kaputt", jetzt)).toBe(jetzt + 15 * 60_000);
  });
  it("nie länger als die Standarddauer (falsch gehende Geräteuhr)", () => {
    expect(sitzungsAblauf("2030-01-01T00:00:00Z", jetzt)).toBe(jetzt + 15 * 60_000);
  });
});
