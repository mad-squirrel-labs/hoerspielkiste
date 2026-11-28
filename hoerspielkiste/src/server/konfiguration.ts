import { readFile } from "node:fs/promises";
import type { OeffentlichesKind } from "../shared/api-typen.ts";

/** Standardpfad der HA-App-Optionen. */
export const STANDARD_OPTIONS_PFAD = "/data/options.json";
/** Umgebungsvariable, mit der der Optionspfad überschrieben werden kann. */
export const OPTIONS_PFAD_VARIABLE = "HOERSPIELKISTE_OPTIONS";

export const NAME_MAX_LAENGE = 40;
const FARB_MUSTER = /^#[0-9A-Fa-f]{6}$/;
const ERLAUBTE_PROTOKOLLE = new Set(["http:", "https:", "ws:", "wss:"]);

export interface KindKonfiguration {
  readonly name: string;
  readonly farbe: string;
  readonly maToken: string;
  readonly playerId: string;
  readonly providerInstance: string;
}

export interface Konfiguration {
  readonly maUrl: string;
  readonly kinder: readonly KindKonfiguration[];
  readonly maxLautstaerke: number;
  /** Pflicht (ab 0.3.0): schützt den Elternbereich. */
  readonly adminPin: string;
  readonly maAdminToken: string | undefined;
}

/**
 * Fehler beim Lesen oder Prüfen der Optionen.
 * Die Meldungen nennen nur Optionspfad und Grund, niemals Optionswerte.
 */
export class KonfigurationsFehler extends Error {
  readonly fehler: readonly string[];

  constructor(fehler: readonly string[]) {
    const liste = fehler.map((f) => `  - ${f}`).join("\n");
    super(`Die App-Optionen sind ungültig (${fehler.length} Fehler):\n${liste}`);
    this.name = "KonfigurationsFehler";
    this.fehler = Object.freeze([...fehler]);
  }
}

type Roh = Record<string, unknown>;

function istObjekt(wert: unknown): wert is Roh {
  return typeof wert === "object" && wert !== null && !Array.isArray(wert);
}

function nichtLeererString(wert: unknown): wert is string {
  return typeof wert === "string" && wert.trim().length > 0;
}

function pruefeMaUrl(wert: unknown, fehler: string[]): string | undefined {
  if (wert === undefined || wert === null || wert === "") {
    fehler.push("ma_url: fehlt (Adresse von Music Assistant, z. B. http://<PI-IP>:8095)");
    return undefined;
  }
  if (typeof wert !== "string") {
    fehler.push("ma_url: muss eine Zeichenkette sein");
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(wert.trim());
  } catch {
    fehler.push("ma_url: ist keine gültige URL");
    return undefined;
  }
  if (!ERLAUBTE_PROTOKOLLE.has(url.protocol)) {
    fehler.push("ma_url: muss mit http://, https://, ws:// oder wss:// beginnen");
    return undefined;
  }
  if (url.username || url.password) {
    fehler.push("ma_url: darf keine Zugangsdaten enthalten");
    return undefined;
  }
  return wert.trim();
}

function pruefePflichtText(kind: Roh, feld: string, pfad: string, fehler: string[]): string | undefined {
  const wert = kind[feld];
  if (wert === undefined || wert === null) {
    fehler.push(`${pfad}.${feld}: fehlt`);
    return undefined;
  }
  if (typeof wert !== "string") {
    fehler.push(`${pfad}.${feld}: muss eine Zeichenkette sein`);
    return undefined;
  }
  if (!nichtLeererString(wert)) {
    fehler.push(`${pfad}.${feld}: darf nicht leer sein`);
    return undefined;
  }
  return wert.trim();
}

