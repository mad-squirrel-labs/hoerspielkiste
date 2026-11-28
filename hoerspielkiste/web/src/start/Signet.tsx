import signetUrl from "./signet.svg";

/** Dekoratives Signet (Kiste mit drei Schallwellen, eigens für dieses Projekt erstellt). Der Produktname steht daneben als Text. */
export function Signet() {
  return <img className="signet" src={signetUrl} alt="" width={48} height={48} />;
}
