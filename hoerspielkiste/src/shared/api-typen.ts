/**
 * API-Vertrag zwischen Server (src/server) und Oberfläche (web/src).
 *
 * VERBINDLICH (Inhabervorgabe): Server und Oberfläche halten sich exakt an diese Datei.
 * Änderungen nur hier und immer auf beiden Seiten nachziehen (mit Tests).
 *
 * Regeln:
 * - Diese Datei enthält nur Typen und Konstanten, keine Laufzeitlogik und keine Importe.
 * - Der Browser sendet nur: Kind (KindId), Aktion und Medien-URI (bzw. Lautstärkewert, Suchbegriff, PIN im Elternbereich).
 * - Kein Typ mit Richtung Browser enthält Token-, PIN-, Player-ID- oder Provider-Instanz-Felder.
 *   Der Server ordnet KindId → Token, Player und Provider-Instanz selbst zu.
 * - Alle Fehler haben die Form FehlerAntwort mit deutschem Text.
 * - Alle Pfade liegen unter /api. Platzhalter im Pfad: ":kind" (KindId als Dezimalzahl).
 * - Elternbereich (Inhaberentscheidung 2/3): Nach richtiger PIN setzt der Server ein kurzlebiges
 *   Sitzungs-Cookie ELTERN_COOKIE_NAME (HttpOnly, SameSite=Strict, Path=ELTERN_COOKIE_PFAD,
 *   ELTERN_ZUGANG_GUELTIG_MINUTEN Minuten, ohne Secure wegen HTTP im Heimnetz). Der Sitzungswert steht nie
 *   im Antworttext; der Browser sendet das Cookie automatisch mit (gleiche Herkunft).
 *   Geschützte Endpunkte ohne gültige Sitzung: 401 PIN_ERFORDERLICH.
 *   Ist keine PIN gesetzt, ist der ganze Elternbereich ohne Sitzung offen (Status mit Warnung "Bitte PIN setzen").
 *   Diagnose, Abgleich und Not-Stopp lehnen Anfragen fremder Herkunft (Origin/Sec-Fetch-Site) mit 403 VERBOTEN ab.
 * - Alle /api-Endpunkte antworten nur Absendern aus dem Heimnetz (RFC 1918, Loopback); sonst 403 VERBOTEN.
 * - Fehler in Kinder-Endpunkten enthalten nie das Feld "detail"; nur Elternbereich-Antworten liefern es.
 */

// ---------------------------------------------------------------------------
// Grundtypen
// ---------------------------------------------------------------------------

/** Index des Kindes in der Optionsliste `kinder` (0-basiert). Einziger Kind-Bezeichner im Browser. */
export type KindId = number;

/** Medien-URI von Music Assistant, z. B. "library://album/123" oder "<provider>://album/<id>". */
export type MedienUri = string;

/** HTTP-Methoden, die der Vertrag verwendet. */
export type HttpMethode = "GET" | "POST";

/** Öffentliche Sicht eines Kindes – ohne Token, Player-ID und Provider-Instanz. */
export interface OeffentlichesKind {
  id: KindId;
  /** Anzeigename aus den App-Optionen (z. B. "Kind 1"). */
  name: string;
  /** Farbe aus den App-Optionen im Format #RRGGBB. */
  farbe: string;
  /**
   * Foto des Kindes (lokal auf dem Pi gespeichert, im Elternbereich hochgeladen), z. B.
   * "/api/kinder/0/foto?v=1732880000000"; fehlt, wenn kein Foto gesetzt ist.
   */
  fotoUrl?: string;
}

/** Art eines Medieneintrags. Deezer-Hörbücher werden wie Alben dargestellt (art "album"). */
export type MedienArt = "album" | "reihe" | "titel";

/** Ein anzeigbarer Medieneintrag (Album/Folge, Reihe/Interpret oder Einzeltitel). */
export interface MedienEintrag {
  uri: MedienUri;
  art: MedienArt;
  titel: string;
  /** Interpret bzw. Reihe, falls bekannt. */
  untertitel?: string;
  /** Bild-URL über den App-Server bzw. den MA-Bildproxy (gleiche Herkunft), falls vorhanden. */
  bildUrl?: string;
  /** Folgennummer, falls aus MA ermittelbar. */
  folgenNummer?: number;
  /** Bereits gehört (nur wenn MA das liefert). */
  gehoert?: boolean;
  /** Dauer in Sekunden, falls bekannt. */
  dauerSekunden?: number;
  /** Erscheinungsdatum (ISO 8601, z. B. "2024-05-01"), falls MA es liefert. */
  erscheinungsdatum?: string;
  /** In den Favoriten des Kindes (nur wenn MA das liefert). */
  favorit?: boolean;
}