function pruefeKind(roh: unknown, index: number, fehler: string[]): KindKonfiguration | undefined {
  const pfad = `kinder[${index}]`;
  if (!istObjekt(roh)) {
    fehler.push(`${pfad}: muss ein Eintrag mit name, farbe, ma_token, player_id und provider_instance sein`);
    return undefined;
  }
  const name = pruefePflichtText(roh, "name", pfad, fehler);
  if (name !== undefined && name.length > NAME_MAX_LAENGE) {
    fehler.push(`${pfad}.name: ist zu lang (höchstens ${NAME_MAX_LAENGE} Zeichen)`);
  }

  let farbe: string | undefined;
  if (roh.farbe === undefined || roh.farbe === null) {
    fehler.push(`${pfad}.farbe: fehlt`);
  } else if (typeof roh.farbe !== "string" || !FARB_MUSTER.test(roh.farbe.trim())) {
    fehler.push(`${pfad}.farbe: muss eine Farbe im Format #RRGGBB sein (z. B. #3366CC)`);
  } else {
    farbe = roh.farbe.trim().toUpperCase();
  }

  const maToken = pruefePflichtText(roh, "ma_token", pfad, fehler);
  const playerId = pruefePflichtText(roh, "player_id", pfad, fehler);
  const providerInstance = pruefePflichtText(roh, "provider_instance", pfad, fehler);

  if (
    name === undefined ||
    name.length > NAME_MAX_LAENGE ||
    farbe === undefined ||
    maToken === undefined ||
    playerId === undefined ||
    providerInstance === undefined
  ) {
    return undefined;
  }
  return Object.freeze({ name, farbe, maToken, playerId, providerInstance });
}

function pruefeKinder(wert: unknown, fehler: string[]): KindKonfiguration[] | undefined {
  if (wert === undefined || wert === null) {
    fehler.push("kinder: fehlt (mindestens ein Kind eintragen)");
    return undefined;
  }
  if (!Array.isArray(wert)) {
    fehler.push("kinder: muss eine Liste sein");
    return undefined;
  }
  if (wert.length === 0) {
    fehler.push("kinder: ist leer (mindestens ein Kind eintragen)");
    return undefined;
  }

  const kinder = wert.map((k, i) => pruefeKind(k, i, fehler));

  // Eindeutigkeit (AK7): name, player_id und provider_instance.
  const eindeutig = (feld: "name" | "player_id" | "provider_instance", schluessel: (k: Roh) => string | undefined) => {
    const gesehen = new Map<string, number>();
    wert.forEach((k: unknown, i) => {
      if (!istObjekt(k)) return;
      const s = schluessel(k);
      if (s === undefined) return;
      const frueher = gesehen.get(s);
      if (frueher !== undefined) {
        fehler.push(`kinder[${i}].${feld}: ist doppelt (gleich wie kinder[${frueher}].${feld}); muss eindeutig sein`);
      } else {
        gesehen.set(s, i);
      }
    });
  };
  eindeutig("name", (k) => (nichtLeererString(k.name) ? k.name.trim().toLocaleLowerCase("de") : undefined));
  eindeutig("player_id", (k) => (nichtLeererString(k.player_id) ? k.player_id.trim() : undefined));
  eindeutig("provider_instance", (k) =>
    nichtLeererString(k.provider_instance) ? k.provider_instance.trim() : undefined,
  );

  if (kinder.some((k) => k === undefined)) return undefined;
  return kinder as KindKonfiguration[];
}

function pruefeMaxLautstaerke(wert: unknown, fehler: string[]): number | undefined {
  if (wert === undefined || wert === null) {
    fehler.push("max_lautstaerke: fehlt (ganze Zahl von 0 bis 100)");
    return undefined;
  }
  if (typeof wert !== "number" || !Number.isInteger(wert) || wert < 0 || wert > 100) {
    fehler.push("max_lautstaerke: muss eine ganze Zahl von 0 bis 100 sein");
    return undefined;
  }
  return wert;
}

function pruefeOptionalesGeheimnis(wert: unknown, feld: string, fehler: string[]): string | undefined {
  if (wert === undefined || wert === null || wert === "") return undefined;
  if (typeof wert !== "string") {
    fehler.push(`${feld}: muss eine Zeichenkette sein`);
    return undefined;
  }
  if (wert.trim() === "") {
    fehler.push(`${feld}: darf nicht nur aus Leerzeichen bestehen (leer lassen, wenn nicht genutzt)`);
    return undefined;
  }
  return wert;
}

