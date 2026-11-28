import { describe, expect, it } from "vitest";
import { erzeugeMaskierer, maskiere, maskierenderLogger, maskiereText, PLATZHALTER } from "../../src/server/maskierung.ts";
import { fangLogger, findeGeheimnisse, GEHEIMNISSE, TEST_ADMIN_TOKEN, TEST_PIN, TEST_TOKEN_A } from "./mock-ma.ts";

describe("Maskierung", () => {
  it("ersetzt alle bekannten Geheimnisse in Texten", () => {
    const text = `a ${TEST_TOKEN_A} b ${TEST_ADMIN_TOKEN} c PIN ${TEST_PIN}`;
    const m = maskiereText(text, GEHEIMNISSE);
    expect(findeGeheimnisse([m])).toEqual([]);
    expect(m).toBe(`a ${PLATZHALTER} b ${PLATZHALTER} c PIN ${PLATZHALTER}`);
  });

  it("maskiert verschachtelte token/access_token-Felder und bekannte Werte in Objekten", () => {
    const roh = {
      command: "auth",
      args: { token: "irgendein-unbekannter-wert", nested: [{ access_token: "noch-einer" }] },
      info: `Token war ${TEST_TOKEN_A}`,
      pin: 1234,
      zahl: Number(TEST_PIN),
    };
    const m = maskiere(roh, GEHEIMNISSE) as Record<string, any>;
    expect(m.args.token).toBe(PLATZHALTER);
    expect(m.args.nested[0].access_token).toBe(PLATZHALTER);
    expect(m.info).toBe(`Token war ${PLATZHALTER}`);
    expect(m.pin).toBe(PLATZHALTER);
    expect(m.zahl).toBe(PLATZHALTER);
    expect(m.command).toBe("auth");
    expect(roh.args.token).toBe("irgendein-unbekannter-wert");
  });

  it("maskiert Fehlerobjekte", () => {
    const m = maskiere(new Error(`kaputt ${TEST_ADMIN_TOKEN}`), GEHEIMNISSE);
    expect(m).toBe(`Error: kaputt ${PLATZHALTER}`);
  });

  it("maskierender Logger lässt keine Geheimnisse durch", () => {
    const { logger, ausgaben } = fangLogger();
    const log = maskierenderLogger(logger, erzeugeMaskierer([...GEHEIMNISSE, undefined]));
    log.info("auth", { command: "auth", args: { token: TEST_TOKEN_A } });
    log.warn(`PIN ${TEST_PIN}`);
    log.error(new Error(TEST_ADMIN_TOKEN));
    log.debug([TEST_TOKEN_A]);
    expect(ausgaben).toHaveLength(4);
    expect(findeGeheimnisse(ausgaben)).toEqual([]);
  });

  it("Review-Befund: maskiert unbekannte Werte in URL-Query, key=value, JSON-Text und Bearer", () => {
    const texte = [
      "ws://ma-testhost:8095/ws?token=unbekannt-1&x=1",
      "http://ma-testhost/api?foo=1&access_token=unbekannt-2",
      "Fehler bei /login?pin=unbekannt-3",
      'Rohdaten {"command":"auth","args":{"token":"unbekannt-4"}}',
      "Authorization: Bearer unbekannt-5",
      "admin_pin: unbekannt-6",
    ];
    const m = texte.map((t) => maskiereText(t, []));
    expect(m.join("\n")).not.toMatch(/unbekannt-/);
    expect(m[0]).toBe(`ws://ma-testhost:8095/ws?token=${PLATZHALTER}&x=1`);
    expect(m[1]).toBe(`http://ma-testhost/api?foo=1&access_token=${PLATZHALTER}`);
    // Normale Wörter bleiben unverändert.
    expect(maskiereText("Token ungültig oder abgelaufen; Spin: 3", [])).toBe("Token ungültig oder abgelaufen; Spin: 3");
  });

  it("Review-Befund: maskiert URL-Query auch in verschachtelten Objekten, Fehlern und Logs", () => {
    const { logger, ausgaben } = fangLogger();
    const maskierer = erzeugeMaskierer(GEHEIMNISSE);
    const log = maskierenderLogger(logger, maskierer);
    log.warn({ ebene1: { ebene2: [{ url: "ws://ma-testhost/ws?token=unbekannt-7" }] } });
    log.error(new Error("fehlgeschlagen: ws://ma-testhost/ws?access_token=unbekannt-8"));
    expect(JSON.stringify(ausgaben)).not.toMatch(/unbekannt-/);
  });

  it("ignoriert leere Geheimnisse", () => {
    expect(maskiereText("abc", ["", "x"])).toBe("abc");
  });
});