/** Wiedergabezustand des Lautsprechers eines Kindes. */
export type WiedergabeZustand = "spielt" | "pausiert" | "gestoppt" | "unbekannt";

/** Jetzt-läuft-Status eines Kindes. Alle Werte stammen aus Music Assistant. */
export interface JetztLaeuft {
  kind: KindId;
  zustand: WiedergabeZustand;
  /** Laufendes Album bzw. Folge; null, wenn nichts geladen ist. */
  folge: MedienEintrag | null;
  /** Laufender Track bzw. Kapitel; null, wenn nicht bekannt. */
  titel: { titel: string; nummer?: number } | null;
  /** Fortschritt in Sekunden; bezieht sich auf die ganze Folge, wenn fortschrittBezug "folge" ist. */
  fortschrittSekunden: number | null;
  dauerSekunden: number | null;
  fortschrittBezug: "folge" | "titel";
  lautstaerke: number | null;
  maxLautstaerke: number;
  /** Lautsprecher erreichbar laut MA. */
  erreichbar: boolean;
  /** Zeitpunkt der Statusermittlung (ISO 8601). */
  stand: string;
}

// ---------------------------------------------------------------------------
// Fehler
// ---------------------------------------------------------------------------

/** Maschinenlesbare Fehlercodes. */
export type FehlerCode =
  | "UNGUELTIGE_ANFRAGE" // 400
  | "PIN_ERFORDERLICH" // 401
  | "PIN_FALSCH" // 401
  | "PIN_NICHT_GESETZT" // 403, Anmeldung ohne gesetzte admin_pin (nicht nötig)
  | "VERBOTEN" // 403, z. B. fremde URI, fremder Player oder Absender außerhalb des Heimnetzes
  | "NICHT_GEFUNDEN" // 404
  | "ZU_VIELE_VERSUCHE" // 429
  | "MA_NICHT_ERREICHBAR" // 503
  | "PLAYER_NICHT_ERREICHBAR" // 503
  | "FUNKTION_NICHT_VERFUEGBAR" // 503, z. B. Abgleich ohne ma_admin_token
  | "MA_FEHLER" // 502
  | "INTERNER_FEHLER"; // 500

/** Einheitliche Fehlerantwort aller Endpunkte. Enthält nie Tokens, PINs oder Optionswerte. */
export interface FehlerAntwort {
  fehler: {
    code: FehlerCode;
    /** Kurzer, verständlicher deutscher Text (kindgerecht, wo er Kindern gezeigt wird). */
    nachricht: string;
    /** Optionales technisches Detail für den Elternbereich, ohne Geheimnisse. */
    detail?: string;
  };
}

// ---------------------------------------------------------------------------
// Request-/Response-Typen je Endpunkt
// ---------------------------------------------------------------------------

/** GET /api/health */
export interface HealthAntwort {
  status: "ok";
  /** Version der App (SemVer, wie in config.yaml). */
  version: string;
}

/** GET /api/kinder – öffentliche Kinderliste */
export interface KinderAntwort {
  kinder: OeffentlichesKind[];
}

/**
 * GET /api/konfiguration – alles, was die Oberfläche aus den App-Optionen wissen darf.
 * Ob eine PIN gesetzt ist, liefert GET /api/eltern/sitzung.
 */
export interface KonfigurationAntwort {
  kinder: OeffentlichesKind[];
  /** Obergrenze der Lautstärke (max_lautstaerke, 0–100). */
  maxLautstaerke: number;
  /** Herz anzeigen: nur true, wenn verifiziert ist, dass MA Favoriten in das richtige Kinderprofil schreibt. */
  favoritenSchreibenVerfuegbar: boolean;
  /** Favoriten-Abgleich möglich (nur mit ma_admin_token). */
  abgleichVerfuegbar: boolean;
  /** Bereinigte deutsche Begründung, falls der Abgleich nicht möglich ist. */
  abgleichHinweis?: string;
}

/** GET /api/kinder/:kind/bibliothek – Favoriten des Kindes (nur Bibliothek der eigenen Provider-Instanz) */
export interface BibliothekAntwort {
  kind: KindId;
  eintraege: MedienEintrag[];
  /** Herz anzeigen (wie KonfigurationAntwort.favoritenSchreibenVerfuegbar); Standard false. */
  favoritenSchreibenVerfuegbar: boolean;
}

