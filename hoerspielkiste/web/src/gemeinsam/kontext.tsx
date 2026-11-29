import { createContext, useContext } from "react";
import type { KindId, KonfigurationAntwort } from "../../../src/shared/api-typen";
import type { LiveZustand } from "../jetztlaeuft/useLive";
import type { ApiAufruf } from "./api/logik";
import type { Route } from "./navigation";

export interface AppKontextWert {
  api: ApiAufruf;
  konfiguration: KonfigurationAntwort;
  live: LiveZustand;
  navigiere: (route: Route) => void;
  speicher: Storage | null;
  /** Aktualisiert das Foto eines Kindes nach Upload/Löschen im Elternbereich (ohne Neuladen). */
  setzeFoto: (kind: KindId, fotoUrl: string | undefined) => void;
}

export const AppKontext = createContext<AppKontextWert | null>(null);

export function useApp(): AppKontextWert {
  const wert = useContext(AppKontext);
  if (!wert) throw new Error("AppKontext fehlt");
  return wert;
}
