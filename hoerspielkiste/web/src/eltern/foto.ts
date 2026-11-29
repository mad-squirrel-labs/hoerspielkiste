/**
 * Fotos der Kinder vor dem Hochladen verkleinern (Handyfotos sind oft > 2 MB). Läuft komplett im
 * Browser; nichts verlässt das Heimnetz.
 */

/** Höchste Kantenlänge des hochgeladenen Fotos in Pixeln. */
export const FOTO_MAX_KANTE = 800;
/** Obergrenze des Servers (2 MB). */
export const FOTO_MAX_BYTES = 2 * 1024 * 1024;

/** Zielgröße unter Beibehaltung des Seitenverhältnisses; nie vergrößern. */
export function zielGroesse(breite: number, hoehe: number, maxKante = FOTO_MAX_KANTE): { breite: number; hoehe: number } {
  if (breite <= 0 || hoehe <= 0) return { breite: 0, hoehe: 0 };
  const faktor = Math.min(1, maxKante / Math.max(breite, hoehe));
  return { breite: Math.max(1, Math.round(breite * faktor)), hoehe: Math.max(1, Math.round(hoehe * faktor)) };
}

/** true, wenn der Dateityp hochgeladen werden darf (der Server prüft zusätzlich die Bytes). */
export function istErlaubterFotoTyp(typ: string): boolean {
  return typ === "image/jpeg" || typ === "image/png" || typ === "image/webp";
}

/**
 * Verkleinert ein Foto auf FOTO_MAX_KANTE als JPEG. Ohne Canvas-Unterstützung (z. B. sehr alte Browser)
 * wird die Datei unverändert genommen, sofern sie erlaubt und klein genug ist.
 */
export async function verkleinereFoto(datei: Blob): Promise<Blob> {
  const kannVerkleinern = typeof createImageBitmap === "function" && typeof document !== "undefined";
  if (kannVerkleinern) {
    try {
      const bild = await createImageBitmap(datei);
      const ziel = zielGroesse(bild.width, bild.height);
      const leinwand = document.createElement("canvas");
      leinwand.width = ziel.breite;
      leinwand.height = ziel.hoehe;
      const ctx = leinwand.getContext("2d");
      if (ctx) {
        ctx.drawImage(bild, 0, 0, ziel.breite, ziel.hoehe);
        bild.close?.();
        const blob = await new Promise<Blob | null>((ok) => leinwand.toBlob(ok, "image/jpeg", 0.85));
        if (blob) return blob;
      }
    } catch {
      // Fällt auf die Originaldatei zurück.
    }
  }
  if (!istErlaubterFotoTyp(datei.type)) throw new Error("Bitte ein Foto als JPEG, PNG oder WebP wählen.");
  if (datei.size > FOTO_MAX_BYTES) throw new Error("Das Foto ist zu groß (höchstens 2 MB).");
  return datei;
}
