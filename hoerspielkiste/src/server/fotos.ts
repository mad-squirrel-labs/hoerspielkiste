/**
 * Fotos der Kinder für Startbildschirm und Kopfzeile. Sie werden im Elternbereich hochgeladen und
 * ausschließlich lokal gespeichert (Standard /data/fotos, im HA-Backup enthalten) – nie im Repository,
 * keine externen Abrufe. Der Typ wird an den ersten Bytes erkannt, nicht am Dateinamen.
 */
import { mkdir, readFile, rm, stat, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import type { KindId } from "../shared/api-typen.ts";

/** Höchstgröße eines Fotos (die Oberfläche verkleinert vorher auf ca. 800 px). */
export const MAX_FOTO_BYTES = 2 * 1024 * 1024;

export type FotoTyp = "image/jpeg" | "image/png" | "image/webp";

/** Erkennt JPEG, PNG und WebP an den Magic Bytes; alles andere → undefined. */
export function erkenneFotoTyp(daten: Uint8Array): FotoTyp | undefined {
  if (daten.length >= 3 && daten[0] === 0xff && daten[1] === 0xd8 && daten[2] === 0xff) return "image/jpeg";
  if (
    daten.length >= 8 &&
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => daten[i] === b)
  ) {
    return "image/png";
  }
  if (
    daten.length >= 12 &&
    String.fromCharCode(...daten.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...daten.subarray(8, 12)) === "WEBP"
  ) {
    return "image/webp";
  }
  return undefined;
}

export interface GespeichertesFoto {
  daten: Uint8Array;
  typ: FotoTyp;
}

export class FotoFehler extends Error {
  readonly grund: "zu-gross" | "kein-bild" | "leer";

  constructor(grund: "zu-gross" | "kein-bild" | "leer", message: string) {
    super(message);
    this.name = "FotoFehler";
    this.grund = grund;
  }
}

export class FotoSpeicher {
  private readonly verzeichnis: string;

  constructor(verzeichnis: string) {
    this.verzeichnis = verzeichnis;
  }

  private pfad(kind: KindId): string {
    return join(this.verzeichnis, `kind-${kind}.bild`);
  }

  /** Version für Cache-Busting (Änderungszeit in ms) oder undefined ohne Foto. */
  async version(kind: KindId): Promise<number | undefined> {
    try {
      return Math.floor((await stat(this.pfad(kind))).mtimeMs);
    } catch {
      return undefined;
    }
  }

  async lese(kind: KindId): Promise<GespeichertesFoto | undefined> {
    let daten: Uint8Array;
    try {
      daten = new Uint8Array(await readFile(this.pfad(kind)));
    } catch {
      return undefined;
    }
    const typ = erkenneFotoTyp(daten);
    return typ ? { daten, typ } : undefined;
  }

  /** Prüft und speichert atomar (erst temporäre Datei, dann umbenennen). */
  async speichere(kind: KindId, daten: Uint8Array): Promise<FotoTyp> {
    if (daten.length === 0) throw new FotoFehler("leer", "Es wurde kein Foto gesendet.");
    if (daten.length > MAX_FOTO_BYTES) throw new FotoFehler("zu-gross", "Das Foto ist zu groß (höchstens 2 MB).");
    const typ = erkenneFotoTyp(daten);
    if (!typ) throw new FotoFehler("kein-bild", "Bitte ein Foto als JPEG, PNG oder WebP wählen.");
    await mkdir(this.verzeichnis, { recursive: true });
    const ziel = this.pfad(kind);
    const temp = `${ziel}.neu`;
    await writeFile(temp, daten);
    await rename(temp, ziel);
    return typ;
  }

  async loesche(kind: KindId): Promise<void> {
    await rm(this.pfad(kind), { force: true });
  }
}

/** Speicherort: HOERSPIELKISTE_DATEN (Tests) oder /data (HA-App), jeweils Unterordner fotos. */
export function fotoVerzeichnis(umgebung: NodeJS.ProcessEnv = process.env): string {
  const basis = umgebung.HOERSPIELKISTE_DATEN && umgebung.HOERSPIELKISTE_DATEN !== "" ? umgebung.HOERSPIELKISTE_DATEN : "/data";
  return join(basis, "fotos");
}
