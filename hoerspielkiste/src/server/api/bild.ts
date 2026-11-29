/**
 * Bildproxy: lädt Cover ausschließlich vom konfigurierten MA-Host (Protokoll, Host und Port aus ma_url)
 * und nur dessen /imageproxy/<proxy_id>. Der Browser übergibt nur die proxy_id, nie eine URL. Der Token des Kindes wird serverseitig als
 * "Authorization: Bearer" angehängt (HTTP-Anmeldeweg von MA laut Anhang A.1) und erscheint nie in URL,
 * Header oder Body der Antwort an den Browser. Weitergereicht werden nur Bilddaten und Content-Type.
 */
import { ApiFehler } from "./fehler.ts";
import { BILD_GROESSE, BILD_ID_MUSTER, MA_BILDPROXY_PFAD, maHttpBasis } from "./medien.ts";

export const MAX_BILD_BYTES = 5 * 1024 * 1024;
export const BILD_ZEITLIMIT_MS = 10_000;

/** Prüft die proxy_id und baut die Ziel-URL auf dem MA-Host; wirft 400 bei ungültiger id. */
export function bildZielAusId(roh: unknown, maUrl: string): URL {
  const id = typeof roh === "string" ? roh.toLowerCase() : "";
  if (!BILD_ID_MUSTER.test(id)) {
    throw new ApiFehler(400, "UNGUELTIGE_ANFRAGE", "Dieses Bild kenne ich nicht.", "Bild-id fehlt oder ist keine proxy_id (64 Hex-Zeichen).");
  }
  const ziel = new URL(`${MA_BILDPROXY_PFAD}/${id}`, maHttpBasis(maUrl));
  ziel.searchParams.set("size", String(BILD_GROESSE));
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
