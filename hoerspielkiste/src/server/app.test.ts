import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { erstelleApp } from "./app.ts";
import { APP_VERSION } from "./version.ts";

const fixture = fileURLToPath(new URL("../../tests/fixtures/web", import.meta.url));
// Heimnetz-Middleware: app.request() hat keinen Socket, daher Loopback-Absender simulieren.
const heimnetz = () => "127.0.0.1";
const app = erstelleApp({ webVerzeichnis: fixture, version: APP_VERSION, absender: heimnetz });

describe("Server-App", () => {
  it("GET /api/health liefert 200 mit status und version, ohne Geheimnisse", async () => {
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/application\/json/);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ status: "ok", version: APP_VERSION });
    expect(text).not.toMatch(/token|pin|player|provider/i);
  });

  it("unbekannte /api-Pfade liefern 404 als JSON", async () => {
    for (const pfad of ["/api/gibtsnicht", "/api", "/api/kinder/0/gibtsnicht"]) {
      const res = await app.request(pfad);
      expect(res.status).toBe(404);
      const body = (await res.json()) as { fehler: { code: string; nachricht: string } };
      expect(body.fehler.code).toBe("NICHT_GEFUNDEN");
      expect(body.fehler.nachricht).toMatch(/Schnittstelle/);
    }
    const post = await app.request("/api/gibtsnicht", { method: "POST" });
    expect(post.status).toBe(404);
  });

  it("GET / liefert index.html", async () => {
    const res = await app.request("/");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Fixture-Index");
  });

  it("liefert statische Dateien aus", async () => {
    const res = await app.request("/app.js");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("fixture");
  });

  it("Client-Routen fallen auf index.html zurück", async () => {
    const res = await app.request("/kind/1/suche");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Fixture-Index");
  });

  it("ohne Web-Build antwortet / mit 503 statt abzustürzen", async () => {
    const leer = erstelleApp({ webVerzeichnis: fileURLToPath(new URL("./gibtsnicht", import.meta.url)), version: "0.0.0", absender: heimnetz });
    const res = await leer.request("/");
    expect(res.status).toBe(503);
    expect((await leer.request("/api/health")).status).toBe(200);
  });
});
