import { useCallback, useEffect, useMemo, useState } from "react";
import type { KonfigurationAntwort } from "../../src/shared/api-typen";
import { Elternbereich } from "./eltern/Elternbereich";
import { Folgenliste } from "./folgen/Folgenliste";
import { erstelleApi } from "./gemeinsam/api/logik";
import type { EventQuelleKlasse } from "./gemeinsam/api/live";
import { useDaten } from "./gemeinsam/api/useDaten";
import { pruefeKonfiguration } from "./gemeinsam/konfiguration";
import { AnsichtsTitel, ZustandsFlaeche } from "./gemeinsam/komponenten";
import { AppKontext, useApp, type AppKontextWert } from "./gemeinsam/kontext";
import { parseHash, routeGueltig, routeZuHash, type Route } from "./gemeinsam/navigation";
import { useLive } from "./jetztlaeuft/useLive";
import { Kinderbereich } from "./kind/Kinderbereich";
import { leseGeraetestart, startRoute } from "./start/logik";
import { Startbildschirm } from "./start/Startbildschirm";

const standardHolen: typeof fetch = (...args) => fetch(...args);
const standardEventQuelle: EventQuelleKlasse | undefined =
  typeof EventSource === "undefined" ? undefined : (EventSource as unknown as EventQuelleKlasse);

function standardSpeicher(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export interface AppProps {
  holen?: typeof fetch;
  EventQuelle?: EventQuelleKlasse | undefined;
  speicher?: Storage | null;
}

/** Startroute: gemerkter Gerätestart vor Hash (siehe start/logik.ts), sonst gültiger Hash, sonst Startbildschirm. */
function ermittleStartRoute(k: KonfigurationAntwort, speicher: Storage | null): Route {
  const ids = k.kinder.map((x) => x.id);
  const ausHash = parseHash(window.location.hash);
  return startRoute(ausHash && routeGueltig(ausHash, ids) ? ausHash : null, leseGeraetestart(speicher, ids));
}

function Ansicht({ route }: { route: Route }) {
  const { konfiguration } = useApp();
  if (route.seite === "eltern") return <Elternbereich />;
  if (route.seite === "start") return <Startbildschirm />;
  const kind = konfiguration.kinder.find((k) => k.id === route.kind);
  if (!kind) return <Startbildschirm />;
  if (route.seite === "folgen") return <Folgenliste kind={kind} uri={route.uri} />;
  return <Kinderbereich kind={kind} ansicht={route.ansicht} />;
}

function AppGeladen({ konfiguration: geladen, api, EventQuelle, speicher }: { konfiguration: KonfigurationAntwort; api: AppKontextWert["api"]; EventQuelle: EventQuelleKlasse | undefined; speicher: Storage | null }) {
  const [konfiguration, setKonfiguration] = useState(geladen);
  const setzeFoto = useCallback((kind: number, fotoUrl: string | undefined) => {
    setKonfiguration((k) => ({
      ...k,
      kinder: k.kinder.map((x) => {
        if (x.id !== kind) return x;
        const { fotoUrl: _alt, ...rest } = x;
        return fotoUrl ? { ...rest, fotoUrl } : rest;
      }),
    }));
  }, []);
  const ids = useMemo(() => konfiguration.kinder.map((k) => k.id), [konfiguration]);
  const [route, setRoute] = useState<Route>(() => ermittleStartRoute(konfiguration, speicher));
  const live = useLive(api, ids, EventQuelle);

  useEffect(() => {
    const ziel = routeZuHash(route);
    if (window.location.hash !== ziel) window.history.replaceState(null, "", ziel);
    // Nur beim ersten Rendern: Hash an die Startroute angleichen.
  }, []);

  useEffect(() => {
    const geaendert = () => {
      const r = parseHash(window.location.hash);
      setRoute(r && routeGueltig(r, ids) ? r : { seite: "start" });
    };
    window.addEventListener("hashchange", geaendert);
    return () => window.removeEventListener("hashchange", geaendert);
  }, [ids]);

  const navigiere = useCallback((r: Route) => {
    const ziel = routeZuHash(r);
    if (window.location.hash !== ziel) window.history.pushState(null, "", ziel);
    setRoute(r);
  }, []);

  const wert: AppKontextWert = { api, konfiguration, live, navigiere, speicher, setzeFoto };
  return (
    <AppKontext.Provider value={wert}>
      <Ansicht key={routeZuHash(route)} route={route} />
    </AppKontext.Provider>
  );
}

export function App({ holen = standardHolen, EventQuelle = standardEventQuelle, speicher = standardSpeicher() }: AppProps) {
  const api = useMemo(() => erstelleApi(holen), [holen]);
  const laden = useCallback(async () => pruefeKonfiguration(await api("konfiguration")), [api]);
  const { zustand, neuLaden } = useDaten(laden, (k) => k.kinder.length === 0, "konfiguration");

  if (zustand.art === "daten") {
    return <AppGeladen konfiguration={zustand.daten} api={api} EventQuelle={EventQuelle} speicher={speicher} />;
  }
  return (
    <div className="seite">
      <header className="kopf">
        <AnsichtsTitel className="wortmarke">Hörspielkiste</AnsichtsTitel>
      </header>
      <main>
        {zustand.art === "laden" && <ZustandsFlaeche art="laden" />}
        {zustand.art === "fehler" && <ZustandsFlaeche art="fehler" onWiederholen={neuLaden} />}
        {zustand.art === "leer" && (
          <ZustandsFlaeche art="leer" leerTitel="Hier ist noch Platz für Kinder." leerHilfe="In den App-Optionen ist noch kein Kind eingetragen." />
        )}
      </main>
    </div>
  );
}
