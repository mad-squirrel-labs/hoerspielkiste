/**
 * Elternbereich unter /api/eltern/… – Sitzung als HttpOnly-Cookie (SameSite=Strict, Path=/api/eltern,
 * 15 Minuten, ohne Secure wegen HTTP im Heimnetz). Der Sitzungswert steht nie im Antworttext.
 * Ohne admin_pin (Auftrag 4.3: „hinter admin_pin, falls gesetzt“) ist der ganze Elternbereich ohne Sitzung offen;
 * der Status trägt dann die Warnung „Bitte PIN setzen“. Schreibende Elternfunktionen verlangen immer gleiche Herkunft
 * (Origin/Sec-Fetch-Site), damit fremde Webseiten im Heimnetz-Browser keinen Not-Stopp o. Ä. auslösen können.
 * Fehlerantworten enthalten hier das (maskierte) technische Detail.
 */
import type { FotoSpeicher } from "../fotos.ts";
import { fotoHochladen, fotoLoeschen } from "./foto-routen.ts";
import type { Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type {
  AbgleichAntwort,
  DiagnoseAntwort,
  ElternAbmeldenAntwort,
  ElternAnmeldenAntwort,
  ElternSitzungAntwort,
  ElternStatusAntwort,
  NotStoppAntwort,
} from "../../shared/api-typen.ts";
import { ELTERN_COOKIE_NAME, ELTERN_COOKIE_PFAD, ENDPUNKTE } from "../../shared/api-typen.ts";
import { ADMIN_NICHT_KONFIGURIERT_GRUND, type AdminClient } from "../ma/admin-client.ts";
import { fuehreDiagnoseAus } from "../ma/diagnose.ts";
import { maskiereZuText, type Logger, type Maskierer } from "../maskierung.ts";
import { ElternSitzungen, SITZUNG_MS } from "../eltern.ts";
import { alsAntwort, ApiFehler, bildeFehlerAb, TEXTE } from "./fehler.ts";
import type { AbsenderErmittler } from "./heimnetz.ts";
import type { KindDienst } from "./kind-dienst.ts";
import { ermittleTokenAblauf } from "./token-ablauf.ts";

export interface ElternRoutenOptionen {
  dienste: readonly KindDienst[];
  admin: AdminClient;
  adminPin: string | undefined;
  version: string;
  maskierer: Maskierer;
  logger: Logger;
  jetzt: () => number;
  absender: AbsenderErmittler;
  favoritenSchreibenVerfuegbar: boolean;
  /** Ablage der Kinderfotos und Zahl der Kinder (für die Foto-Routen). */
  fotos: FotoSpeicher;
  anzahlKinder: number;
}

export const PIN_SETZEN_HINWEIS =
  "Bitte PIN setzen: Ohne admin_pin kann jede Person im Heimnetz den Elternbereich öffnen, die Diagnose starten, Favoriten abgleichen und den Not-Stopp auslösen.";
const PIN_NICHT_GESETZT = "Es ist keine PIN (admin_pin) gesetzt; eine Anmeldung ist nicht nötig.";

/**
 * Gleiche Herkunft: Sec-Fetch-Site (falls gesendet) muss "same-origin" oder "none" sein und ein Origin-Header
 * (falls gesendet) muss zum Host passen. Ohne beide Header (z. B. curl, ältere Browser ohne Origin bei GET) gilt die
 * Anfrage als eigene – Browser senden bei Cross-Site-POST stets Origin.
 */
export function gleicheHerkunft(c: Context): boolean {
  const site = c.req.header("sec-fetch-site");
  if (site !== undefined && site !== "same-origin" && site !== "none") return false;
  const origin = c.req.header("origin");
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === (c.req.header("host") ?? new URL(c.req.url).host);
  } catch {
    return false;
  }
}

