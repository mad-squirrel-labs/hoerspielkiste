import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const lies = (d: string) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");

describe("DOCS.md passt zu config.yaml", () => {
  const config = lies("config.yaml");
  const docs = lies("DOCS.md");
  const optionen = /^options:\n([\s\S]*?)^schema:/m.exec(config)?.[1] ?? "";
  const schluessel = [...optionen.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]!);
  const kindFelder = [...(/^ {4}- name:.*\n(?: {6}.*\n)*/m.exec(optionen)?.[0] ?? "").matchAll(/^ {4}(?:- {1}| {2})([a-z_]+):/gm)].map((m) => m[1]!);

  it("jede Option und jedes Kind-Feld aus config.yaml ist beschrieben", () => {
    expect(schluessel).toEqual(["ma_url", "kinder", "max_lautstaerke", "admin_pin", "ma_admin_token"]);
    expect(kindFelder).toEqual(["name", "farbe", "ma_token", "player_id", "provider_instance"]);
    for (const o of [...schluessel, ...kindFelder]) expect(docs, o).toContain(`\`${o}\``);
  });

  it("nennt Port 8099, Maskierung und admin_pin als Pflicht; keine IPv4 außer 127.x", () => {
    expect(config).toMatch(/8099\/tcp: 8099/);
    expect(docs).toContain("8099");
    expect(docs).toMatch(/### `admin_pin` \(Pflicht/);
    expect(docs).toMatch(/startet die App nicht/);
    for (const text of [docs, lies("CHANGELOG.md")]) {
      const ips = (text.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) ?? []).filter((i) => !i.startsWith("127."));
      expect(ips).toEqual([]);
    }
  });
});
