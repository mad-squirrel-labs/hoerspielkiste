/**
 * Diagnose (R16): führt die benötigten MA-Befehle pro Kind aus und liefert eine Tabelle
 * Befehl → OK / Fehler / übersprungen. Alle Fehlertexte laufen durch den zentralen Maskierer.
 *
 * Lesende Befehle laufen immer real:
 *   players/all, players/get, player_queues/get_active_queue, player_queues/get, player_queues/items,
 *   music/search, music/item_by_uri, Bibliothekslisten (Interpreten, Alben, Hörbücher),
 *   Alben eines Interpreten, Titel eines Albums, recently_played_items, in_progress_items.
 * Steuernde Befehle laufen NUR mit `steuerndeBefehle: true` (ausdrückliches Opt-in), sonst „übersprungen“:
 *   - players/cmd/volume_set: setzt die aktuell gemeldete Lautstärke erneut (keine hörbare Änderung).
 *   - Autoplay aus (dont_stop_the_music bzw. autoplay): idempotent, entspricht dem Soll-Zustand.
 *   - play_media, seek(0), play_pause (2×), stop: nur, wenn zusätzlich `testMedienUri` angegeben ist.
 *   - music/sync (Admin): startet einen Abgleich.
 * Immer übersprungen: player_queues/next und previous (verändern laufende Wiedergabe sichtbar) sowie
 * Favorit setzen/entfernen (O4: Schreibweg ins Kinderprofil erst vom Inhaber zu bestätigen).
 *
 * Zusätzliche Prüfungen: Verbindung/Schema-Version, „Queue-ID passt zu Player-ID“,
 * „provider_mappings tragen in_library“ (O3) und „Bibliotheksfilter unterscheidet Kinder“.
 */
import { filtereBibliothek } from "../../shared/ma-zugehoerigkeit.ts";
import { maskiereZuText } from "../maskierung.ts";
import type { Maskierer } from "../maskierung.ts";
import type { AdminClient } from "./admin-client.ts";
import { MA_BEFEHLE } from "./befehle.ts";
import { autoplayBefehl } from "./kind-client.ts";
import type { KindClient } from "./kind-client.ts";
import type { MaMedienElement, MaPlayer, VerbindungsStatus } from "./typen.ts";

export type DiagnoseStatus = "OK" | "Fehler" | "übersprungen";

export interface DiagnoseZeile {
  /** MA-Befehl oder Name der Prüfung. */
  befehl: string;
  /** „Kind <n>“, „Admin“ oder „allgemein“ – ohne echte Namen. */
  bereich: string;
  /** Kind-ID (Index) oder null für Admin/allgemein. */
  kindId: number | null;
  status: DiagnoseStatus;
  /** Fehlertext bzw. Grund (maskiert, ohne Geheimnisse). */
  fehlertext?: string;
}

export interface DiagnoseOptionen {
  /** Ausdrückliches Opt-in für steuernde Befehle. Standard: false. */
  steuerndeBefehle?: boolean;
  /** Medien-URI für den Abspieltest (nur mit steuerndeBefehle). */
  testMedienUri?: string;
  /** Suchbegriff für music/search. */
  suchbegriff?: string;
}

export interface DiagnoseZiel {
  readonly kinder: readonly {
    readonly kindId: number;
    readonly client: KindClient;
    readonly verbindung?: { status(): VerbindungsStatus };
  }[];
  readonly admin: AdminClient;
  readonly maskierer: Maskierer;
}

export const PRUEFUNG_QUEUE_ID = "Prüfung: Queue-ID passt zu Player-ID";
export const PRUEFUNG_IN_LIBRARY = "Prüfung: provider_mappings tragen in_library";
export const PRUEFUNG_FILTER = "Prüfung: Bibliotheksfilter unterscheidet Kinder";
export const PRUEFUNG_VERBINDUNG = "Verbindung";
export const PRUEFUNG_SCHEMA = "Prüfung: Schema-Version im getesteten Bereich";

const GRUND_OPT_IN = "steuernder Befehl – nur im ausdrücklichen Opt-in-Modus";