/** GET /api/kinder/:kind/zuletzt – zuletzt gehört */
export interface ZuletztAntwort {
  kind: KindId;
  eintraege: MedienEintrag[];
}

/** GET /api/kinder/:kind/suche?q=<begriff> – Suche ausschließlich in der Quelle des Kindes */
export interface SucheAnfrage {
  /** Suchbegriff, 1–100 Zeichen (Query-Parameter q). */
  q: string;
}
export interface SucheAntwort {
  kind: KindId;
  /** Hörspiele/Alben (inkl. Deezer-Hörbücher). */
  alben: MedienEintrag[];
  /** Reihen/Interpreten. */
  reihen: MedienEintrag[];
  /** Einzeltitel (werden nachrangig angezeigt). */
  titel: MedienEintrag[];
}

/** GET /api/kinder/:kind/folgen?uri=<reihen-uri>&reihenfolge=neueste|aelteste – Folgen einer Reihe */
export type FolgenReihenfolge = "neueste" | "aelteste";
export interface FolgenAnfrage {
  uri: MedienUri;
  /** Standard: "neueste". */
  reihenfolge?: FolgenReihenfolge;
}
export interface FolgenAntwort {
  kind: KindId;
  reihe: MedienEintrag;
  reihenfolge: FolgenReihenfolge;
  folgen: MedienEintrag[];
}

/** POST /api/kinder/:kind/abspielen – spielt die ganze Folge, ersetzt die Warteschlange */
export interface AbspielenAnfrage {
  uri: MedienUri;
}
export interface AbspielenAntwort {
  kind: KindId;
  gestartet: true;
}

/** Steueraktionen für Play/Pause/Zurück/Weiter und Springen (seek im aktuellen Titel). */
export type SteuerAktion = "play_pause" | "zurueck" | "weiter" | "springen";

/** POST /api/kinder/:kind/steuerung */
export interface SteuerungAnfrage {
  aktion: SteuerAktion;
  /** Nur bei aktion "springen": Zielposition im aktuellen Titel in ganzen Sekunden (≥ 0). */
  positionSekunden?: number;
}
export interface SteuerungAntwort {
  kind: KindId;
  aktion: SteuerAktion;
  ausgefuehrt: true;
}

/** POST /api/kinder/:kind/lautstaerke – Wert wird serverseitig auf max_lautstaerke begrenzt */
export interface LautstaerkeAnfrage {
  /** Gewünschte Lautstärke 0–100 (ganzzahlig). */
  lautstaerke: number;
}
export interface LautstaerkeAntwort {
  kind: KindId;
  /** Tatsächlich gesetzte Lautstärke (≤ maxLautstaerke). */
  lautstaerke: number;
  maxLautstaerke: number;
  begrenzt: boolean;
}

/**
 * POST /api/kinder/:kind/favorit – Favorit setzen/entfernen (nur wenn favoritenSchreibenVerfuegbar).
 * Standard: 503 FUNKTION_NICHT_VERFUEGBAR mit Grund in der Nachricht.
 */
export interface FavoritAnfrage {
  uri: MedienUri;
  favorit: boolean;
}
export interface FavoritAntwort {
  kind: KindId;
  uri: MedienUri;
  favorit: boolean;
}

/** GET /api/kinder/:kind/jetzt-laeuft */
export type JetztLaeuftAntwort = JetztLaeuft;

/**
 * GET /api/kinder/:kind/bild?id=<proxy_id> – Bildproxy. `id` ist die `proxy_id` des MA-Bildes
 * (64 Hex-Zeichen); der Server lädt ausschließlich `<ma_url-Host>/imageproxy/<id>?size=256`.
 * Ungültige id → 400. Antwort: Bilddaten (image/*), kein JSON. Der MA-Token wird nur serverseitig angehängt.
 */
export interface BildAnfrage {
  id: string;
}
/**
 * POST /api/eltern/foto/:kind (PIN-geschützt, gleiche Herkunft) – Körper: die Bilddaten selbst
 * (Content-Type image/jpeg, image/png oder image/webp; höchstens 2 MB, Typ wird an den Bytes geprüft).
 * POST /api/eltern/foto/:kind/loeschen – entfernt das Foto.
 */
export interface FotoAntwort {
  kind: KindId;
  /** Neue Foto-URL oder fehlt nach dem Löschen. */
  fotoUrl?: string;
}

/** Markertyp für Endpunkte mit Binärkörper in der Anfrage (kein JSON). */
export interface BinaerKoerper {
  daten: Blob;
}

