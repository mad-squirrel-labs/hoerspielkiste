import { describe, expect, it } from "vitest";
import { bildUrlFuer, type MaElementErweitert } from "../../src/server/api/medien.ts";

const ID_A = "a".repeat(64);
const ID_B = "0123456789abcdef".repeat(4);

function element(teil: Partial<MaElementErweitert>): MaElementErweitert {
  return { item_id: "1", provider: "testquelle", name: "testfolge", media_type: "album", ...teil } as MaElementErweitert;
}

describe("bildUrlFuer (MA 2.10: /imageproxy/<proxy_id>)", () => {
  it("nutzt die proxy_id des Bildes, nie path oder eine URL", () => {
    const url = bildUrlFuer(element({ image: { type: "thumb", path: "https://cdn.example/x.jpg", provider: "testquelle", proxy_id: ID_A } }), 0);
    expect(url).toBe(`/api/kinder/0/bild?id=${ID_A}`);
    expect(url).not.toContain("cdn.example");
  });

  it("fällt auf metadata.images (thumb zuerst) und das Album-Bild zurück", () => {
    const ausListe = bildUrlFuer(
      element({ metadata: { images: [{ type: "fanart", proxy_id: ID_A }, { type: "thumb", proxy_id: ID_B }] } } as unknown as Partial<MaElementErweitert>),
      1,
    );
    expect(ausListe).toBe(`/api/kinder/1/bild?id=${ID_B}`);
    const ausAlbum = bildUrlFuer(element({ album: { image: { proxy_id: ID_A.toUpperCase() } } } as unknown as Partial<MaElementErweitert>), 0);
    expect(ausAlbum).toBe(`/api/kinder/0/bild?id=${ID_A}`);
  });

  it("ohne gültige proxy_id gibt es kein Bild (statt einer kaputten URL)", () => {
    expect(bildUrlFuer(element({ image: { path: "https://cdn.example/x.jpg", provider: "testquelle" } }), 0)).toBeUndefined();
    expect(bildUrlFuer(element({ image: { path: "x", proxy_id: "zu-kurz" } }), 0)).toBeUndefined();
    expect(bildUrlFuer(element({}), 0)).toBeUndefined();
  });
});