export function registriereElternRouten(app: Hono, o: ElternRoutenOptionen): ElternSitzungen {
  const sitzungen = new ElternSitzungen(o.adminPin, o.jetzt);
  const { maskierer, logger } = o;

  const sitzungAus = (c: Context) => getCookie(c, ELTERN_COOKIE_NAME);

  const fehlerAntwort = (c: Context, e: unknown) => {
    const f = bildeFehlerAb(e, "einem Kind", maskierer);
    if (f.status >= 500) logger.warn(`[Eltern] ${c.req.method} ${c.req.path} → ${f.code}:`, f.detail ?? "");
    return c.json(alsAntwort(f, true), f.status);
  };

  /**
   * Wächter: Ohne gesetzte PIN ist alles ohne Sitzung offen, sonst ist eine gültige Sitzung nötig.
   * Elternfunktionen (art "funktion") lehnen zusätzlich Anfragen fremder Herkunft ab (CSRF-Schutz,
   * wichtig vor allem ohne PIN, wo kein SameSite-Cookie schützt).
   */
  const geschuetzt =
    (art: "status" | "funktion", fn: (c: Context) => Promise<Response>) =>
    async (c: Context): Promise<Response> => {
      try {
        if (art === "funktion" && !gleicheHerkunft(c)) {
          throw new ApiFehler(403, "VERBOTEN", "Diese Anfrage ist nur aus der App selbst erlaubt.", "Origin/Sec-Fetch-Site fremd.");
        }
        if (sitzungen.pinErforderlich && !sitzungen.istGueltig(sitzungAus(c))) {
          throw new ApiFehler(401, "PIN_ERFORDERLICH", "Für den Elternbereich ist die PIN nötig.");
        }
        return await fn(c);
      } catch (e) {
        return fehlerAntwort(c, e);
      }
    };

  const sitzung = (c: Context): ElternSitzungAntwort => {
    const ablauf = sitzungen.ablaufVon(sitzungAus(c));
    return {
      pinErforderlich: sitzungen.pinErforderlich,
      angemeldet: ablauf !== null,
      ...(ablauf !== null ? { gueltigBis: new Date(ablauf).toISOString() } : {}),
    };
  };

  app.get(ENDPUNKTE.elternSitzung.pfad, (c) => c.json(sitzung(c)));

  app.post(ENDPUNKTE.elternAnmelden.pfad, async (c) => {
    let pin: unknown;
    try {
      pin = ((await c.req.json()) as { pin?: unknown } | null)?.pin;
    } catch {
      pin = undefined;
    }
    if (typeof pin !== "string" || pin.length > 64) {
      return c.json(alsAntwort(new ApiFehler(400, "UNGUELTIGE_ANFRAGE", TEXTE.ungueltig), true), 400);
    }
    const ergebnis = sitzungen.anmelden(pin, o.absender(c) ?? "unbekannt");
    if (ergebnis.art === "keine-pin") {
      return c.json(alsAntwort(new ApiFehler(403, "PIN_NICHT_GESETZT", PIN_NICHT_GESETZT), true), 403);
    }
    if (ergebnis.art === "gesperrt") {
      const sekunden = Math.max(1, Math.ceil((ergebnis.bisMs - o.jetzt()) / 1000));
      c.header("Retry-After", String(sekunden));
      logger.warn("[Eltern] PIN-Prüfung gesperrt (zu viele Fehlversuche).");
      return c.json(
        alsAntwort(new ApiFehler(429, "ZU_VIELE_VERSUCHE", `Zu viele Versuche. Bitte ${sekunden} Sekunden warten.`), true),
        429,
      );
    }
    if (ergebnis.art === "falsch") {
      logger.info("[Eltern] Falsche PIN eingegeben.");
      return c.json(alsAntwort(new ApiFehler(401, "PIN_FALSCH", "Die PIN stimmt nicht."), true), 401);
    }
    setCookie(c, ELTERN_COOKIE_NAME, ergebnis.sitzung, {
      httpOnly: true,
      sameSite: "Strict",
      path: ELTERN_COOKIE_PFAD,
      maxAge: Math.floor(SITZUNG_MS / 1000),
    });
    const antwort: ElternAnmeldenAntwort = {
      pinErforderlich: true,
      angemeldet: true,
      gueltigBis: new Date(ergebnis.gueltigBis).toISOString(),
    };
    return c.json(antwort);
  });

  app.post(ENDPUNKTE.elternAbmelden.pfad, (c) => {
    sitzungen.abmelden(sitzungAus(c));
    deleteCookie(c, ELTERN_COOKIE_NAME, { path: ELTERN_COOKIE_PFAD });
    const antwort: ElternAbmeldenAntwort = { pinErforderlich: sitzungen.pinErforderlich, angemeldet: false };
    return c.json(antwort);
  });

  app.get(
    ENDPUNKTE.elternStatus.pfad,
    geschuetzt("status", async (c) => {
      const stati = o.dienste.map((d) => d.verbindung.status());
      const verbunden = stati.length > 0 && stati.every((s) => s.zustand === "bereit");
      const info = stati.find((s) => s.serverInfo)?.serverInfo ?? null;
      const player = await Promise.all(
        o.dienste.map(async (d) => {
          let erreichbar = false;
          if (d.verbindung.status().zustand === "bereit") {
            try {
              const p = await d.client.wiedergabe.player(d.playerId);
              erreichbar = p?.available !== false;
            } catch {
              erreichbar = false;
            }
          }
          return { kind: d.kindId, name: d.name, erreichbar };
        }),
      );
      const jetzt = o.jetzt();
      const ablauf = o.dienste.map((d) => ({ kind: d.kindId, ...ermittleTokenAblauf(d.serverToken(), jetzt) }));
      const antwort: ElternStatusAntwort = {
        app: { version: o.version },
        ma: {
          verbunden,
          serverVersion: info?.serverVersion ?? null,
          schemaVersion: info?.schemaVersion ?? null,
          schemaWarnung: stati.some((s) => s.schemaWarnung !== null),
        },
        player,
        abgleichVerfuegbar: o.admin.konfiguriert,
        ...(o.admin.konfiguriert ? {} : { abgleichHinweis: ADMIN_NICHT_KONFIGURIERT_GRUND }),
        tokenAblauf: ablauf.map((a) => ({ kind: a.kind, ablauf: a.ablauf, warnung: a.warnung })),
        ablaufHinweise: ablauf.map((a) => ({ kind: a.kind, text: a.text })),
        favoritenSchreibenVerfuegbar: o.favoritenSchreibenVerfuegbar,
        ...(sitzungen.pinErforderlich ? {} : { sicherheitsHinweis: PIN_SETZEN_HINWEIS }),
      };
      if (!verbunden) {
        const gestoert = stati.filter((s) => s.zustand !== "bereit");
        antwort.maFehler = {
          code: "MA_NICHT_ERREICHBAR",
          nachricht: TEXTE.maNichtErreichbar,
          detail: maskiereZuText(
            maskierer,
            gestoert.map((s) => `${s.name}: Zustand ${s.zustand}${s.letzterFehler ? ` – ${s.letzterFehler}` : ""}`).join("; ") ||
              "Keine MA-Verbindung konfiguriert.",
          ),
        };
      }
      return c.json(antwort);
    }),
  );

  app.get(
    ENDPUNKTE.diagnose.pfad,
    geschuetzt("funktion", async (c) => {
      // Nur Abfragen ohne Nebenwirkung: steuernde Befehle bleiben ausgeschaltet.
      const zeilen = await fuehreDiagnoseAus(
        { kinder: o.dienste.map((d) => ({ kindId: d.kindId, client: d.client, verbindung: d.verbindung })), admin: o.admin, maskierer },
        { steuerndeBefehle: false },
      );
      const antwort: DiagnoseAntwort = {
        stand: new Date(o.jetzt()).toISOString(),
        pruefungen: zeilen.map((z) => ({
          befehl: z.befehl,
          kind: z.kindId,
          ok: z.status === "OK",
          ...(z.status === "übersprungen" ? { uebersprungen: true } : {}),
          ...(z.fehlertext ? { detail: maskiereZuText(maskierer, z.fehlertext) } : {}),
        })),
      };
      return c.json(antwort);
    }),
  );

  app.post(
    ENDPUNKTE.abgleich.pfad,
    geschuetzt("funktion", async (c) => {
      if (!o.admin.konfiguriert) {
        const antwort: AbgleichAntwort = { gestartet: false, grund: ADMIN_NICHT_KONFIGURIERT_GRUND };
        return c.json(antwort);
      }
      // music/sync ausschließlich über die Admin-Verbindung (ma_admin_token), für beide Instanzen.
      const ergebnis = await o.admin.sync({ providers: o.dienste.map((d) => d.instanz) });
      const antwort: AbgleichAntwort =
        ergebnis.status === "gestartet" ? { gestartet: true } : { gestartet: false, grund: ergebnis.grund };
      return c.json(antwort);
    }),
  );

  app.post(
    ENDPUNKTE.notStopp.pfad,
    geschuetzt("funktion", async (c) => {
      const ergebnisse = await Promise.all(
        o.dienste.map(async (d) => {
          try {
            const queueId = await d.aktiveQueueId();
            await d.client.wiedergabe.stopp(queueId);
            return { kind: d.kindId, gestoppt: true };
          } catch (e) {
            const f = bildeFehlerAb(e, d.name, maskierer);
            logger.warn(`[Eltern] Not-Stopp für Kind ${d.kindId + 1} fehlgeschlagen:`, f.detail ?? "");
            return { kind: d.kindId, gestoppt: false, nachricht: f.detail ? `${f.nachricht} (${f.detail})` : f.nachricht };
          }
        }),
      );
      const antwort: NotStoppAntwort = { ergebnisse };
      return c.json(antwort);
    }),
  );

  app.post(
    ENDPUNKTE.fotoHochladen.pfad,
    geschuetzt("funktion", async (c) => {
      const antwort = await fotoHochladen(c, o.fotos, o.anzahlKinder);
      logger.info(`[Eltern] Foto für Kind ${antwort.kind + 1} gespeichert.`);
      return c.json(antwort);
    }),
  );

  app.post(
    ENDPUNKTE.fotoLoeschen.pfad,
    geschuetzt("funktion", async (c) => {
      const antwort = await fotoLoeschen(c, o.fotos, o.anzahlKinder);
      logger.info(`[Eltern] Foto für Kind ${antwort.kind + 1} entfernt.`);
      return c.json(antwort);
    }),
  );

  return sitzungen;
}