/** Markertyp für Endpunkte mit Binärantwort (kein JSON). */
export interface BinaerAntwort {
  readonly binaer: true;
}

/** Name des Eltern-Sitzungs-Cookies (HttpOnly, SameSite=Strict). */
export const ELTERN_COOKIE_NAME = "hk_eltern";
/** Pfad des Eltern-Sitzungs-Cookies. */
export const ELTERN_COOKIE_PFAD = "/api/eltern";
/** Gültigkeit einer Eltern-Sitzung in Minuten. */
export const ELTERN_ZUGANG_GUELTIG_MINUTEN = 15;

/** GET /api/eltern/sitzung – ob eine PIN nötig ist und ob das mitgesendete Sitzungs-Cookie gültig ist. */
export interface ElternSitzungAntwort {
  pinErforderlich: boolean;
  angemeldet: boolean;
  /** Nur bei gültiger Sitzung: Ablaufzeitpunkt (ISO 8601). Der Browser schließt den Elternbereich dann selbst. */
  gueltigBis?: string;
}

/**
 * POST /api/eltern/anmelden – PIN-Prüfung.
 * Die PIN geht nur vom Browser zum Server und wird nie zurückgegeben.
 * Erfolg: 200 + Set-Cookie ELTERN_COOKIE_NAME (Sitzungswert nur im Cookie). Falsche PIN: 401 PIN_FALSCH.
 * Zu viele Fehlversuche: 429 ZU_VIELE_VERSUCHE. Ohne gesetzte PIN: 403 PIN_NICHT_GESETZT.
 */
export interface ElternAnmeldenAnfrage {
  pin: string;
}
export interface ElternAnmeldenAntwort extends ElternSitzungAntwort {
  /** Ablaufzeitpunkt der Sitzung (ISO 8601). */
  gueltigBis: string;
}

/** POST /api/eltern/abmelden – verwirft die Sitzung und löscht das Cookie. */
export type ElternAbmeldenAntwort = ElternSitzungAntwort;

/** Status eines Kinder-Lautsprechers im Elternbereich (ohne Player-ID). */
export interface PlayerStatus {
  kind: KindId;
  name: string;
  erreichbar: boolean;
}

/** GET /api/eltern/status (PIN-geschützt) */
export interface ElternStatusAntwort {
  app: { version: string };
  ma: {
    verbunden: boolean;
    serverVersion: string | null;
    schemaVersion: number | null;
    /** true, wenn die Schema-Version außerhalb des getesteten Bereichs liegt. */
    schemaWarnung: boolean;
  };
  player: PlayerStatus[];
  /** Favoriten-Abgleich verfügbar (nur mit ma_admin_token). */
  abgleichVerfuegbar: boolean;
  /** Begründung, falls nicht verfügbar (deutsch). */
  abgleichHinweis?: string;
  /** Ablaufdatum der Kinder-Tokens (ISO 8601), falls ermittelbar – ohne Token-Wert. */
  tokenAblauf: { kind: KindId; ablauf: string | null; warnung: boolean }[];
  /** Deutscher Text je Kind zum Ablauf, z. B. "nicht ermittelbar" oder "läuft in 20 Tagen ab". */
  ablaufHinweise: { kind: KindId; text: string }[];
  /** Herz anzeigen (wie KonfigurationAntwort). */
  favoritenSchreibenVerfuegbar: boolean;
  /** Deutliche Warnung, z. B. "Bitte PIN setzen", wenn keine admin_pin gesetzt ist. */
  sicherheitsHinweis?: string;
  /** Fehler der MA-Verbindung (mit technischem Detail, nur im Elternbereich). */
  maFehler?: FehlerAntwort["fehler"];
}

/**
 * POST /api/eltern/abgleich (PIN-geschützt) – Favoriten-Abgleich für alle Quellen der Kinder.
 * Ohne ma_admin_token: 200 mit gestartet=false und deutschem Grund (kein 5xx).
 */
export type AbgleichAntwort = { gestartet: true } | { gestartet: false; grund: string };

/** POST /api/eltern/not-stopp (PIN-geschützt) – stoppt alle Kinder-Lautsprecher */
export interface NotStoppAntwort {
  ergebnisse: { kind: KindId; gestoppt: boolean; nachricht?: string }[];
}

