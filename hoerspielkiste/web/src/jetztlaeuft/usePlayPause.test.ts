import { describe, expect, it } from "vitest";
import { zielErreicht, zielNachUmschalten } from "./usePlayPause";

describe("Play/Pause wartet auf den Lautsprecher", () => {
  it("Ziel: aus „spielt“ wird „pausiert“, sonst „spielt“", () => {
    expect(zielNachUmschalten("spielt")).toBe("pausiert");
    expect(zielNachUmschalten("pausiert")).toBe("spielt");
    expect(zielNachUmschalten("gestoppt")).toBe("spielt");
    expect(zielNachUmschalten(undefined)).toBe("spielt");
  });

  it("erreicht: Play erst bei „spielt“, Pause auch bei „gestoppt“ (MA stoppt nach langer Pause)", () => {
    expect(zielErreicht("spielt", "pausiert")).toBe(false);
    expect(zielErreicht("spielt", "gestoppt")).toBe(false);
    expect(zielErreicht("spielt", "spielt")).toBe(true);
    expect(zielErreicht("pausiert", "pausiert")).toBe(true);
    expect(zielErreicht("pausiert", "gestoppt")).toBe(true);
    expect(zielErreicht("pausiert", "spielt")).toBe(false);
  });
});
