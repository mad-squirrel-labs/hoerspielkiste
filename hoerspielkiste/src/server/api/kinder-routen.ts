/**
 * Kinder-Endpunkte unter /api/kinder/:kind/… (Vertrag: src/shared/api-typen.ts).
 * Der Browser sendet nur Kind, Aktion und ggf. URI/Wert. Kind → Token/Player/Instanz löst der Server auf.
 * Fehlerantworten enthalten hier NIE ein detail-Feld.
 */
import type { Context, Hono } from "hono";
import type {
  AbspielenAntwort,
  BibliothekAntwort,
  FolgenAntwort,
  LautstaerkeAntwort,
  MedienEintrag,
  SteuerAktion,
  SteuerungAntwort,
  SucheAntwort,
  ZuletztAntwort,
} from "../../shared/api-typen.ts";
import { ENDPUNKTE } from "../../shared/api-typen.ts";
import { filtereBibliothek, istInBibliothek } from "../../shared/ma-zugehoerigkeit.ts";
import { MA_BEFEHLE } from "../ma/befehle.ts";
import { MaBefehlsFehler } from "../ma/fehler.ts";
import type { MaMedienElement } from "../ma/typen.ts";
import { maskiereTyptreu, type Logger, type Maskierer } from "../maskierung.ts";
import { ladeBild, pruefeBildUrl } from "./bild.ts";
import { alsAntwort, ApiFehler, bildeFehlerAb, TEXTE } from "./fehler.ts";
import { begrenzeLautstaerke } from "./jetzt-laeuft.ts";
import type { KindDienst } from "./kind-dienst.ts";
import { sseAntwort, type LiveHub } from "./live.ts";
import { gruppiereSuche, kindUri, leseReihenfolge, sortiereFolgen, type MaElementErweitert } from "./medien.ts";

export interface KinderRoutenOptionen {
  dienste: readonly KindDienst[];
  hub: LiveHub;
  maUrl: string;
  maskierer: Maskierer;
  logger: Logger;
  holen: typeof fetch;
  jetzt: () => number;
  favoritenSchreibenVerfuegbar: boolean;
}

export const MAX_SUCHBEGRIFF = 100;
/** Vom Server bzw. als Datum gelieferte Felder, die nicht textmaskiert werden (sonst würde z. B. PIN "2024" ein Datum zerstören). */
const ANTWORT_ZEITFELDER: ReadonlySet<string> = new Set(["stand", "erscheinungsdatum"]);
export const FAVORIT_NICHT_VERFUEGBAR =
  "Herzen setzen geht hier noch nicht: Es ist noch nicht geprüft, dass Music Assistant den Favoriten im richtigen Kinderprofil speichert.";

const SUCH_TYPEN = ["album", "audiobook", "artist", "track"] as const;
const PLAYER_FELDER = ["player", "player_id", "playerId"];
const QUEUE_FELDER = ["queue", "queue_id", "queueId"];

/** Pfad relativ zu /api/kinder/:kind. */
function teilpfad(name: keyof typeof ENDPUNKTE): string {
  return ENDPUNKTE[name].pfad;
}

async function leseKoerper(c: Context): Promise<Record<string, unknown>> {
  let roh: unknown;
  try {
    roh = await c.req.json();
  } catch {
    throw new ApiFehler(400, "UNGUELTIGE_ANFRAGE", TEXTE.ungueltig, "Der Anfragekörper ist kein gültiges JSON.");
  }
  if (typeof roh !== "object" || roh === null || Array.isArray(roh)) {
    throw new ApiFehler(400, "UNGUELTIGE_ANFRAGE", TEXTE.ungueltig, "Der Anfragekörper muss ein JSON-Objekt sein.");
  }
  return roh as Record<string, unknown>;
}

/**
 * Mitgesendete Player-/Queue-Angaben (die der Vertrag nicht vorsieht) werden serverseitig geprüft:
 * ungleich player_id des Kindes (auch als Queue-ID) → 403, ohne MA-Befehl.
 */
