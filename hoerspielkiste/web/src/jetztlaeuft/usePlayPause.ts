import { useCallback, useEffect, useRef, useState } from "react";
import type { KindId, WiedergabeZustand } from "../../../src/shared/api-typen";
import { useApp } from "../gemeinsam/kontext";

/**
 * Nach einer längeren Pause stoppt Music Assistant den Lautsprecher; Play startet die Folge dann neu
 * und springt an die gemerkte Stelle. Das dauert einige Sekunden. Damit ein zweiter Druck in dieser
 * Zeit nicht wieder auf Pause schaltet, ist der Knopf bis zur Bestätigung gesperrt und zeigt „lädt“.
 */
export const PLAY_PAUSE_WARTEZEIT_MS = 15_000;

/** Ziel des Umschaltens: aus „spielt“ wird „pausiert“, aus allem anderen „spielt“. */
export function zielNachUmschalten(zustand: WiedergabeZustand | undefined): "spielt" | "pausiert" {
  return zustand === "spielt" ? "pausiert" : "spielt";
}

/** true, sobald der gemeldete Zustand das Ziel erreicht hat (bei Pause zählt auch „gestoppt“). */
export function zielErreicht(ziel: "spielt" | "pausiert", zustand: WiedergabeZustand | undefined): boolean {
  return ziel === "spielt" ? zustand === "spielt" : zustand === "pausiert" || zustand === "gestoppt";
}

export function usePlayPause(kind: KindId): { umschalten: () => void; wartet: boolean } {
  const { api, live } = useApp();
  const zustand = live.stati[kind]?.zustand;
  const [ziel, setZiel] = useState<"spielt" | "pausiert" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const beenden = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setZiel(null);
  }, []);

  useEffect(() => {
    if (ziel !== null && zielErreicht(ziel, zustand)) beenden();
  }, [ziel, zustand, beenden]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const umschalten = useCallback(() => {
    if (ziel !== null) return;
    setZiel(zielNachUmschalten(zustand));
    timer.current = setTimeout(beenden, PLAY_PAUSE_WARTEZEIT_MS);
    api("steuerung", { kind, anfrage: { aktion: "play_pause" } }).catch((e: unknown) => {
      beenden();
      live.meldeFehler(e);
    });
  }, [api, beenden, kind, live, ziel, zustand]);

  return { umschalten, wartet: ziel !== null };
}