/** Ergebnis einer einzelnen Diagnoseprüfung („Befehl → OK/Fehler“). */
export interface DiagnosePruefung {
  /** MA-Befehl, z. B. "players/get". */
  befehl: string;
  /** Betroffenes Kind oder null für allgemeine Prüfungen. */
  kind: KindId | null;
  ok: boolean;
  /** true, wenn die Prüfung bewusst nicht ausgeführt wurde (z. B. steuernder Befehl). */
  uebersprungen?: boolean;
  /** Deutsches Detail ohne Geheimnisse. */
  detail?: string;
}

/** GET /api/eltern/diagnose (PIN-geschützt) */
export interface DiagnoseAntwort {
  stand: string;
  pruefungen: DiagnosePruefung[];
}

// ---------------------------------------------------------------------------
// Server-Sent Events (text/event-stream):
//   GET /api/ereignisse              – Ereignisse aller Kinder (jeweils mit "kind")
//   GET /api/kinder/:kind/ereignisse – nur Ereignisse dieses Kindes (plus "verbindung"/"herzschlag")
// Quelle sind ausschließlich MA-Events (kein Polling). Jede Nachricht: "event: <typ>" + "data: <JSON>".
// ---------------------------------------------------------------------------

export type SseEreignis =
  | { typ: "verbindung"; maVerbunden: boolean; nachricht?: string }
  | { typ: "jetzt_laeuft"; kind: KindId; daten: JetztLaeuft }
  | { typ: "fortschritt"; kind: KindId; fortschrittSekunden: number; stand: string }
  | { typ: "lautstaerke"; kind: KindId; lautstaerke: number; maxLautstaerke: number }
  | { typ: "player_status"; kind: KindId; erreichbar: boolean }
  | { typ: "bibliothek_aktualisiert"; kind: KindId }
  | { typ: "fehler"; kind: KindId | null; fehler: FehlerAntwort["fehler"] }
  | { typ: "herzschlag"; stand: string };

export type SseEreignisTyp = SseEreignis["typ"];

export const SSE_EREIGNIS_TYPEN = [
  "verbindung",
  "jetzt_laeuft",
  "fortschritt",
  "lautstaerke",
  "player_status",
  "bibliothek_aktualisiert",
  "fehler",
  "herzschlag",
] as const satisfies readonly SseEreignisTyp[];

// ---------------------------------------------------------------------------
// Endpunkt-Tabelle (Methode, Pfad, Request-, Response- und Fehlertyp)
// ---------------------------------------------------------------------------

export const API_PRAEFIX = "/api";

export const ENDPUNKTE = {
  health: { methode: "GET", pfad: "/api/health", geschuetzt: false },
  konfiguration: { methode: "GET", pfad: "/api/konfiguration", geschuetzt: false },
  kinder: { methode: "GET", pfad: "/api/kinder", geschuetzt: false },
  bibliothek: { methode: "GET", pfad: "/api/kinder/:kind/bibliothek", geschuetzt: false },
  zuletzt: { methode: "GET", pfad: "/api/kinder/:kind/zuletzt", geschuetzt: false },
  suche: { methode: "GET", pfad: "/api/kinder/:kind/suche", geschuetzt: false },
  folgen: { methode: "GET", pfad: "/api/kinder/:kind/folgen", geschuetzt: false },
  abspielen: { methode: "POST", pfad: "/api/kinder/:kind/abspielen", geschuetzt: false },
  steuerung: { methode: "POST", pfad: "/api/kinder/:kind/steuerung", geschuetzt: false },
  lautstaerke: { methode: "POST", pfad: "/api/kinder/:kind/lautstaerke", geschuetzt: false },
  favorit: { methode: "POST", pfad: "/api/kinder/:kind/favorit", geschuetzt: false },
  jetztLaeuft: { methode: "GET", pfad: "/api/kinder/:kind/jetzt-laeuft", geschuetzt: false },
  bild: { methode: "GET", pfad: "/api/kinder/:kind/bild", geschuetzt: false },
  foto: { methode: "GET", pfad: "/api/kinder/:kind/foto", geschuetzt: false },
  ereignisseKind: { methode: "GET", pfad: "/api/kinder/:kind/ereignisse", geschuetzt: false },
  ereignisse: { methode: "GET", pfad: "/api/ereignisse", geschuetzt: false },
  elternSitzung: { methode: "GET", pfad: "/api/eltern/sitzung", geschuetzt: false },
  elternAnmelden: { methode: "POST", pfad: "/api/eltern/anmelden", geschuetzt: false },
  elternAbmelden: { methode: "POST", pfad: "/api/eltern/abmelden", geschuetzt: false },
  elternStatus: { methode: "GET", pfad: "/api/eltern/status", geschuetzt: true },
  abgleich: { methode: "POST", pfad: "/api/eltern/abgleich", geschuetzt: true },
  notStopp: { methode: "POST", pfad: "/api/eltern/not-stopp", geschuetzt: true },
  diagnose: { methode: "GET", pfad: "/api/eltern/diagnose", geschuetzt: true },
  fotoHochladen: { methode: "POST", pfad: "/api/eltern/foto/:kind", geschuetzt: true },
  fotoLoeschen: { methode: "POST", pfad: "/api/eltern/foto/:kind/loeschen", geschuetzt: true },
} as const satisfies Record<string, { methode: HttpMethode; pfad: string; geschuetzt: boolean }>;