function pruefeFremdeIds(d: KindDienst, werte: Record<string, unknown>): void {
  for (const f of PLAYER_FELDER) {
    if (f in werte && werte[f] !== d.playerId) {
      throw new ApiFehler(403, "VERBOTEN", TEXTE.verboten(d.name), "Mitgesendeter Player gehört nicht zu diesem Kind.");
    }
  }
  for (const f of QUEUE_FELDER) {
    if (f in werte && !d.istEigeneQueue(werte[f])) {
      throw new ApiFehler(403, "VERBOTEN", TEXTE.verboten(d.name), "Mitgesendete Queue gehört nicht zu diesem Kind.");
    }
  }
}

export function registriereKinderRouten(app: Hono, o: KinderRoutenOptionen): void {
  const { dienste, maskierer, logger } = o;

  /** Kind auflösen: unbekannt → 404 mit deutscher Meldung, bevor irgendetwas an MA geht. */
  const dienstAus = (c: Context): KindDienst => {
    const roh = c.req.param("kind");
    const id = typeof roh === "string" && /^\d{1,3}$/.test(roh) ? Number(roh) : -1;
    const d = dienste.find((x) => x.kindId === id);
    if (!d) throw new ApiFehler(404, "NICHT_GEFUNDEN", TEXTE.unbekanntesKind, "Unbekannte Kind-ID.");
    return d;
  };

  const behandle =
    (fn: (c: Context, d: KindDienst) => Promise<Response>) =>
    async (c: Context): Promise<Response> => {
      let d: KindDienst | undefined;
      try {
        d = dienstAus(c);
        pruefeFremdeIds(d, c.req.query());
        return await fn(c, d);
      } catch (e) {
        const f = bildeFehlerAb(e, d?.name ?? "diesem Kind", maskierer);
        if (f.status >= 500) logger.warn(`[API] ${c.req.method} ${c.req.path} → ${f.code}:`, f.detail ?? "");
        else logger.info(`[API] ${c.req.method} ${c.req.path} → ${f.code}`);
        return c.json(alsAntwort(f, false), f.status);
      }
    };

  const umwandeln = (d: KindDienst) => (e: MaMedienElement) => d.eintrag(e as MaElementErweitert);

  /**
   * Einträge, deren (an den Browser gehende) URI ein Geheimnis enthält, werden ausgelassen und protokolliert:
   * Eine maskierte URI wäre nicht abspielbar, eine unmaskierte gäbe das Geheimnis preis.
   */
  const ohneGeheimnisUri = (liste: MedienEintrag[]): MedienEintrag[] =>
    liste.filter((e) => {
      const frei = maskierer(e.uri) === e.uri;
      if (!frei) logger.warn("[API] Medieneintrag ausgelassen: URI enthält ein Geheimnis.");
      return frei;
    });

  /** Erfolgsantworten laufen wie SSE-Ereignisse durch die typtreue Maskierung (Titel, Untertitel, Bild-URLs …). */
  const sicher = <T>(c: Context, antwort: T) => c.json(maskiereTyptreu(maskierer, antwort, ANTWORT_ZEITFELDER));

  app.get(
    teilpfad("bibliothek"),
    behandle(async (c, d) => {
      const b = d.client.bibliothek;
      const [interpreten, alben, hoerbuecher] = await Promise.all([b.interpreten(), b.alben(), b.hoerbuecher()]);
      const antwort: BibliothekAntwort = {
        kind: d.kindId,
        eintraege: ohneGeheimnisUri([...interpreten, ...alben, ...hoerbuecher].map(umwandeln(d))),
        favoritenSchreibenVerfuegbar: o.favoritenSchreibenVerfuegbar,
      };
      return sicher(c, antwort);
    }),
  );

  app.get(
    teilpfad("zuletzt"),
    behandle(async (c, d) => {
      const roh = await d.client.bibliothek.zuletztGespielt(20, ["album", "audiobook"]);
      const ergebnis: MaMedienElement[] = [];
      const gesehen = new Set<string>();
      for (const e of roh) {
        if (!e || typeof e.uri !== "string" || gesehen.has(e.uri)) continue;
        gesehen.add(e.uri);
        if (Array.isArray(e.provider_mappings) && e.provider_mappings.length > 0) {
          if (istInBibliothek(e, d.instanz)) ergebnis.push(e);
          continue;
        }
        // Verlaufseinträge ohne provider_mappings: vollständiges Element mit dem Token des Kindes nachladen.
        // Nur "MA kennt das Element nicht" wird übersprungen (und protokolliert); Verbindungs-, Zeit- und
        // Zugriffsfehler werden nicht verschluckt, sondern als kindgerechte Meldung beantwortet.
        let voll: MaMedienElement | null;
        try {
          voll = await d.client.anfrager.sende<MaMedienElement | null>(MA_BEFEHLE.elementPerUri, { uri: e.uri });
        } catch (fehler) {
          if (!(fehler instanceof MaBefehlsFehler)) throw fehler;
          logger.info(`[API] Zuletzt gehört: Eintrag für Kind ${d.kindId + 1} übersprungen:`, bildeFehlerAb(fehler, d.name, maskierer).detail ?? "");
          continue;
        }
        if (voll && filtereBibliothek([voll], d.instanz).length === 1) ergebnis.push(voll);
      }
      const antwort: ZuletztAntwort = { kind: d.kindId, eintraege: ohneGeheimnisUri(ergebnis.map(umwandeln(d))) };
      return sicher(c, antwort);
    }),
  );

  app.get(
    teilpfad("suche"),
    behandle(async (c, d) => {
      const q = (c.req.query("q") ?? "").trim();
      if (q.length > MAX_SUCHBEGRIFF) {
        throw new ApiFehler(400, "UNGUELTIGE_ANFRAGE", "Das Suchwort ist zu lang.", `Suchbegriff länger als ${MAX_SUCHBEGRIFF} Zeichen.`);
      }
      if (q === "") {
        const leer: SucheAntwort = { kind: d.kindId, alben: [], reihen: [], titel: [] };
        return c.json(leer);
      }
      // KindSuche ruft music/search immer mit providers=[Instanz des Kindes] auf und filtert nach.
      const roh = await d.client.suche.suche(q, { mediaTypes: [...SUCH_TYPEN], limit: 25 });
      const gruppen = gruppiereSuche(roh, umwandeln(d));
      const antwort: SucheAntwort = {
        kind: d.kindId,
        alben: ohneGeheimnisUri(gruppen.alben),
        reihen: ohneGeheimnisUri(gruppen.reihen),
        titel: ohneGeheimnisUri(gruppen.titel),
      };
      return sicher(c, antwort);
    }),
  );

  app.get(
    teilpfad("folgen"),
    behandle(async (c, d) => {
      const reihenfolge = leseReihenfolge(c.req.query("reihenfolge"));
      if (reihenfolge === null) {
        throw new ApiFehler(400, "UNGUELTIGE_ANFRAGE", TEXTE.ungueltig, "reihenfolge muss 'neueste' oder 'aelteste' sein.");
      }
      const { element, mapping } = await d.pruefeUri(c.req.query("uri"));
      const reihe = d.eintrag(element as MaElementErweitert);
      let roh: MaElementErweitert[];
      if (element.media_type === "artist") {
        roh = (await d.client.bibliothek.albenEinesInterpreten(String(mapping.item_id), d.instanz)) as MaElementErweitert[];
      } else if (element.media_type === "album" || element.media_type === "audiobook") {
        roh = [element as MaElementErweitert];
      } else {
        throw new ApiFehler(400, "UNGUELTIGE_ANFRAGE", "Hier gibt es keine Folgen.", `Folgen gibt es nur für Reihen, nicht für ${element.media_type}.`);
      }
      const mitJahr = roh.map((e) => ({ ...d.eintrag(e), ...(typeof e.year === "number" ? { jahr: e.year } : {}) }));
      const folgen: MedienEintrag[] = sortiereFolgen(mitJahr, reihenfolge).map(({ jahr: _jahr, ...rest }) => rest);
      const antwort: FolgenAntwort = { kind: d.kindId, reihe, reihenfolge, folgen: ohneGeheimnisUri(folgen) };
      return sicher(c, antwort);
    }),
  );

  app.post(
    teilpfad("abspielen"),
    behandle(async (c, d) => {
      const body = await leseKoerper(c);
      pruefeFremdeIds(d, body);
      const { element, mapping } = await d.pruefeUri(body.uri);
      if (element.media_type === "artist") {
        throw new ApiFehler(400, "UNGUELTIGE_ANFRAGE", "Bitte eine Folge auswählen.", "Eine Reihe/ein Interpret kann nicht direkt abgespielt werden.");
      }
      const queueId = await d.aktiveQueueId();
      // KindWiedergabe.abspielen: option 'replace', shuffle false, kein radio_mode, danach Autoplay aus.
      await d.client.wiedergabe.abspielen(queueId, kindUri(element, mapping));
      const antwort: AbspielenAntwort = { kind: d.kindId, gestartet: true };
      return c.json(antwort);
    }),
  );

  app.post(
    teilpfad("steuerung"),
    behandle(async (c, d) => {
      const body = await leseKoerper(c);
      pruefeFremdeIds(d, body);
      const aktion = body.aktion;
      if (aktion !== "play_pause" && aktion !== "zurueck" && aktion !== "weiter" && aktion !== "springen") {
        throw new ApiFehler(400, "UNGUELTIGE_ANFRAGE", TEXTE.ungueltig, "Unbekannte Steueraktion.");
      }
      const position = body.positionSekunden;
      if (aktion === "springen" && (typeof position !== "number" || !Number.isInteger(position) || position < 0)) {
        throw new ApiFehler(400, "UNGUELTIGE_ANFRAGE", TEXTE.ungueltig, "positionSekunden muss eine ganze Zahl ≥ 0 sein.");
      }
      const queueId = await d.aktiveQueueId();
      const w = d.client.wiedergabe;
      if (aktion === "play_pause") await w.playPause(queueId);
      else if (aktion === "weiter") await w.weiter(queueId);
      else if (aktion === "zurueck") await w.zurueck(queueId);
      else await w.springen(queueId, position as number);
      const antwort: SteuerungAntwort = { kind: d.kindId, aktion: aktion as SteuerAktion, ausgefuehrt: true };
      return c.json(antwort);
    }),
  );

  app.post(
    teilpfad("lautstaerke"),
    behandle(async (c, d) => {
      const body = await leseKoerper(c);
      pruefeFremdeIds(d, body);
      const ziel = begrenzeLautstaerke(body.lautstaerke, d.maxLautstaerke);
      if (ziel === null) {
        throw new ApiFehler(400, "UNGUELTIGE_ANFRAGE", "Die Lautstärke muss eine Zahl sein.", "lautstaerke ist keine Zahl.");
      }
      // Player serverseitig selbst prüfen (players/cmd/* setzt den Player-Filter evtl. nicht durch).
      const player = await d.client.wiedergabe.player(d.playerId);
      if (!player || player.player_id !== d.playerId) {
        throw new ApiFehler(403, "VERBOTEN", TEXTE.verboten(d.name), "MA lieferte einen anderen Player.");
      }
      if (player.available === false) {
        throw new ApiFehler(503, "PLAYER_NICHT_ERREICHBAR", TEXTE.playerAntwortetNicht(d.name), "MA meldet den Player als nicht verfügbar.");
      }
      await d.client.wiedergabe.lautstaerkeSetzen(d.playerId, ziel.wert);
      const antwort: LautstaerkeAntwort = { kind: d.kindId, lautstaerke: ziel.wert, maxLautstaerke: d.maxLautstaerke, begrenzt: ziel.begrenzt };
      return c.json(antwort);
    }),
  );

  app.post(
    teilpfad("favorit"),
    behandle(async () => {
      // Standard (und derzeit einzig): nicht verfügbar – der Schreibweg ins richtige Kinderprofil ist unverifiziert.
      throw new ApiFehler(503, "FUNKTION_NICHT_VERFUEGBAR", FAVORIT_NICHT_VERFUEGBAR);
    }),
  );

  app.get(
    teilpfad("jetztLaeuft"),
    behandle(async (c, d) => sicher(c, await d.jetztLaeuft())),
  );

  app.get(
    teilpfad("bild"),
    behandle(async (c, d) => {
      const ziel = pruefeBildUrl(c.req.query("url"), o.maUrl);
      return ladeBild(ziel, d.serverToken(), o.holen);
    }),
  );

  app.get(
    teilpfad("ereignisseKind"),
    behandle(async (c, d) => sseAntwort(o.hub, d.kindId, c.req.raw.signal, o.jetzt)),
  );

  app.get(ENDPUNKTE.ereignisse.pfad, (c) => sseAntwort(o.hub, null, c.req.raw.signal, o.jetzt));
}
