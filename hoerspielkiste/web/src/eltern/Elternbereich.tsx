import { useCallback, useEffect, useRef, useState } from "react";
import type { DiagnoseAntwort, ElternStatusAntwort, KindId, NotStoppAntwort } from "../../../src/shared/api-typen";
import { alsApiFehler, technischerText, type ApiFehler } from "../gemeinsam/api/logik";
import { useDaten, type DatenZustand } from "../gemeinsam/api/useDaten";
import { HinweisFlaeche, SymbolKnopf, ZustandsFlaeche } from "../gemeinsam/komponenten";
import { Seitenkopf } from "../gemeinsam/Seitenkopf";
import { useApp } from "../gemeinsam/kontext";
import { leseGeraetestart, schreibeGeraetestart } from "../start/logik";
import { BestaetigungsDialog } from "./BestaetigungsDialog";
import { PinEingabe } from "./PinEingabe";
import { verkleinereFoto } from "./foto";
import { initiale } from "../start/logik";
import { ELTERN_TEXTE, erreichbarText, schemaWarnung, sitzungsAblauf, tokenWarnText, tokenWarnungen } from "./logik";

type Sitzung =
  | { art: "laden" }
  | { art: "fehler" }
  | { art: "pin"; fehler: string | null; versuch: number; sendet: boolean; abgelaufen?: boolean }
  /** `ablauf` (ms): Zeitpunkt, zu dem der Browser den Bereich selbst schließt; null ohne PIN. */
  | { art: "offen"; pinGesetzt: boolean; ablauf: number | null };

function Fakt({ titel, wert }: { titel: string; wert: string }) {
  return (
    <div className="fakt">
      <dt className="fakt__titel">{titel}</dt>
      <dd className="fakt__wert">{wert}</dd>
    </div>
  );
}