export async function fuehreDiagnoseAus(ziel: DiagnoseZiel, optionen: DiagnoseOptionen = {}): Promise<DiagnoseZeile[]> {
  const zeilen: DiagnoseZeile[] = [];
  const text = (e: unknown) => maskiereZuText(ziel.maskierer, e);
  const optIn = optionen.steuerndeBefehle === true;
  const bibliotheken = new Map<number, Set<string> | null>();

  for (const { kindId, client, verbindung } of ziel.kinder) {
    const bereich = `Kind ${kindId + 1}`;
    const zeile = (befehl: string, status: DiagnoseStatus, fehlertext?: string) => {
      zeilen.push(fehlertext === undefined ? { befehl, bereich, kindId, status } : { befehl, bereich, kindId, status, fehlertext: text(fehlertext) });
    };
    const lauf = async <T>(befehl: string, fn: () => Promise<T>): Promise<T | undefined> => {
      try {
        const ergebnis = await fn();
        zeile(befehl, "OK");
        return ergebnis;
      } catch (e) {
        zeile(befehl, "Fehler", text(e));
        return undefined;
      }
    };
    const { playerId } = client.kind;
    const w = client.wiedergabe;

    const status = verbindung?.status();
    if (status) {
      if (status.zustand === "bereit") zeile(PRUEFUNG_VERBINDUNG, "OK");
      else zeile(PRUEFUNG_VERBINDUNG, "Fehler", `Zustand ${status.zustand}${status.letzterFehler ? `: ${status.letzterFehler}` : ""}`);
      if (status.serverInfo) {
        if (status.schemaWarnung) zeile(PRUEFUNG_SCHEMA, "Fehler", status.schemaWarnung);
        else zeile(PRUEFUNG_SCHEMA, "OK");
      }
    }

    // --- Player und Queue (lesend)
    await lauf(MA_BEFEHLE.playerAlle, async () => {
      const eigene = await w.alleEigenenPlayer();
      if (eigene.length === 0) throw new Error("Der Lautsprecher des Kindes fehlt in players/all (Player-Filter/ID prüfen).");
    });
    const player: MaPlayer | undefined = await lauf(MA_BEFEHLE.playerHolen, () => w.player(playerId));
    let queueId = playerId;
    try {
      const queue = await w.aktiveQueue(playerId);
      zeile(MA_BEFEHLE.aktiveQueue, "OK");
      if (queue && queue.queue_id === playerId) {
        zeile(PRUEFUNG_QUEUE_ID, "OK");
      } else {
        zeile(PRUEFUNG_QUEUE_ID, "Fehler", queue ? "Die aktive Queue-ID weicht von der Player-ID ab." : "MA meldet keine aktive Queue für den Player.");
      }
      if (queue?.queue_id) queueId = queue.queue_id;
    } catch (e) {
      zeile(MA_BEFEHLE.aktiveQueue, "Fehler", text(e));
      zeile(PRUEFUNG_QUEUE_ID, "Fehler", "konnte nicht geprüft werden (get_active_queue fehlgeschlagen)");
    }
    await lauf(MA_BEFEHLE.queueHolen, () => w.queue(queueId));
    await lauf(MA_BEFEHLE.queueElemente, () => w.queueElemente(queueId, 10, 0));

    // --- Bibliothek (lesend, ungefiltert für die in_library-Prüfung)
    const roh: MaMedienElement[] = [];
    let bibliothekOk = true;
    const holeListe = async (befehl: string) => {
      const ergebnis = await lauf(befehl, async () => {
        const r = await client.anfrager.sende<unknown>(befehl, { limit: 500, offset: 0 });
        return Array.isArray(r) ? (r as MaMedienElement[]) : [];
      });
      if (ergebnis === undefined) bibliothekOk = false;
      else roh.push(...ergebnis);
      return ergebnis ?? [];
    };
    const interpreten = await holeListe(MA_BEFEHLE.bibliothekInterpreten);
    const alben = await holeListe(MA_BEFEHLE.bibliothekAlben);
    await holeListe(MA_BEFEHLE.bibliothekHoerbuecher);

    const mitMappings = roh.filter((e) => Array.isArray(e.provider_mappings) && e.provider_mappings.length > 0);
    if (!bibliothekOk) {
      zeile(PRUEFUNG_IN_LIBRARY, "Fehler", "konnte nicht geprüft werden (Bibliotheksliste fehlgeschlagen)");
    } else if (mitMappings.length === 0) {
      zeile(PRUEFUNG_IN_LIBRARY, "übersprungen", "Bibliothek leer oder ohne provider_mappings");
    } else if (mitMappings.some((e) => e.provider_mappings!.some((m) => typeof m.in_library === "boolean"))) {
      zeile(PRUEFUNG_IN_LIBRARY, "OK");
    } else {
      zeile(PRUEFUNG_IN_LIBRARY, "Fehler", "provider_mappings enthalten kein in_library – der Bibliotheksfilter zeigt deshalb nichts an (sichere Voreinstellung).");
    }
    const eigene = filtereBibliothek(roh, client.kind.providerInstance);
    bibliotheken.set(kindId, bibliothekOk ? new Set(eigene.map((e) => e.uri)) : null);

    const ersterInterpret = filtereBibliothek(interpreten, client.kind.providerInstance)[0] ?? interpreten[0];
    if (ersterInterpret) {
      await lauf(MA_BEFEHLE.albenEinesInterpreten, () => client.bibliothek.albenEinesInterpreten(ersterInterpret.item_id, ersterInterpret.provider));
    } else {
      zeile(MA_BEFEHLE.albenEinesInterpreten, "übersprungen", "kein Interpret in der Bibliothek");
    }
    const erstesAlbum = filtereBibliothek(alben, client.kind.providerInstance)[0] ?? alben[0];
    if (erstesAlbum) {
      await lauf(MA_BEFEHLE.titelEinesAlbums, () => client.bibliothek.titelEinesAlbums(erstesAlbum.item_id, erstesAlbum.provider));
    } else {
      zeile(MA_BEFEHLE.titelEinesAlbums, "übersprungen", "kein Album in der Bibliothek");
    }

    // --- Suche und Element per URI (lesend)
    const suche = await lauf(MA_BEFEHLE.suche, () =>
      client.suche.suche(optionen.suchbegriff ?? "a", { mediaTypes: ["artist", "album", "audiobook"], limit: 5 }),
    );
    const beispielUri = eigene[0]?.uri ?? suche?.albums[0]?.uri ?? suche?.audiobooks[0]?.uri ?? suche?.artists[0]?.uri;
    if (beispielUri) {
      await lauf(MA_BEFEHLE.elementPerUri, () => client.suche.elementPerUri(beispielUri));
    } else {
      zeile(MA_BEFEHLE.elementPerUri, "übersprungen", "kein Beispielelement der eigenen Quelle gefunden");
    }
    await lauf(MA_BEFEHLE.zuletztGespielt, () => client.bibliothek.zuletztGespielt(5));
    await lauf(MA_BEFEHLE.inBearbeitung, () => client.bibliothek.inBearbeitung(5));

    // --- Steuernde Befehle (nur Opt-in)
    const autoplay = autoplayBefehl(status?.serverInfo?.schemaVersion);
    if (!optIn) {
      for (const b of [MA_BEFEHLE.lautstaerkeSetzen, autoplay, MA_BEFEHLE.abspielen, MA_BEFEHLE.springen, MA_BEFEHLE.playPause, MA_BEFEHLE.stopp]) {
        zeile(b, "übersprungen", GRUND_OPT_IN);
      }
    } else {
      const lautstaerke = player?.volume_level;
      if (typeof lautstaerke === "number" && Number.isInteger(lautstaerke)) {
        await lauf(MA_BEFEHLE.lautstaerkeSetzen, () => w.lautstaerkeSetzen(playerId, lautstaerke));
      } else {
        zeile(MA_BEFEHLE.lautstaerkeSetzen, "übersprungen", "aktuelle Lautstärke unbekannt – wird nicht verändert");
      }
      await lauf(autoplay, () => w.autoplayAus(queueId));
      const testUri = optionen.testMedienUri;
      if (testUri) {
        const gestartet = await lauf(MA_BEFEHLE.abspielen, async () => {
          await w.abspielen(queueId, testUri);
          return true;
        });
        if (gestartet) {
          await lauf(MA_BEFEHLE.springen, () => w.springen(queueId, 0));
          await lauf(MA_BEFEHLE.playPause, async () => {
            await w.playPause(queueId);
            await w.playPause(queueId);
          });
          await lauf(MA_BEFEHLE.stopp, () => w.stopp(queueId));
        } else {
          for (const b of [MA_BEFEHLE.springen, MA_BEFEHLE.playPause, MA_BEFEHLE.stopp]) zeile(b, "übersprungen", "Abspieltest fehlgeschlagen");
        }
      } else {
        for (const b of [MA_BEFEHLE.abspielen, MA_BEFEHLE.springen, MA_BEFEHLE.playPause, MA_BEFEHLE.stopp]) {
          zeile(b, "übersprungen", "keine Test-Medien-URI angegeben");
        }
      }
    }
    zeile(MA_BEFEHLE.weiter, "übersprungen", "würde die laufende Wiedergabe verändern");
    zeile(MA_BEFEHLE.zurueck, "übersprungen", "würde die laufende Wiedergabe verändern");
    zeile(MA_BEFEHLE.favoritSetzen, "übersprungen", "O4: Schreibweg ins Kinderprofil erst vom Inhaber zu bestätigen");
    zeile(MA_BEFEHLE.favoritEntfernen, "übersprungen", "O4: Schreibweg ins Kinderprofil erst vom Inhaber zu bestätigen");
  }

  // --- Bibliotheksfilter unterscheidet Kinder
  const allgemein = (befehl: string, status: DiagnoseStatus, fehlertext?: string) => {
    zeilen.push(fehlertext === undefined ? { befehl, bereich: "allgemein", kindId: null, status } : { befehl, bereich: "allgemein", kindId: null, status, fehlertext: text(fehlertext) });
  };
  const mengen = [...bibliotheken.entries()];
  if (mengen.length < 2) {
    allgemein(PRUEFUNG_FILTER, "übersprungen", "weniger als zwei Kinder konfiguriert");
  } else if (mengen.some(([, m]) => m === null)) {
    allgemein(PRUEFUNG_FILTER, "Fehler", "konnte nicht geprüft werden (Bibliotheksliste fehlgeschlagen)");
  } else {
    const gleichePaare: string[] = [];
    for (let i = 0; i < mengen.length; i++) {
      for (let j = i + 1; j < mengen.length; j++) {
        const [ia, a] = mengen[i]!;
        const [ib, b] = mengen[j]!;
        if (a!.size === b!.size && [...a!].every((u) => b!.has(u))) gleichePaare.push(`Kind ${ia + 1} und Kind ${ib + 1}`);
      }
    }
    if (gleichePaare.length === 0) allgemein(PRUEFUNG_FILTER, "OK");
    else allgemein(PRUEFUNG_FILTER, "Fehler", `identische Bibliotheksergebnisse für ${gleichePaare.join(", ")}`);
  }

  // --- Admin: music/sync
  if (!ziel.admin.konfiguriert) {
    zeilen.push({ befehl: MA_BEFEHLE.abgleich, bereich: "Admin", kindId: null, status: "übersprungen", fehlertext: "nicht konfiguriert (kein ma_admin_token)" });
  } else if (!optIn) {
    zeilen.push({ befehl: MA_BEFEHLE.abgleich, bereich: "Admin", kindId: null, status: "übersprungen", fehlertext: GRUND_OPT_IN });
  } else {
    try {
      await ziel.admin.sync();
      zeilen.push({ befehl: MA_BEFEHLE.abgleich, bereich: "Admin", kindId: null, status: "OK" });
    } catch (e) {
      zeilen.push({ befehl: MA_BEFEHLE.abgleich, bereich: "Admin", kindId: null, status: "Fehler", fehlertext: text(e) });
    }
  }
  return zeilen;
}