export type EndpunktName = keyof typeof ENDPUNKTE;

/** Kein Request-Körper bzw. keine Query-Parameter. */
export type KeineAnfrage = Record<string, never>;

/**
 * Typzuordnung je Endpunkt. "anfrage" ist bei GET die Query, bei POST der JSON-Körper.
 * Jeder Endpunkt kann statt "antwort" eine FehlerAntwort liefern (Feld "fehler").
 */
export interface EndpunktTypen {
  health: { anfrage: KeineAnfrage; antwort: HealthAntwort; fehler: FehlerAntwort };
  konfiguration: { anfrage: KeineAnfrage; antwort: KonfigurationAntwort; fehler: FehlerAntwort };
  kinder: { anfrage: KeineAnfrage; antwort: KinderAntwort; fehler: FehlerAntwort };
  bibliothek: { anfrage: KeineAnfrage; antwort: BibliothekAntwort; fehler: FehlerAntwort };
  zuletzt: { anfrage: KeineAnfrage; antwort: ZuletztAntwort; fehler: FehlerAntwort };
  suche: { anfrage: SucheAnfrage; antwort: SucheAntwort; fehler: FehlerAntwort };
  folgen: { anfrage: FolgenAnfrage; antwort: FolgenAntwort; fehler: FehlerAntwort };
  abspielen: { anfrage: AbspielenAnfrage; antwort: AbspielenAntwort; fehler: FehlerAntwort };
  steuerung: { anfrage: SteuerungAnfrage; antwort: SteuerungAntwort; fehler: FehlerAntwort };
  lautstaerke: { anfrage: LautstaerkeAnfrage; antwort: LautstaerkeAntwort; fehler: FehlerAntwort };
  favorit: { anfrage: FavoritAnfrage; antwort: FavoritAntwort; fehler: FehlerAntwort };
  jetztLaeuft: { anfrage: KeineAnfrage; antwort: JetztLaeuftAntwort; fehler: FehlerAntwort };
  bild: { anfrage: BildAnfrage; antwort: BinaerAntwort; fehler: FehlerAntwort };
  foto: { anfrage: KeineAnfrage; antwort: BinaerAntwort; fehler: FehlerAntwort };
  ereignisseKind: { anfrage: KeineAnfrage; antwort: SseEreignis; fehler: FehlerAntwort };
  ereignisse: { anfrage: KeineAnfrage; antwort: SseEreignis; fehler: FehlerAntwort };
  elternSitzung: { anfrage: KeineAnfrage; antwort: ElternSitzungAntwort; fehler: FehlerAntwort };
  elternAnmelden: { anfrage: ElternAnmeldenAnfrage; antwort: ElternAnmeldenAntwort; fehler: FehlerAntwort };
  elternAbmelden: { anfrage: KeineAnfrage; antwort: ElternAbmeldenAntwort; fehler: FehlerAntwort };
  elternStatus: { anfrage: KeineAnfrage; antwort: ElternStatusAntwort; fehler: FehlerAntwort };
  abgleich: { anfrage: KeineAnfrage; antwort: AbgleichAntwort; fehler: FehlerAntwort };
  notStopp: { anfrage: KeineAnfrage; antwort: NotStoppAntwort; fehler: FehlerAntwort };
  diagnose: { anfrage: KeineAnfrage; antwort: DiagnoseAntwort; fehler: FehlerAntwort };
  fotoHochladen: { anfrage: BinaerKoerper; antwort: FotoAntwort; fehler: FehlerAntwort };
  fotoLoeschen: { anfrage: KeineAnfrage; antwort: FotoAntwort; fehler: FehlerAntwort };
}

/** Wertebereich der Lautstärke laut Vertrag. */
export const LAUTSTAERKE_MIN = 0;
export const LAUTSTAERKE_MAX = 100;