/** Fotos der Kinder: hochladen (vorher im Browser verkleinert), ersetzen, entfernen. Gespeichert nur auf dem Pi. */
function FotoSektion() {
  const { api, konfiguration, setzeFoto } = useApp();
  const [laeuft, setLaeuft] = useState<KindId | null>(null);
  const [meldung, setMeldung] = useState<string>("");

  const hochladen = async (kind: KindId, datei: File | undefined) => {
    if (!datei) return;
    setLaeuft(kind);
    setMeldung("");
    try {
      const daten = await verkleinereFoto(datei);
      const antwort = await api("fotoHochladen", { kind, anfrage: { daten } });
      setzeFoto(kind, antwort.fotoUrl);
      setMeldung("Foto gespeichert.");
    } catch (e) {
      setMeldung(e instanceof Error && !("code" in e) ? e.message : technischerText(e));
    } finally {
      setLaeuft(null);
    }
  };

  const entfernen = async (kind: KindId) => {
    setLaeuft(kind);
    setMeldung("");
    try {
      await api("fotoLoeschen", { kind });
      setzeFoto(kind, undefined);
      setMeldung("Foto entfernt.");
    } catch (e) {
      setMeldung(technischerText(e));
    } finally {
      setLaeuft(null);
    }
  };

  return (
    <>
      <p className="eltern__erklaerung">Das Foto erscheint auf dem Startbildschirm und oben im Bereich des Kindes. Es wird nur auf dem Pi gespeichert.</p>
      <ul className="fotoliste">
        {konfiguration.kinder.map((k) => (
          <li key={k.id} className="fotoliste__eintrag">
            {k.fotoUrl ? (
              <img className="fotoliste__bild" src={k.fotoUrl} alt={`Foto von ${k.name}`} />
            ) : (
              <span className="fotoliste__bild fotoliste__bild--leer" aria-hidden="true">
                {initiale(k.name)}
              </span>
            )}
            <span className="fotoliste__name">{k.name}</span>
            <label className={`ziel knopf knopf--primaer${laeuft !== null ? " knopf--deaktiviert" : ""}`}>
              {k.fotoUrl ? "Foto ersetzen" : "Foto wählen"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="unsichtbar"
                aria-label={`Foto wählen für ${k.name}`}
                disabled={laeuft !== null}
                onChange={(e) => {
                  void hochladen(k.id, e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            {k.fotoUrl && (
              <button type="button" className="ziel knopf" disabled={laeuft !== null} onClick={() => void entfernen(k.id)}>
                Foto entfernen
              </button>
            )}
          </li>
        ))}
      </ul>
      <p aria-live="polite" className="eltern__meldung">
        {laeuft !== null ? "Foto wird gespeichert …" : meldung}
      </p>
    </>
  );
}

function StatusSektion({ zustand, neuLaden }: { zustand: DatenZustand<ElternStatusAntwort>; neuLaden: () => void }) {
  if (zustand.art === "laden") return <ZustandsFlaeche art="laden" />;
  if (zustand.art !== "daten") return <ZustandsFlaeche art="fehler" onWiederholen={neuLaden} />;
  const s = zustand.daten;
  return (
    <dl className="fakten">
      <Fakt titel="Music Assistant" wert={erreichbarText(s.ma?.verbunden)} />
      {(Array.isArray(s.player) ? s.player : []).map((p) => (
        <Fakt key={p.kind} titel={`Lautsprecher ${p.name}`} wert={erreichbarText(p.erreichbar)} />
      ))}
      <Fakt titel="MA-Version" wert={s.ma?.serverVersion ?? "Unbekannt"} />
      <Fakt titel="App-Version" wert={s.app?.version ?? "Unbekannt"} />
    </dl>
  );
}

type DiagnoseZustand = { art: "bereit" } | DatenZustand<DiagnoseAntwort>;

/** Technische Details je Befehl: natives, initial geschlossenes details/summary (Tastatur und Screenreader nativ). */
function DiagnoseDetail({ id, befehl, detail }: { id: string; befehl: string; detail: string }) {
  return (
    <details className="details">
      <summary className="ziel details__knopf">{`Technische Details zu ${befehl}`}</summary>
      <p id={id} className="technisch">
        {detail}
      </p>
    </details>
  );
}

function DiagnoseSektion({ zustand, starten, kindName }: { zustand: DiagnoseZustand; starten: () => void; kindName: (k: KindId | null) => string }) {
  const knopf = (text: string) => (
    <button type="button" className="ziel knopf knopf--primaer knopf--breit" onClick={starten}>
      {text}
    </button>
  );
  if (zustand.art === "bereit")
    return (
      <>
        <p className="eltern__meldung">Prüft die Befehle an Music Assistant. Steuert keine Lautsprecher.</p>
        {knopf("Diagnose starten")}
      </>
    );
  if (zustand.art === "laden") return <ZustandsFlaeche art="laden" />;
  if (zustand.art === "fehler") return <ZustandsFlaeche art="fehler" onWiederholen={starten} />;
  if (zustand.art === "leer")
    return (
      <>
        <ZustandsFlaeche art="leer" leerTitel="Noch keine Prüfungen vorhanden." />
        {knopf("Diagnose erneut starten")}
      </>
    );
  return (
    <>
    {knopf("Diagnose erneut starten")}
    <table className="diagnose">
      <thead>
        <tr>
          <th scope="col">Befehl</th>
          <th scope="col">Status</th>
          <th scope="col">Detail</th>
        </tr>
      </thead>
      <tbody>
        {zustand.daten.pruefungen.map((p, i) => (
          <tr key={`${p.befehl}-${p.kind ?? "x"}-${i}`}>
            <td data-label="Befehl">
              <code>{p.befehl}</code>
              {p.kind !== null && <span className="diagnose__kind"> · {kindName(p.kind)}</span>}
            </td>
            <td data-label="Status">
              <span className={`chip ${p.ok ? "chip--ok" : "chip--fehler"}`}>{p.ok ? "OK" : "Fehler"}</span>
            </td>
            <td data-label="Detail">
              {p.detail ? (
                <DiagnoseDetail id={`diagnose-detail-${i}`} befehl={p.befehl} detail={p.detail} />
              ) : (
                "–"
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
    </>
  );
}

function ElternInhalt({ pinGesetzt, onAbgelaufen }: { pinGesetzt: boolean; onAbgelaufen: () => void }) {
  const { api, konfiguration, speicher } = useApp();
  const [fehlerListe, setFehlerListe] = useState<string[]>([]);
  const [startWahl, setStartWahl] = useState<KindId | null>(() =>
    leseGeraetestart(speicher, konfiguration.kinder.map((k) => k.id)),
  );
  const [dialog, setDialog] = useState(false);
  const [stoppt, setStoppt] = useState(false);
  const [stoppErgebnis, setStoppErgebnis] = useState<NotStoppAntwort | null>(null);
  const [abgleich, setAbgleich] = useState<"bereit" | "laeuft" | "gestartet">("bereit");
  const [abgleichGrund, setAbgleichGrund] = useState<string | null>(null);

  const merke = useCallback(
    (f: unknown): ApiFehler => {
      const fehler = alsApiFehler(f);
      if (fehler.code === "PIN_ERFORDERLICH") onAbgelaufen();
      setFehlerListe((alt) => [...alt, technischerText(fehler)]);
      return fehler;
    },
    [onAbgelaufen],
  );

  const ladeStatus = useCallback(
    () =>
      api("elternStatus").catch((e: unknown) => {
        throw merke(e);
      }),
    [api, merke],
  );
  const status = useDaten(ladeStatus, () => false, "status");

  // Diagnose nur auf ausdrückliche Aktion: sie schickt viele Befehle an Music Assistant.
  const [diagnose, setDiagnose] = useState<DiagnoseZustand>({ art: "bereit" });
  const diagnoseLauf = useRef(0);
  useEffect(
    () => () => {
      diagnoseLauf.current++;
    },
    [],
  );
  const starteDiagnose = () => {
    const lauf = ++diagnoseLauf.current;
    setDiagnose({ art: "laden" });
    api("diagnose").then(
      (d) => {
        if (lauf !== diagnoseLauf.current) return;
        setDiagnose(!Array.isArray(d.pruefungen) || d.pruefungen.length === 0 ? { art: "leer" } : { art: "daten", daten: d });
      },
      (e: unknown) => {
        if (lauf !== diagnoseLauf.current) return;
        setDiagnose({ art: "fehler", fehler: merke(e) });
      },
    );
  };

  const kindName = (k: KindId | null) => konfiguration.kinder.find((x) => x.id === k)?.name ?? (k === null ? "" : `#${k}`);

  const waehle = (kind: KindId | null) => {
    if (schreibeGeraetestart(speicher, kind)) setStartWahl(kind);
  };

  const notStopp = () => {
    setStoppt(true);
    api("notStopp").then(
      (a) => {
        setStoppErgebnis(a);
        setStoppt(false);
        setDialog(false);
      },
      (e: unknown) => {
        merke(e);
        setStoppt(false);
        setDialog(false);
      },
    );
  };

  const abgleichen = () => {
    setAbgleich("laeuft");
    api("abgleich").then(
      (a) => {
        if (a.gestartet) {
          setAbgleich("gestartet");
        } else {
          setAbgleichGrund(a.grund);
          setAbgleich("bereit");
        }
      },
      (e: unknown) => {
        merke(e);
        setAbgleich("bereit");
      },
    );
  };

  const statusDaten = status.zustand.art === "daten" ? status.zustand.daten : null;
  const warnungen = statusDaten ? tokenWarnungen(statusDaten, konfiguration.kinder, Date.now()) : [];
  const schema = statusDaten ? schemaWarnung(statusDaten) : false;

  return (
    <div className="eltern">
      {!pinGesetzt && (
        <HinweisFlaeche variante="warnung" titel={ELTERN_TEXTE.pinSetzenTitel}>
          <p>{statusDaten?.sicherheitsHinweis ?? ELTERN_TEXTE.pinSetzenText}</p>
        </HinweisFlaeche>
      )}
      <section className="eltern__sektion" aria-labelledby="s-status">
        <h2 id="s-status" className="sektionstitel">
          Status
        </h2>
        <StatusSektion zustand={status.zustand} neuLaden={status.neuLaden} />
      </section>

      <section className="eltern__sektion" aria-labelledby="s-diagnose">
        <h2 id="s-diagnose" className="sektionstitel">
          Diagnose
        </h2>
        <DiagnoseSektion zustand={diagnose} starten={starteDiagnose} kindName={kindName} />
      </section>

      <section className="eltern__sektion" aria-labelledby="s-start">
        <h2 id="s-start" className="sektionstitel">
          Gerätestart
        </h2>
        <fieldset className="auswahl">
          <legend className="auswahl__legende">Dieses Gerät startet mit</legend>
          {[{ id: null as KindId | null, text: "Startbildschirm" }, ...konfiguration.kinder.map((k) => ({ id: k.id as KindId | null, text: k.name }))].map((o) => (
            <label key={o.id ?? "start"} className="ziel auswahl__option">
              <input type="radio" name="geraetestart" checked={startWahl === o.id} onChange={() => waehle(o.id)} />
              <span>{o.text}</span>
            </label>
          ))}
        </fieldset>
      </section>

      <section className="eltern__sektion" aria-labelledby="s-fotos">
        <h2 id="s-fotos" className="sektionstitel">
          Fotos der Kinder
        </h2>
        <FotoSektion />
      </section>

      <section className="eltern__sektion" aria-labelledby="s-favoriten">
        <h2 id="s-favoriten" className="sektionstitel">
          Favoriten
        </h2>
        {konfiguration.abgleichVerfuegbar ? (
          <>
            <button type="button" className="ziel knopf knopf--primaer knopf--breit" onClick={abgleichen} disabled={abgleich === "laeuft"}>
              Favoriten jetzt abgleichen
            </button>
            <p aria-live="polite" className="eltern__meldung">
              {abgleich === "gestartet" ? "Abgleich gestartet." : abgleich === "laeuft" ? "Abgleich wird gestartet …" : (abgleichGrund ?? "")}
            </p>
          </>
        ) : (
          <HinweisFlaeche variante="info" titel={ELTERN_TEXTE.abgleichNichtMoeglich}>
            {konfiguration.abgleichHinweis && <p>{konfiguration.abgleichHinweis}</p>}
          </HinweisFlaeche>
        )}
      </section>

      <section className="eltern__sektion eltern__sektion--gefahr" aria-labelledby="s-stopp">
        <h2 id="s-stopp" className="sektionstitel">
          Not-Stopp
        </h2>
        <button type="button" className="ziel knopf knopf--gefahr knopf--breit" onClick={() => setDialog(true)}>
          Beide Lautsprecher stoppen
        </button>
        {stoppErgebnis && (
          <ul className="eltern__liste" aria-live="polite">
            {(Array.isArray(stoppErgebnis.ergebnisse) ? stoppErgebnis.ergebnisse : []).map((e) => (
              <li key={e.kind}>
                {kindName(e.kind)}: {e.gestoppt ? "Angehalten" : `Nicht angehalten${e.nachricht ? ` – ${e.nachricht}` : ""}`}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="eltern__sektion" aria-labelledby="s-hinweise">
        <h2 id="s-hinweise" className="sektionstitel">
          Hinweise
        </h2>
        {schema && (
          <HinweisFlaeche variante="warnung" titel={ELTERN_TEXTE.schemaTitel}>
            <p>
              Die Schema-Version {statusDaten?.ma?.schemaVersion ?? "?"} von Music Assistant liegt außerhalb des getesteten Bereichs.
            </p>
          </HinweisFlaeche>
        )}
        {warnungen.length > 0 && (
          <HinweisFlaeche variante="warnung" titel={ELTERN_TEXTE.tokenTitel}>
            {warnungen.map((w) => (
              <p key={w.kind}>{tokenWarnText(w)}</p>
            ))}
          </HinweisFlaeche>
        )}
        {!schema && warnungen.length === 0 && <p className="eltern__meldung">Keine Warnungen.</p>}
        <details className="details">
          <summary className="ziel">Technische Details anzeigen</summary>
          {fehlerListe.length > 0 ? (
            <ul className="eltern__liste technisch">
              {fehlerListe.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          ) : (
            <p className="technisch">Keine Fehler gemeldet.</p>
          )}
        </details>
      </section>

      {dialog && (
        <BestaetigungsDialog
          titel="Beide Lautsprecher anhalten?"
          bestaetigenText="Jetzt anhalten"
          laeuftText="Wird angehalten …"
          laeuft={stoppt}
          onAbbrechen={() => setDialog(false)}
          onBestaetigen={notStopp}
        />
      )}
    </div>
  );
}

export function Elternbereich() {
  const { api, navigiere } = useApp();
  const [sitzung, setSitzung] = useState<Sitzung>({ art: "laden" });
  const [runde, setRunde] = useState(0);

  useEffect(() => {
    let aktiv = true;
    setSitzung({ art: "laden" });
    api("elternSitzung").then(
      (s) => {
        if (!aktiv) return;
        if (!s.pinErforderlich) setSitzung({ art: "offen", pinGesetzt: false, ablauf: null });
        else if (s.angemeldet) setSitzung({ art: "offen", pinGesetzt: true, ablauf: sitzungsAblauf(s.gueltigBis, Date.now()) });
        else setSitzung({ art: "pin", fehler: null, versuch: 0, sendet: false });
      },
      () => {
        if (aktiv) setSitzung({ art: "fehler" });
      },
    );
    return () => {
      aktiv = false;
    };
  }, [api, runde]);

  const anmelden = (pin: string) => {
    setSitzung((s) => (s.art === "pin" ? { ...s, sendet: true } : s));
    api("elternAnmelden", { anfrage: { pin } }).then(
      (a) => setSitzung({ art: "offen", pinGesetzt: true, ablauf: sitzungsAblauf(a.gueltigBis, Date.now()) }),
      (e: unknown) => {
        const f = alsApiFehler(e);
        const text = f.code === "ZU_VIELE_VERSUCHE" ? ELTERN_TEXTE.pinGesperrt : f.code === "PIN_FALSCH" ? ELTERN_TEXTE.pinFalsch : "Die PIN konnte gerade nicht geprüft werden.";
        setSitzung((s) => (s.art === "pin" ? { art: "pin", fehler: text, versuch: s.versuch + 1, sendet: false } : s));
      },
    );
  };

  const verlassen = () => {
    if (sitzung.art === "offen" && sitzung.pinGesetzt) api("elternAbmelden").catch(() => undefined);
    navigiere({ seite: "start" });
  };

  const abgelaufen = useCallback(() => setSitzung({ art: "pin", fehler: null, versuch: 0, sendet: false, abgelaufen: true }), []);

  // Sitzungsablauf: Der Browser schließt den Bereich selbst, ohne auf einen fehlschlagenden Aufruf zu warten.
  // Zusätzlich beim Zurückkehren in den Vordergrund prüfen (Timer laufen im Ruhezustand ggf. verspätet).
  const ablauf = sitzung.art === "offen" ? sitzung.ablauf : null;
  useEffect(() => {
    if (ablauf === null) return;
    const pruefe = () => {
      if (Date.now() >= ablauf) abgelaufen();
    };
    const timer = window.setTimeout(abgelaufen, Math.max(0, ablauf - Date.now()));
    document.addEventListener("visibilitychange", pruefe);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", pruefe);
    };
  }, [ablauf, abgelaufen]);

  return (
    <div className="seite seite--eltern">
      <Seitenkopf
        titel="Elternbereich"
        untertitel="Einstellungen und Hilfe"
        zurueck={<SymbolKnopf symbol="zurueck" label="Zum Startbildschirm" onClick={verlassen} />}
      />
      <main>
        {sitzung.art === "laden" && <ZustandsFlaeche art="laden" />}
        {sitzung.art === "fehler" && <ZustandsFlaeche art="fehler" onWiederholen={() => setRunde((r) => r + 1)} />}
        {sitzung.art === "pin" && (
          <div className="pin-karte">
            {sitzung.abgelaufen && (
              <HinweisFlaeche variante="info" titel={ELTERN_TEXTE.sitzungAbgelaufen}>
                <p>Bitte gib die PIN erneut ein.</p>
              </HinweisFlaeche>
            )}
            <PinEingabe onBestaetigen={anmelden} fehler={sitzung.fehler} versuch={sitzung.versuch} sendet={sitzung.sendet} />
          </div>
        )}
        {sitzung.art === "offen" && <ElternInhalt pinGesetzt={sitzung.pinGesetzt} onAbgelaufen={abgelaufen} />}
      </main>
    </div>
  );
}
