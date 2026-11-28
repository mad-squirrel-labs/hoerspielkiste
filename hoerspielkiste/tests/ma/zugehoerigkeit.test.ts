import { describe, expect, it } from "vitest";
import { alleKindZuordnungen, ordneKindZu, UnbekanntesKindFehler } from "../../src/shared/kind-zuordnung.ts";
import {
  elementGehoertZurInstanz,
  filtereBibliothek,
  istInBibliothek,
  uriGehoertZurInstanz,
  zerlegeMaUri,
} from "../../src/shared/ma-zugehoerigkeit.ts";
import { INSTANZ_A, INSTANZ_B, TEST_KONFIG } from "./mock-ma.ts";

const X = { uri: "library://album/1", provider_mappings: [{ provider_instance: INSTANZ_B, in_library: true }] };
const Y = {
  uri: "library://album/2",
  provider_mappings: [
    { provider_instance: INSTANZ_A, in_library: true },
    { provider_instance: INSTANZ_B, in_library: true },
  ],
};
const Z = { uri: "library://album/3", provider_mappings: [{ provider_instance: INSTANZ_A, in_library: false }] };
const OHNE = { uri: "library://album/4" };
const OHNE_IN_LIBRARY = { uri: "library://album/5", provider_mappings: [{ provider_instance: INSTANZ_A }] };
const NULL_IN_LIBRARY = { uri: "library://album/6", provider_mappings: [{ provider_instance: INSTANZ_A, in_library: null }] };

describe("AK10 Bibliotheksfilter pro Instanz", () => {
  it("X nur bei B, Y bei beiden, Z nicht bei A, ohne Mappings bei keiner", () => {
    const alle = [X, Y, Z, OHNE];
    expect(filtereBibliothek(alle, INSTANZ_A)).toEqual([Y]);
    expect(filtereBibliothek(alle, INSTANZ_B)).toEqual([X, Y]);
    expect(istInBibliothek(Z, INSTANZ_A)).toBe(false);
    expect(istInBibliothek(OHNE, INSTANZ_A) || istInBibliothek(OHNE, INSTANZ_B)).toBe(false);
  });

  it("fehlendes oder unbekanntes in_library ist sicher negativ (O3)", () => {
    expect(istInBibliothek(OHNE_IN_LIBRARY, INSTANZ_A)).toBe(false);
    expect(istInBibliothek(NULL_IN_LIBRARY, INSTANZ_A)).toBe(false);
    expect(istInBibliothek({ provider_mappings: null }, INSTANZ_A)).toBe(false);
    expect(istInBibliothek(Y, "")).toBe(false);
  });
});

describe("AK12 URI-/Element-Zugehörigkeit", () => {
  it("zerlegt das MA-URI-Format <instanz>://<typ>/<id>", () => {
    expect(zerlegeMaUri(`${INSTANZ_A}://album/123`)).toEqual({ quelle: INSTANZ_A, medienTyp: "album", itemId: "123" });
    expect(zerlegeMaUri("kein-uri")).toBeUndefined();
  });

  it("eigene Instanz ja; fremde Instanz, library://, Domain-URI und unbekannte Formate nein", () => {
    expect(uriGehoertZurInstanz(`${INSTANZ_A}://album/1`, INSTANZ_A)).toBe(true);
    expect(uriGehoertZurInstanz(`${INSTANZ_B}://album/1`, INSTANZ_A)).toBe(false);
    expect(uriGehoertZurInstanz("library://album/1", INSTANZ_A)).toBe(false);
    expect(uriGehoertZurInstanz("deezer://album/1", INSTANZ_A)).toBe(false);
    expect(uriGehoertZurInstanz("spotify:album:1", INSTANZ_A)).toBe(false);
    expect(uriGehoertZurInstanz("", INSTANZ_A)).toBe(false);
  });

  it("zwei Instanzen desselben Providers mit gleichartigem Präfix werden nicht verwechselt", () => {
    const kurz = "deezer--abc";
    const lang = "deezer--abcd";
    expect(uriGehoertZurInstanz(`${lang}://album/1`, kurz)).toBe(false);
    expect(uriGehoertZurInstanz(`${kurz}://album/1`, lang)).toBe(false);
    const element = { uri: `${kurz}://album/1`, provider_mappings: [{ provider_instance: lang, in_library: true }] };
    // provider_mappings haben Vorrang vor dem URI-Präfix
    expect(elementGehoertZurInstanz(element, lang)).toBe(true);
    expect(elementGehoertZurInstanz(element, kurz)).toBe(false);
    expect(filtereBibliothek([element], kurz)).toEqual([]);
  });

  it("Element ohne Mappings fällt auf exakte URI-Prüfung zurück", () => {
    expect(elementGehoertZurInstanz({ uri: `${INSTANZ_A}://track/9` }, INSTANZ_A)).toBe(true);
    expect(elementGehoertZurInstanz({ uri: `${INSTANZ_B}://track/9` }, INSTANZ_A)).toBe(false);
    expect(elementGehoertZurInstanz({}, INSTANZ_A)).toBe(false);
  });
});

describe("Kind-Zuordnung", () => {
  it("liefert Token, player_id und Instanz", () => {
    const z = ordneKindZu(TEST_KONFIG.kinder, 1);
    expect(z).toMatchObject({ kindId: 1, playerId: "player-testkind-b", providerInstance: INSTANZ_B });
    expect(alleKindZuordnungen(TEST_KONFIG.kinder)).toHaveLength(2);
  });

  it.each([2, -1, 0.5, Number.NaN])("unbekanntes Kind %s → eindeutiger Fehler ohne Token", (id) => {
    expect(() => ordneKindZu(TEST_KONFIG.kinder, id)).toThrow(UnbekanntesKindFehler);
    try {
      ordneKindZu(TEST_KONFIG.kinder, id);
    } catch (e) {
      expect((e as Error).message).toMatch(/Unbekanntes Kind/);
      expect((e as Error).message).not.toContain("tok-");
    }
  });
});
