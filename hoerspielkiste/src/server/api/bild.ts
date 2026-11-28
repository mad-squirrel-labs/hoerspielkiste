/**
 * Bildproxy: lädt Cover ausschließlich vom konfigurierten MA-Host (Protokoll, Host und Port aus ma_url)
 * und nur dessen /imageproxy. Der Token des Kindes wird serverseitig als
 * "Authorization: Bearer" angehängt (HTTP-Anmeldeweg von MA laut Anhang A.1) und erscheint nie in URL,
 * Header oder Body der Antwort an den Browser. Weitergereicht werden nur Bilddaten und Content-Type.
 */
import { ApiFehler } from "./fehler.ts";
import { MA_BILDPROXY_PFAD, maHttpBasis } from "./medien.ts";

export const MAX_BILD_BYTES = 5 * 1024 * 1024;
export const BILD_ZEITLIMIT_MS = 10_000;

/** Prüft die Ziel-URL gegen den MA-Host; liefert die normalisierte URL oder wirft 403/400. */
export function pruefeBildUrl(roh: unknown, maUrl: string): URL {
  if (typeof roh !== "string" || roh === "" || roh.length > 2048) {
    throw new ApiFehler(400, "UNGUELTIGE_ANFRAGE", "Dieses Bild kenne ich nicht.", "Bild-URL fehlt oder ist zu lang.");
  }
  let ziel: URL;
  try {
    ziel = new URL(roh);
  } catch {
    throw new ApiFehler(400, "UNGUELTIGE_ANFRAGE", "Dieses Bild kenne ich nicht.", "Bild-URL ist keine gültige URL.");
  }
  const basis = new URL(maHttpBasis(maUrl));
  const erlaubt =
    ziel.protocol === basis.protocol &&
    ziel.host === basis.host &&
    ziel.username === "" &&
    ziel.password === "" &&
    ziel.pathname === MA_BILDPROXY_PFAD;
  if (!erlaubt) {
    throw new ApiFehler(403, "VERBOTEN", "Dieses Bild darf ich nicht laden.", "Bild-URL zeigt nicht auf den Bildproxy des MA-Hosts.");
  }
  return ziel;
}

/** Lädt das Bild mit dem Token des Kindes und liefert eine bereinigte Response. */
export async function ladeBild(ziel: URL, token: string, holen: typeof fetch): Promise<Response> {
  let antwort: Response;
  try {
    antwort = await holen(ziel.toString(), {
      method: "GET",
      headers: { Authorization: `Bearer ${token}`, Accept: "image/*" },
      redirect: "manual",
      signal: AbortSignal.timeout(BILD_ZEITLIMIT_MS),
    });
  } catch (e) {
    throw new ApiFehler(503, "MA_NICHT_ERREICHBAR", "Music Assistant ist gerade nicht erreichbar.", `Bild konnte nicht geladen werden: ${e instanceof Error ? e.name : "Fehler"}`);
  }
  const typ = antwort.headers.get("content-type") ?? "";
  if (antwort.status !== 200 || !/^image\/[a-z0-9.+-]+/i.test(typ)) {
    throw new ApiFehler(502, "MA_FEHLER", "Das Bild konnte nicht geladen werden.", `MA-Bildproxy antwortete mit HTTP ${antwort.status} (${typ || "ohne Typ"}).`);
  }
  const daten = await antwort.arrayBuffer();
  if (daten.byteLength > MAX_BILD_BYTES) {
    throw new ApiFehler(502, "MA_FEHLER", "Das Bild ist zu groß.", `Bild größer als ${MAX_BILD_BYTES} Bytes.`);
  }
  return new Response(daten, {
    status: 200,
    headers: { "Content-Type": typ, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" },
  });
}
