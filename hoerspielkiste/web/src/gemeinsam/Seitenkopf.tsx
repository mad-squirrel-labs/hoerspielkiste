import type { ReactNode } from "react";
import { AnsichtsTitel } from "./komponenten";

/**
 * Seitenkopf wie im Familienplaner: große, fette Überschrift links mit Unterzeile.
 * Mit `zurueck` stehen Zurück und Aktionen in einer eigenen Zeile darüber, damit der Titel
 * auch auf schmalen Handys die volle Breite hat. Ohne `zurueck` stehen die Aktionen rechts neben dem Titel.
 */
export function Seitenkopf({
  titel,
  untertitel,
  fotoUrl,
  zurueck,
  aktionen,
}: {
  titel: string;
  untertitel?: string;
  fotoUrl?: string;
  zurueck?: ReactNode;
  aktionen?: ReactNode;
}) {
  const titelzeile = (
    <div className="kopf__titelzeile">
      {fotoUrl && <img className="kopf__foto" src={fotoUrl} alt="" />}
      <div className="kopf__text">
        <AnsichtsTitel className="kopf__titel">{titel}</AnsichtsTitel>
        {untertitel && <p className="kopf__untertitel">{untertitel}</p>}
      </div>
    </div>
  );
  if (zurueck) {
    return (
      <header className="kopf kopf--mit-leiste">
        <div className="kopf__leiste">
          {zurueck}
          <span className="kopf__luecke" />
          {aktionen}
        </div>
        {titelzeile}
      </header>
    );
  }
  return (
    <header className="kopf">
      {titelzeile}
      {aktionen && <div className="kopf__aktionen">{aktionen}</div>}
    </header>
  );
}
