import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const einstieg = fileURLToPath(new URL("./index.ts", import.meta.url));
const fixture = fileURLToPath(new URL("../../tests/fixtures/web", import.meta.url));
const GEHEIM = "geheim-test-123";

interface Ergebnis {
  code: number | null;
  stdout: string;
  stderr: string;
}

function starte(umgebung: Record<string, string>, bisAusgabe?: RegExp): Promise<Ergebnis & { kill: () => void }> {
  return new Promise((resolve, reject) => {
    const kind = spawn(process.execPath, [einstieg], {
      env: { PATH: process.env.PATH ?? "", ...umgebung },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      kind.kill();
      reject(new Error(`Zeitüberschreitung. stdout: ${stdout} stderr: ${stderr}`));
    }, 15000);
    kind.stdout.on("data", (d: Buffer) => {
      stdout += d.toString();
      if (bisAusgabe && bisAusgabe.test(stdout)) {
        clearTimeout(timer);
        resolve({ code: null, stdout, stderr, kill: () => kind.kill() });
      }
    });
    kind.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
    kind.on("error", reject);
    kind.on("exit", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, kill: () => undefined });
    });
  });
}

describe("Serverstart", () => {
  let verzeichnis: string;
  beforeAll(async () => {
    verzeichnis = await mkdtemp(join(tmpdir(), "hoerspielkiste-start-"));
  });
  afterAll(async () => {
    await rm(verzeichnis, { recursive: true, force: true });
  });

  it("beendet sich bei ungültigen Optionen mit Exit-Code ≠ 0 und deutscher Meldung ohne Geheimnisse", async () => {
    const pfad = join(verzeichnis, "ungueltig.json");
    await writeFile(
      pfad,
      JSON.stringify({
        ma_url: "http://music-assistant.example:8095",
        kinder: [{ name: "Kind 1", farbe: "rot", ma_token: GEHEIM, player_id: "", provider_instance: "x" }],
        max_lautstaerke: 101,
        admin_pin: "geheim-pin-9876",
        ma_admin_token: "geheim-admin-456",
      }),
    );
    const e = await starte({ HOERSPIELKISTE_OPTIONS: pfad, PORT: "0" });
    expect(e.code).not.toBe(0);
    expect(e.code).not.toBeNull();
    expect(e.stderr).toMatch(/Die App-Optionen sind ungültig/);
    expect(e.stderr).toMatch(/kinder\[0\]\.farbe/);
    expect(e.stderr).toMatch(/kinder\[0\]\.player_id/);
    expect(e.stderr).toMatch(/max_lautstaerke/);
    for (const g of [GEHEIM, "geheim-pin-9876", "geheim-admin-456"]) {
      expect(e.stderr + e.stdout).not.toContain(g);
    }
  });

  it("beendet sich bei fehlender Datei mit Exit-Code ≠ 0", async () => {
    const e = await starte({ HOERSPIELKISTE_OPTIONS: join(verzeichnis, "fehlt.json"), PORT: "0" });
    expect(e.code).not.toBe(0);
    expect(e.stderr).toMatch(/Datei nicht gefunden/);
  });

  it("startet mit gültigen Optionen und beantwortet /api/health", async () => {
    const pfad = join(verzeichnis, "gueltig.json");
    await writeFile(
      pfad,
      JSON.stringify({
        ma_url: "http://music-assistant.example:8095",
        kinder: [
          { name: "Kind 1", farbe: "#3366CC", ma_token: GEHEIM, player_id: "player-test-1", provider_instance: "deezer--test-1" },
        ],
        max_lautstaerke: 60,
        admin_pin: "geheim-pin-9876",
      }),
    );
    const e = await starte(
      { HOERSPIELKISTE_OPTIONS: pfad, PORT: "0", HOERSPIELKISTE_WEB: fixture },
      /läuft auf Port (\d+)/,
    );
    try {
      const port = /läuft auf Port (\d+)/.exec(e.stdout)?.[1];
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      expect(res.status).toBe(200);
      expect(((await res.json()) as { status: string }).status).toBe("ok");
      expect(e.stdout).not.toContain(GEHEIM);
    } finally {
      e.kill();
    }
  });
});