/** Mindest- und Höchstlänge der Eltern-PIN. */
export const PIN_MIN_LAENGE = 4;
export const PIN_MAX_LAENGE = 64;

/**
 * admin_pin ist Pflicht: Ohne PIN wären Not-Stopp, Diagnose und Abgleich vom Kinder-Tablet aus
 * erreichbar. Meldungen nennen nie den Wert.
 */
function pruefePin(wert: unknown, fehler: string[]): string | undefined {
  if (wert === undefined || wert === null || wert === "") {
    fehler.push(`admin_pin: fehlt – bitte in den App-Optionen eine PIN mit ${PIN_MIN_LAENGE} bis ${PIN_MAX_LAENGE} Zeichen setzen (schützt den Elternbereich)`);
    return undefined;
  }
  if (typeof wert !== "string") {
    fehler.push("admin_pin: muss eine Zeichenkette sein");
    return undefined;
  }
  if (wert.trim().length < PIN_MIN_LAENGE || wert.length > PIN_MAX_LAENGE) {
    fehler.push(`admin_pin: muss ${PIN_MIN_LAENGE} bis ${PIN_MAX_LAENGE} Zeichen lang sein (ohne Leerzeichen am Rand)`);
    return undefined;
  }
  return wert;
}

/**
 * Reine Prüffunktion: validiert die Rohoptionen und liefert ein unveränderliches, typisiertes Objekt.
 * Sammelt alle Fehler und wirft sie gemeinsam als KonfigurationsFehler.
 */
export function pruefeKonfiguration(roh: unknown): Konfiguration {
  if (!istObjekt(roh)) {
    throw new KonfigurationsFehler(["(Wurzel): die Optionen müssen ein JSON-Objekt sein"]);
  }
  const fehler: string[] = [];
  const maUrl = pruefeMaUrl(roh.ma_url, fehler);
  const kinder = pruefeKinder(roh.kinder, fehler);
  const maxLautstaerke = pruefeMaxLautstaerke(roh.max_lautstaerke, fehler);
  const adminPin = pruefePin(roh.admin_pin, fehler);
  const maAdminToken = pruefeOptionalesGeheimnis(roh.ma_admin_token, "ma_admin_token", fehler);

  if (fehler.length > 0 || maUrl === undefined || kinder === undefined || maxLautstaerke === undefined || adminPin === undefined) {
    throw new KonfigurationsFehler(fehler);
  }
  return Object.freeze({
    maUrl,
    kinder: Object.freeze([...kinder]),
    maxLautstaerke,
    adminPin,
    maAdminToken,
  });
}

/** Ermittelt den Optionspfad: Umgebungsvariable HOERSPIELKISTE_OPTIONS oder /data/options.json. */
export function optionsPfad(umgebung: NodeJS.ProcessEnv = process.env): string {
  const wert = umgebung[OPTIONS_PFAD_VARIABLE];
  return wert !== undefined && wert.trim() !== "" ? wert : STANDARD_OPTIONS_PFAD;
}

/** Dateilader: liest, parst und prüft die Optionen. */
export async function ladeKonfiguration(pfad: string = optionsPfad()): Promise<Konfiguration> {
  let text: string;
  try {
    text = await readFile(pfad, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    const grund =
      code === "ENOENT"
        ? "Datei nicht gefunden"
        : code === "EACCES"
          ? "keine Leseberechtigung"
          : "Datei konnte nicht gelesen werden";
    throw new KonfigurationsFehler([`(Datei ${pfad}): ${grund}`]);
  }
  let roh: unknown;
  try {
    roh = JSON.parse(text);
  } catch {
    // Bewusst ohne die Original-Meldung von JSON.parse: sie kann Ausschnitte des Inhalts enthalten.
    throw new KonfigurationsFehler([`(Datei ${pfad}): ist kein gültiges JSON`]);
  }
  return pruefeKonfiguration(roh);
}

/** Browsertaugliche Kinderliste: nur id, name und farbe. */
export function oeffentlicheKinder(konfiguration: Konfiguration): OeffentlichesKind[] {
  return konfiguration.kinder.map((k, id) => ({ id, name: k.name, farbe: k.farbe }));
}
