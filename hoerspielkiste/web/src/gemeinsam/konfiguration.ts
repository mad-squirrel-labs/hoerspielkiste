import type { KonfigurationAntwort, OeffentlichesKind } from "../../../src/shared/api-typen";
import { istObjekt } from "./api/logik";
import { istHexFarbe } from "../start/logik";

/** Nur Foto-URLs der eigenen App (relativ, eigener Endpunkt). */
export const FOTO_URL = /^\/api\/kinder\/\d{1,2}\/foto(\?v=\d{1,16})?$/;

function istKind(k: unknown): k is OeffentlichesKind {
  return istObjekt(k) && Number.isInteger(k.id) && (k.id as number) >= 0 && typeof k.name === "string" && k.name.trim() !== "" && istHexFarbe(k.farbe);
}

/** Prüft die Server-Konfiguration; ungültige Kinder werden verworfen, fehlende Fähigkeiten gelten als „nicht verfügbar“. */
export function pruefeKonfiguration(roh: KonfigurationAntwort): KonfigurationAntwort {
  const r = roh as unknown as Record<string, unknown>;
  const kinder = Array.isArray(r.kinder)
    ? r.kinder.filter(istKind).map((k): OeffentlichesKind => {
        const basis = { id: k.id, name: k.name, farbe: k.farbe };
        return typeof k.fotoUrl === "string" && FOTO_URL.test(k.fotoUrl) ? { ...basis, fotoUrl: k.fotoUrl } : basis;
      })
    : [];
  const max = typeof r.maxLautstaerke === "number" && Number.isFinite(r.maxLautstaerke) ? Math.max(0, Math.min(100, Math.floor(r.maxLautstaerke))) : 0;
  return {
    kinder,
    maxLautstaerke: max,
    favoritenSchreibenVerfuegbar: r.favoritenSchreibenVerfuegbar === true,
    abgleichVerfuegbar: r.abgleichVerfuegbar === true,
    ...(typeof r.abgleichHinweis === "string" ? { abgleichHinweis: r.abgleichHinweis } : {}),
  };
}
