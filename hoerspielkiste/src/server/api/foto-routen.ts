/**
 * Hochladen und Löschen der Kinderfotos (Elternbereich). Die Routen hängt eltern-routen.ts hinter den
 * PIN- und Herkunftsschutz; hier stehen nur die reinen Hilfen und der Ablauf.
 */
import type { Context } from "hono";
import type { FotoAntwort, KindId } from "../../shared/api-typen.ts";
import { FotoFehler, type FotoSpeicher } from "../fotos.ts";
import { ApiFehler } from "./fehler.ts";

/** Foto-URL für den Browser, mit Version gegen veraltete Caches. */
export function fotoUrlFuer(kind: KindId, version: number): string {
  return `/api/kinder/${kind}/foto?v=${version}`;
}

/** Kind-ID aus dem Pfad: nur 0 … anzahl-1, sonst undefined. */
export function kindAusPfad(roh: string | undefined, anzahl: number): KindId | undefined {
  if (roh === undefined || !/^\d{1,2}$/.test(roh)) return undefined;
  const id = Number(roh);
  return id < anzahl ? id : undefined;
}

const ERLAUBTE_TYPEN = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function fotoHochladen(c: Context, fotos: FotoSpeicher, anzahl: number): Promise<FotoAntwort> {
  const kind = kindAusPfad(c.req.param("kind"), anzahl);
  if (kind === undefined) throw new ApiFehler(404, "NICHT_GEFUNDEN", "Dieses Kind gibt es nicht.");
  const typ = (c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!ERLAUBTE_TYPEN.has(typ)) {
    throw new ApiFehler(400, "UNGUELTIGE_ANFRAGE", "Bitte ein Foto als JPEG, PNG oder WebP wählen.", `Content-Type ${typ || "fehlt"}.`);
  }
  const daten = new Uint8Array(await c.req.arrayBuffer());
  try {
    await fotos.speichere(kind, daten);
  } catch (e) {
    if (e instanceof FotoFehler) throw new ApiFehler(400, "UNGUELTIGE_ANFRAGE", e.message, `Foto abgelehnt: ${e.grund}.`);
    throw new ApiFehler(500, "INTERNER_FEHLER", "Das Foto konnte nicht gespeichert werden.", "Schreiben im Datenordner fehlgeschlagen.");
  }
  const v = await fotos.version(kind);
  return { kind, ...(v === undefined ? {} : { fotoUrl: fotoUrlFuer(kind, v) }) };
}

export async function fotoLoeschen(c: Context, fotos: FotoSpeicher, anzahl: number): Promise<FotoAntwort> {
  const kind = kindAusPfad(c.req.param("kind"), anzahl);
  if (kind === undefined) throw new ApiFehler(404, "NICHT_GEFUNDEN", "Dieses Kind gibt es nicht.");
  await fotos.loesche(kind);
  return { kind };
}
