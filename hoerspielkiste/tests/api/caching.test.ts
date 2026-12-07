import { describe, expect, it } from "vitest";
import { aufbau } from "./hilfen.js";

describe("Caching der Oberfläche", () => {
  it("Startseite und SPA-Routen werden bei jedem Laden neu geprüft", async () => {
    const { app } = await aufbau();
    for (const pfad of ["/", "/index.html", "/kind/1", "/app.js"]) {
      const res = await app.request(pfad);
      expect(res.status, pfad).toBe(200);
      expect(res.headers.get("Cache-Control"), pfad).toBe("no-cache");
    }
  });

  it("Dateien mit Hash unter /assets/ dürfen dauerhaft im Cache bleiben", async () => {
    const { app } = await aufbau();
    const res = await app.request("/assets/app-3f2a9c.js");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
  });

  it("API-Antworten bekommen keinen Oberflächen-Cache-Header", async () => {
    const { app } = await aufbau();
    const res = await app.request("/api/health");
    expect(res.headers.get("Cache-Control")).not.toBe("public, max-age=31536000, immutable");
  });
});
