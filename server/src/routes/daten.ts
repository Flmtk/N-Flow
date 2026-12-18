import { RECHNUNG_FEST } from "../fakturierung.js";
import { LEIH_MONTEUR, leihBuchungen } from "../leihgeraete.js";
import { randomInt } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { sql } from "../db.js";
import { protokolliere } from "../protokoll.js";
import { rechteLaden, type Recht } from "../rechte.js";
import { brauche, type Benutzer } from "../sitzung.js";
import { nachSpeichern } from "../push.js";
import { nachSpeichernAblage } from "../ablage.js";
import { nachSpeichernLager } from "../lager.js";
import { nachSpeichernWissen } from "../einsatzhilfe.js";
import { ANGEBOT_GESCHUETZT } from "../angebote.js";
import { BEDARF_GESCHUETZT, BESTELLUNG_GESCHUETZT, ER_GESCHUETZT } from "../einkauf.js";

/**
 * Gemeinsamer Datenspeicher für Büro und Monteur-App.
 * Jede Sammlung hat eigene Regeln, wer lesen, schreiben und löschen darf.
 * „eigen“ heißt: Wer das Recht „Plantafel“ nicht hat, sieht und ändert nur Datensätze mit tech = eigene ID.
 */

type Daten = Record<string, unknown>;
export type Kreis = "A" | "SB" | "RE" | "NV" | "K" | "ANG" | "W" | "B" | "ER" | "BM" | "AG";

interface Regel {
  lesen: Recht;
  schreiben: Recht;
  loeschen: Recht;
  eigen?: boolean;
  kreis?: Kreis;
  schluessel?: string;
}

export const SAMMLUNGEN: Record<string, Regel> = {
  kunden: { lesen: "eigene", schreiben: "eigene", loeschen: "admin", kreis: "K", schluessel: "nr" },
  anlagen: { lesen: "eigene", schreiben: "eigene", loeschen: "admin", kreis: "NV", schluessel: "nv" },
  auftraege: { lesen: "eigene", schreiben: "eigene", loeschen: "planung", kreis: "A", schluessel: "id" },
  berichte: { lesen: "eigene", schreiben: "eigene", loeschen: "admin", kreis: "SB", schluessel: "sb" },
  rechnungen: { lesen: "rechnungen", schreiben: "rechnungen", loeschen: "admin", kreis: "RE", schluessel: "re" },
  abwesenheiten: { lesen: "eigene", schreiben: "eigene", loeschen: "planung", eigen: true, schluessel: "id" },
  belege: { lesen: "eigene", schreiben: "eigene", loeschen: "planung", eigen: true, schluessel: "id" },
  zeiten: { lesen: "eigene", schreiben: "eigene", loeschen: "planung", eigen: true },
  bestaetigungen: { lesen: "eigene", schreiben: "eigene", loeschen: "admin", eigen: true },
  artikel: { lesen: "eigene", schreiben: "preise", loeschen: "preise" },
  arbeitsmittel: { lesen: "eigene", schreiben: "planung", loeschen: "planung" },
  fahrzeuge: { lesen: "eigene", schreiben: "eigene", loeschen: "admin", schluessel: "id" },
  mahnungen: { lesen: "rechnungen", schreiben: "rechnungen", loeschen: "admin", schluessel: "id" },
  kontakte: { lesen: "eigene", schreiben: "eigene", loeschen: "eigene" },
  einstellungen: { lesen: "eigene", schreiben: "admin", loeschen: "admin" },
  angebote: { lesen: "kalkulation", schreiben: "kalkulation", loeschen: "kalkulation", kreis: "ANG", schluessel: "nr" },
  // Einkauf: Bestellungen sieht der Monteur, dem die Lieferung gehört (tech = Empfänger).
  // Eingangsrechnungen bleiben beim Büro; der Monteur sieht die ihm zugewiesenen über /api/einkauf/meins.
  lieferanten: { lesen: "eigene", schreiben: "einkauf", loeschen: "einkauf", schluessel: "id" },
  bestellungen: { lesen: "eigene", schreiben: "eigene", loeschen: "einkauf", eigen: true, kreis: "B", schluessel: "nr" },
  eingangsrechnungen: { lesen: "einkauf", schreiben: "einkauf", loeschen: "admin", kreis: "ER", schluessel: "nr" },
  // Angebote von Lieferanten (AG-JJJJ-NNNN): Einkaufspreise, nur für den Einkauf sichtbar, nie für Monteure
  lieferangebote: { lesen: "einkauf", schreiben: "einkauf", loeschen: "einkauf", kreis: "AG", schluessel: "nr" },
  // Bedarfsmeldung: der Monteur meldet, was er braucht. Das Büro macht daraus eine Bestellung.
  bedarf: { lesen: "eigene", schreiben: "eigene", loeschen: "einkauf", eigen: true, kreis: "BM", schluessel: "nr" },
  kostenstellen: { lesen: "eigene", schreiben: "einkauf", loeschen: "admin", schluessel: "nr" },
  // Kälte: Kältemittel- und Stickstoffflaschen mit allen Wägungen. Schreiben nur, wer das
  // Wiegesystem freigeschaltet hat (oder das Büro mit Plantafel-Recht), siehe pruefe().
  flaschen: { lesen: "eigene", schreiben: "eigene", loeschen: "admin", schluessel: "id" },
  // Hausverwaltungen und Hausmeister: einmal gepflegt, an den Anlagen nur verknüpft (verw, hm).
  verwaltungen: { lesen: "eigene", schreiben: "planung", loeschen: "admin", schluessel: "id" },
  // Aufgaben vom Büro an einen Mitarbeiter (z. B. Fahrzeug zum TÜV). Der Monteur sieht nur seine und hakt sie ab.
  aufgaben: { lesen: "eigene", schreiben: "eigene", loeschen: "planung", eigen: true, schluessel: "id" },
  // Rechnungsentwürfe: frei änderbar, ohne Nummer. Erst /api/rechnungen/festschreiben macht daraus eine Rechnung.
  rechnungsentwuerfe: { lesen: "rechnungen", schreiben: "rechnungen", loeschen: "rechnungen", schluessel: "id" },
  // Leihgeräte (Notbrenner): alle sehen, wo sie sind. Monteure buchen nur Bewegungen, die Gerätekarte pflegt das Büro.
  leihgeraete: { lesen: "eigene", schreiben: "eigene", loeschen: "admin", schluessel: "id" },
};

/** Einstellungen: „preise“ (Preise, Warnungen) nur mit Recht „preise“, „allgemein“ für alle lesbar. */
function regelFuer(sammlung: string, id?: string): Regel | null {
  const r = SAMMLUNGEN[sammlung];
  if (!r) return null;
  if (sammlung === "einstellungen" && id === "preise") return { ...r, lesen: "preise", schreiben: "preise" };
  // Vorlagen (Arbeitsschritte, Textbausteine) pflegt das Büro mit dem Recht „Plantafel“
  if (sammlung === "einstellungen" && id === "vorlagen") return { ...r, schreiben: "planung" };
  // Kalkulation: Preise, interne Kosten und Textbausteine nur für die Geschäftsführung
  if (sammlung === "einstellungen" && id === "kalkulation") return { ...r, lesen: "kalkulation", schreiben: "kalkulation" };
  return r;
}

const FORMAT: Record<Kreis, (n: number, jahr: number) => string> = {
  A: (n, j) => `A-${j}-${String(n).padStart(4, "0")}`,
  SB: (n, j) => `SB-${j}-${String(n).padStart(4, "0")}`,
  RE: (n, j) => `RE-${j}-${String(n).padStart(4, "0")}`,
  NV: (n) => `NV-${String(n).padStart(5, "0")}`,
  K: (n) => `K-${10000 + n}`,
  ANG: (n, j) => `ANG-${j}-${String(n).padStart(4, "0")}`,
  W: (n, j) => `W-${j}-${String(n).padStart(3, "0")}`,
  B: (n, j) => `B-${j}-${String(n).padStart(4, "0")}`,
  ER: (n, j) => `ER-${j}-${String(n).padStart(4, "0")}`,
  BM: (n, j) => `BM-${j}-${String(n).padStart(4, "0")}`,
  AG: (n, j) => `AG-${j}-${String(n).padStart(4, "0")}`,
};
const MIT_JAHR: Record<Kreis, boolean> = { A: true, SB: true, RE: true, NV: false, K: false, ANG: true, W: true, B: true, ER: true, BM: true, AG: true };

/** Kennzahlen der Auftragsnummern je Bereich (Energie der Anlage). In den Einstellungen änderbar. */
export const KENNZAHL_STANDARD: Record<string, string> = { Gas: "17", "Wärmepumpe": "18", "Öl": "16", "Kälte": "19", Sonstige: "15", INTERN: "10" };

/**
 * Auftragsnummer = Kennzahl des Bereichs + fortlaufende Zahl, ohne Jahr: 1701, 1702 … 1799, 17100.
 * Jeder Bereich zählt für sich (Kreis „A17“, „A18“ …). Lücken sind bei Aufträgen erlaubt.
 */
export async function auftragsnummernZiehen(kz: string, anzahl: number, db: typeof sql = sql): Promise<string[]> {
  if (!/^\d{2}$/.test(kz)) throw new Error("Ungültige Kennzahl für Auftragsnummern.");
  const [z] = await db<{ letzte: number }[]>`
    insert into nummernkreise (kreis, jahr, letzte) values (${"A" + kz}, 0, ${anzahl})
    on conflict (kreis, jahr) do update set letzte = nummernkreise.letzte + ${anzahl}
    returning letzte`;
  return Array.from({ length: anzahl }, (_, i) => kz + String(z.letzte - anzahl + 1 + i).padStart(2, "0"));
}

/** Kennzahl für eine Anlage (nach ihrer Energieart), mit den Werten aus den Einstellungen. */
export async function kennzahlFuer(nv: string | undefined, db: typeof sql = sql): Promise<string> {
  const [e] = await db<{ d: Record<string, unknown> }[]>`select daten as d from daten where sammlung = 'einstellungen' and id = 'allgemein'`;
  const kz: Record<string, string> = { ...KENNZAHL_STANDARD };
  for (const [k, v] of Object.entries((e?.d?.auftragsnr ?? {}) as Record<string, unknown>)) if (/^\d{2}$/.test(String(v))) kz[k] = String(v);
  if (!nv || nv === "INTERN") return String(kz.INTERN);
  const [a] = await db<{ en: string | null }[]>`select daten->>'en' as en from daten where sammlung = 'anlagen' and id = ${nv}`;
  return String(kz[a?.en ?? "Gas"] ?? kz.Sonstige);
}

/** Eine neue Auftragsnummer für diese Anlage (Server: Störmeldung über QR, Simulation). */
export async function auftragsnummer(nv: string | undefined, db: typeof sql = sql): Promise<string> {
  const [id] = await auftragsnummernZiehen(await kennzahlFuer(nv, db), 1, db);
  return id;
}

/** Zieht fortlaufende Nummern. Rechnungsnummern nur einzeln beim Anlegen (lückenlos). */
export async function nummernZiehen(kreis: Kreis, anzahl: number, db: typeof sql = sql): Promise<string[]> {
  const jahr = MIT_JAHR[kreis] ? new Date().getFullYear() : 0;
  const [z] = await db<{ letzte: number }[]>`
    insert into nummernkreise (kreis, jahr, letzte) values (${kreis}, ${jahr}, ${anzahl})
    on conflict (kreis, jahr) do update set letzte = nummernkreise.letzte + ${anzahl}
    returning letzte`;
  const bis = z.letzte;
  return Array.from({ length: anzahl }, (_, i) => FORMAT[kreis](bis - anzahl + 1 + i, jahr || new Date().getFullYear()));
}

type Rechte = Record<Recht, boolean>;

/** Prüft fachlich, ob die Person diese Änderung machen darf. Gibt eine Fehlermeldung oder null zurück. */
function pruefe(s: string, b: Benutzer, r: Rechte, alt: Daten | null, neu: Daten): string | null {
  const ich = b.id;
  const tech = (d: Daten | null) => (d ? (d.tech as string | null | undefined) ?? null : null);

  if (SAMMLUNGEN[s].eigen && !r.planung) {
    if (alt && tech(alt) !== ich) return "Das ist nicht dein Eintrag.";
    if (tech(neu) !== ich) return "Das ist nicht dein Eintrag.";
    // Krankmeldung aus der App gilt sofort (kein Antrag). Sie bleibt dabei eine Krankmeldung.
    const krankmeldung = s === "abwesenheiten" && neu.art === "Krank" && neu.status === "genehmigt" && (!alt || alt.art === "Krank");
    if ((s === "abwesenheiten" || s === "belege") && !krankmeldung && neu.status !== ((alt?.status as string) ?? "offen")) {
      return "Genehmigen kann nur das Büro.";
    }
    if (s === "abwesenheiten" && alt?.art === "Krank" && neu.art !== "Krank") return "Eine Krankmeldung ändert nur das Büro.";
    if (s === "aufgaben") {
      if (!alt) return "Aufgaben legt das Büro an.";
      // Der Monteur darf nur abhaken (und das Abhaken zurücknehmen)
      for (const k of Object.keys({ ...alt, ...neu })) {
        if (["erledigt", "erledigtAm", "erledigtVon"].includes(k)) continue;
        if (JSON.stringify(alt[k]) !== JSON.stringify(neu[k])) return "Aufgaben ändert nur das Büro. Abhaken geht.";
      }
    }
  }
  if (s === "auftraege" && !r.planung) {
    if (alt && tech(alt) !== ich) return "Dieser Auftrag ist nicht dir zugeordnet.";
    if (tech(neu) !== null && tech(neu) !== ich) return "Aufträge anderen zuordnen kann nur das Büro.";
  }
  if (s === "berichte" && !r.berichte_pruefen) {
    if (alt && (tech(alt) !== ich || alt.status !== "neu")) return "Der Bericht ist schon im Büro in Bearbeitung.";
    if (neu.status !== "neu") return "Berichte prüfen kann nur das Büro.";
    if (tech(neu) !== ich) return "Berichte nur für dich selbst.";
  }
  if (s === "fahrzeuge" && !r.planung) {
    // Monteure dürfen an ihrem Fahrzeug nur den Lagerbestand (Auffüllen, Inventur) und den km-Stand ändern
    if (!alt || alt.fahrer !== ich) return "Fahrzeugdaten pflegt das Büro.";
    const lagerAlt = (alt.lager ?? {}) as Daten, lagerNeu = (neu.lager ?? {}) as Daten;
    const km = neu.km;
    for (const k of Object.keys(neu)) delete neu[k];
    Object.assign(neu, alt, { lager: { ...lagerAlt, bestand: lagerNeu.bestand ?? lagerAlt.bestand }, km: km ?? alt.km });
  }
  if (s === "angebote") {
    // Status und Freigabe ändern nur die Routen in angebote.ts (Vier-Augen-Prinzip)
    if (alt) {
      if (alt.status !== "entwurf") return "Eingereichte oder freigegebene Angebote können nicht mehr geändert werden. Bitte eine neue Fassung anlegen.";
      for (const k of ANGEBOT_GESCHUETZT) neu[k] = alt[k];
    } else {
      for (const k of ANGEBOT_GESCHUETZT) delete neu[k];
      Object.assign(neu, { status: "entwurf", rev: 1, erstellt: { von: b.id, name: b.name, zeit: new Date().toISOString() }, verlauf: [] });
    }
  }
  if (s === "bestellungen") {
    // Bestellen, Bestätigung und Wareneingang laufen nur über die Routen in einkauf.ts
    if (!r.einkauf) return "Bestellungen pflegt das Büro. Die Lieferung quittierst du in der App.";
    if (alt) {
      if (alt.status !== "entwurf") return "Diese Bestellung ist schon raus und kann nicht mehr geändert werden.";
      for (const k of BESTELLUNG_GESCHUETZT) neu[k] = alt[k];
    } else {
      for (const k of BESTELLUNG_GESCHUETZT) delete neu[k];
      Object.assign(neu, { status: "entwurf", erstellt: { von: b.id, name: b.name, zeit: new Date().toISOString() }, verlauf: [] });
    }
  }
  if (s === "eingangsrechnungen") {
    // Zuweisen, Prüfvermerke, Freigabe und Zahlung laufen nur über die Routen in einkauf.ts
    if (alt) {
      if (["frei", "bezahlt"].includes(String(alt.status))) return "Freigegebene Rechnungen sind gesperrt. Änderungen nur über einen Storno-Vermerk.";
      for (const k of ER_GESCHUETZT) neu[k] = alt[k];
    } else {
      for (const k of ER_GESCHUETZT) delete neu[k];
      Object.assign(neu, { status: "neu", erfasst: { von: b.id, name: b.name, zeit: new Date().toISOString() }, verlauf: [] });
    }
  }
  if (s === "lieferangebote") {
    if (alt) { neu.erfasst = alt.erfasst; neu.hinweise = alt.hinweise ?? {}; }
    else Object.assign(neu, { status: "offen", erfasst: { von: b.id, name: b.name, zeit: new Date().toISOString() }, hinweise: {}, verlauf: [] });
    if (!["offen", "angenommen", "abgelehnt"].includes(String(neu.status ?? "offen"))) return "Unbekannter Stand des Angebots.";
  }
  if (s === "bedarf") {
    // Der Monteur schreibt seine Meldung, bis das Büro entschieden hat. Danach ist sie zu.
    if (alt) {
      if (String(alt.status) !== "offen" && !r.einkauf) return "Das Büro hat die Meldung schon bearbeitet.";
      for (const k of BEDARF_GESCHUETZT) neu[k] = alt[k];
    } else {
      for (const k of BEDARF_GESCHUETZT) delete neu[k];
      Object.assign(neu, { status: "offen", erstellt: { von: b.id, name: b.name, zeit: new Date().toISOString() }, verlauf: [] });
    }
  }
  if (s === "flaschen" && !r.planung) {
    if (!b.kaelte) return "Das Wiegesystem ist für dich nicht freigeschaltet. Das macht die Administration unter Mitarbeiter.";
  }
  if (s === "flaschen") flaschenBuchungen(alt, neu);
  if (s === "rechnungen") {
    // Rechnungen entstehen nur über „Festschreiben“ und ändern sich danach nur im Zahlungsstand.
    if (!alt) return "Rechnungen entstehen über einen Rechnungsentwurf und „Festschreiben“.";
    for (const k of RECHNUNG_FEST) {
      if (JSON.stringify(neu[k] ?? null) !== JSON.stringify(alt[k] ?? null)) {
        return "Eine festgeschriebene Rechnung bleibt, wie sie ist. Bitte stornieren und neu erstellen.";
      }
    }
    const st = String(alt.status ?? ""), nst = String(neu.status ?? "");
    if (nst !== st && (["storniert", "storno"].includes(st) || !["offen", "bezahlt"].includes(nst))) {
      return st === "storniert" || st === "storno" ? "Diese Rechnung ist storniert." : "Stornieren geht nur über „Stornieren“.";
    }
  }
  if (s === "leihgeraete") {
    neu.abgerechnet = alt?.abgerechnet ?? {};
    if (!r.planung) {
      if (!alt) return "Leihgeräte legt das Büro an.";
      for (const k of Object.keys(neu)) if (!(LEIH_MONTEUR as readonly string[]).includes(k)) neu[k] = alt[k];
    }
    leihBuchungen(alt, neu);
  }
  if (s === "kunden" && !r.planung && alt) {
    // Adresse und E-Mail steuern Rechnungen und Mahnungen. Bestehende Kunden ändert nur das Büro.
    for (const k of Object.keys({ ...alt, ...neu })) {
      if (JSON.stringify(alt[k] ?? null) !== JSON.stringify(neu[k] ?? null)) return "Kundendaten ändert das Büro. Bitte dort melden.";
    }
  }
  if (s === "anlagen" && !r.planung && alt) {
    // Vertragsdaten und Pool-Zuordnung bestimmt das Büro
    for (const k of ["betreuer", "pausch", "vertrag", "zyk", "hinweise", "verw", "hm"]) neu[k] = alt[k];
  }
  return null;
}

/**
 * Wägungen einer Flasche werden nur angehängt, nie geändert oder gelöscht: sie sind der Nachweis
 * über das Kältemittel. Zwei Handys können offline gleichzeitig buchen, darum werden die Buchungen
 * hier nach ihrer ID zusammengeführt statt überschrieben. Der Inhalt ist immer die Summe der Mengen.
 */
function flaschenBuchungen(alt: Daten | null, neu: Daten): void {
  const altB = Array.isArray(alt?.buchungen) ? (alt!.buchungen as Daten[]) : [];
  const neuB = Array.isArray(neu.buchungen) ? (neu.buchungen as Daten[]) : [];
  const da = new Set(altB.map((x) => String(x.id)));
  const alle = altB.concat(neuB.filter((x) => x && typeof x === "object" && x.id && !da.has(String(x.id))));
  alle.sort((x, y) => String(x.zeit ?? "").localeCompare(String(y.zeit ?? "")));
  neu.buchungen = alle;
  neu.inhalt = Math.round(alle.reduce((s, x) => s + (Number(x.menge) || 0), 0) * 1000) / 1000;
}

interface Zeile {
  id: string;
  version: number;
  daten: Daten;
  geloescht: boolean;
  geaendert_am: string;
  geaendert_von: string;
}

const KURZ = new Set(["berichte"]);

function auswahl(s: string, kurz: boolean) {
  // Bei „kurz“ fehlen die Detaildaten der Berichte (Messwerte usw.), die Liste bleibt schlank
  return kurz && KURZ.has(s) ? sql`daten - 'daten' as daten` : sql`daten`;
}

export async function datenRouten(app: FastifyInstance): Promise<void> {
  const rechteVon = async (b: Benutzer) => (await rechteLaden())[b.rolle];

  async function lesbar(b: Benutzer, liste: string[]) {
    const r = await rechteVon(b);
    return { r, erlaubt: liste.filter((s) => SAMMLUNGEN[s] && r[SAMMLUNGEN[s].lesen]) };
  }

  async function laden(b: Benutzer, r: Rechte, s: string, kurz: boolean, seit?: string) {
    const regel = SAMMLUNGEN[s];
    const nurEigene = regel.eigen && !r.planung;
    const zeilen = await sql<Zeile[]>`
      select id, version, ${auswahl(s, kurz)}, geloescht, geaendert_am::text as geaendert_am, geaendert_von
      from daten
      where sammlung = ${s}
        ${seit ? sql`and geaendert_am > ${seit}::timestamptz` : sql`and not geloescht`}
        ${nurEigene ? sql`and daten->>'tech' = ${b.id}` : sql``}
      order by id`;
    // Einzelne Datensätze mit eigenem Leserecht (Einstellungen „preise“, „kalkulation“) nur für Berechtigte
    if (s === "einstellungen") return zeilen.filter((z) => r[regelFuer(s, z.id)!.lesen]);
    return zeilen;
  }

  app.get<{ Querystring: { s?: string; kurz?: string } }>("/api/daten", { preHandler: brauche() }, async (anfrage) => {
    const b = anfrage.benutzer!;
    const { r, erlaubt } = await lesbar(b, (anfrage.query.s ?? "").split(",").filter(Boolean));
    const [{ stand }] = await sql<{ stand: string }[]>`select clock_timestamp()::text as stand`;
    const sammlungen: Record<string, Zeile[]> = {};
    for (const s of erlaubt) sammlungen[s] = await laden(b, r, s, anfrage.query.kurz === "1");
    return { stand, sammlungen };
  });

  app.get<{ Querystring: { s?: string; seit?: string; kurz?: string } }>(
    "/api/daten/aenderungen",
    { preHandler: brauche() },
    async (anfrage, antwort) => {
      const b = anfrage.benutzer!;
      const seit = anfrage.query.seit;
      if (!seit) return antwort.code(400).send({ fehler: "seit fehlt" });
      const { r, erlaubt } = await lesbar(b, (anfrage.query.s ?? "").split(",").filter(Boolean));
      const [{ stand }] = await sql<{ stand: string }[]>`select clock_timestamp()::text as stand`;
      const sammlungen: Record<string, Zeile[]> = {};
      for (const s of erlaubt) {
        const z = await laden(b, r, s, anfrage.query.kurz === "1", seit);
        if (z.length) sammlungen[s] = z;
      }
      return { stand, sammlungen };
    },
  );

  app.get<{ Params: { s: string; id: string } }>("/api/daten/:s/:id", { preHandler: brauche() }, async (anfrage, antwort) => {
    const { s, id } = anfrage.params;
    const regel = regelFuer(s, id);
    if (!regel) return antwort.code(404).send({ fehler: "Unbekannte Sammlung." });
    const b = anfrage.benutzer!;
    const r = await rechteVon(b);
    if (!r[regel.lesen]) return antwort.code(403).send({ fehler: "Dafür fehlt die Berechtigung." });
    const [z] = await sql<Zeile[]>`
      select id, version, daten, geloescht, geaendert_am::text as geaendert_am, geaendert_von
      from daten where sammlung = ${s} and id = ${id}`;
    if (!z || z.geloescht) return antwort.code(404).send({ fehler: "Nicht gefunden." });
    if (regel.eigen && !r.planung && z.daten.tech !== b.id) return antwort.code(403).send({ fehler: "Nicht deiner." });
    return z;
  });

  /** Änderungshistorie eines Datensatzes (Migration 016): alle früheren Fassungen, neueste zuerst. Gleiche Leserechte wie der Datensatz. */
  app.get<{ Params: { s: string; id: string } }>("/api/daten/:s/:id/historie", { preHandler: brauche() }, async (anfrage, antwort) => {
    const { s, id } = anfrage.params;
    const regel = regelFuer(s, id);
    if (!regel) return antwort.code(404).send({ fehler: "Unbekannte Sammlung." });
    const b = anfrage.benutzer!;
    const r = await rechteVon(b);
    if (!r[regel.lesen]) return antwort.code(403).send({ fehler: "Dafür fehlt die Berechtigung." });
    const [z] = await sql<Zeile[]>`select id, version, daten, geloescht, geaendert_am::text as geaendert_am, geaendert_von from daten where sammlung = ${s} and id = ${id}`;
    if (regel.eigen && !r.planung && z && z.daten.tech !== b.id) return antwort.code(403).send({ fehler: "Nicht deiner." });
    const fassungen = await sql`
      select version, daten, geloescht, geaendert_am::text as geaendert_am, geaendert_von, ersetzt_am::text as ersetzt_am, ersetzt_von
      from daten_historie where sammlung = ${s} and datensatz = ${id} order by nr desc limit 300`;
    if (!z && !fassungen.length) return antwort.code(404).send({ fehler: "Nicht gefunden." });
    return { aktuell: z ?? null, fassungen };
  });

  /** Anlegen oder Ändern. Es werden nur die mitgeschickten Felder überschrieben. */
  async function speichern(b: Benutzer, s: string, id: string, teil: Daten, anlegenErlaubt: boolean) {
    const regel = regelFuer(s, id);
    if (!regel) return { code: 404, fehler: "Unbekannte Sammlung." };
    if (!teil || typeof teil !== "object" || Array.isArray(teil)) return { code: 400, fehler: "Ungültige Daten." };
    if (JSON.stringify(teil).length > 2_000_000) return { code: 413, fehler: "Datensatz zu groß. Fotos bitte als Datei hochladen." };
    const r = await rechteVon(b);
    if (!r[regel.schreiben]) return { code: 403, fehler: "Dafür fehlt die Berechtigung." };

    const erg = await sql.begin(async (tx) => {
      const [alt] = await tx<Zeile[]>`
        select id, version, daten, geloescht from daten where sammlung = ${s} and id = ${id} for update`;
      const altDaten = alt && !alt.geloescht ? alt.daten : null;
      if (!altDaten && !anlegenErlaubt) return { code: 404, fehler: "Nicht gefunden." };
      const neu: Daten = { ...(altDaten ?? {}), ...teil };
      if (regel.schluessel) neu[regel.schluessel] = id;
      // Kunden-PIN für die Historie hinter dem QR-Aufkleber
      if (s === "anlagen" && !neu.pin) neu.pin = String(randomInt(100000, 1000000));
      const fehler = pruefe(s, b, r, altDaten, neu);
      if (fehler) return { code: 403, fehler };
      // Die geschützten Felder (z. B. „nr“ bei Bestellungen und Eingangsrechnungen) setzt pruefe zurück.
      // Der Schlüssel ist aber immer die ID des Datensatzes und muss danach wieder drinstehen.
      if (regel.schluessel) neu[regel.schluessel] = id;
      try {
        const [z] = await tx<Zeile[]>`
          insert into daten (sammlung, id, daten, geaendert_von)
          values (${s}, ${id}, ${tx.json(neu as never)}, ${b.name})
          on conflict (sammlung, id) do update set
            daten = excluded.daten, version = daten.version + 1, geloescht = false,
            geaendert_am = clock_timestamp(), geaendert_von = excluded.geaendert_von
          returning id, version, daten, geloescht, geaendert_am::text as geaendert_am, geaendert_von`;
        if (!altDaten && ["kunden", "anlagen", "rechnungen", "mahnungen"].includes(s)) {
          await protokolliere(b.name, { kunden: "Kunde angelegt", anlagen: "Anlage angelegt", rechnungen: "Rechnung erstellt", mahnungen: "Mahnung erstellt" }[s]!,
            `${id}${neu.name1 ? " · " + neu.name1 : ""}`);
        } else if (s === "rechnungen" && teil.status && teil.status !== altDaten?.status) {
          await protokolliere(b.name, "Rechnung " + String(teil.status), id);
        } else if (s === "einstellungen") {
          await protokolliere(b.name, id === "preise" ? "Preise geändert" : id === "kalkulation" ? "Kalkulation: Preise und Sätze geändert" : "Einstellungen geändert", Object.keys(teil).join(", "));
        }
        return { code: 200, zeile: z, alt: altDaten };
      } catch (err) {
        if ((err as { code?: string }).code === "23505") return { code: 409, fehler: "Dieser QR-Aufkleber ist schon einer anderen Anlage zugeordnet." };
        throw err;
      }
    });
    // Mitteilungen erst nach dem Speichern, ohne auf sie zu warten
    if ("zeile" in erg && erg.zeile) {
      void nachSpeichern(s, id, erg.alt ?? null, erg.zeile.daten, b);
      void nachSpeichernAblage(s, id, erg.alt ?? null, erg.zeile.daten);
      void nachSpeichernLager(s, id, erg.zeile.daten);
      void nachSpeichernWissen(s, id, erg.zeile.daten);
    }
    return erg;
  }

  app.put<{ Params: { s: string; id: string }; Body: { daten: Daten } }>(
    "/api/daten/:s/:id",
    { preHandler: brauche() },
    async (anfrage, antwort) => {
      // Rechnungen bekommen ihre Nummer nur über POST, damit der Nummernkreis lückenlos bleibt
      const anlegen = anfrage.params.s !== "rechnungen";
      const e = await speichern(anfrage.benutzer!, anfrage.params.s, anfrage.params.id, anfrage.body?.daten, anlegen);
      return "zeile" in e ? e.zeile : antwort.code(e.code).send({ fehler: e.fehler });
    },
  );

  app.patch<{ Params: { s: string; id: string }; Body: { daten: Daten } }>(
    "/api/daten/:s/:id",
    { preHandler: brauche() },
    async (anfrage, antwort) => {
      const e = await speichern(anfrage.benutzer!, anfrage.params.s, anfrage.params.id, anfrage.body?.daten, false);
      return "zeile" in e ? e.zeile : antwort.code(e.code).send({ fehler: e.fehler });
    },
  );

  /** Anlegen mit Nummer vom Server (z. B. Rechnungen, lückenlos). */
  app.post<{ Params: { s: string }; Body: { daten: Daten } }>("/api/daten/:s", { preHandler: brauche() }, async (anfrage, antwort) => {
    const regel = SAMMLUNGEN[anfrage.params.s];
    if (!regel?.kreis) return antwort.code(400).send({ fehler: "Für diese Sammlung gibt es keinen Nummernkreis." });
    const r = await rechteVon(anfrage.benutzer!);
    if (!r[regel.schreiben]) return antwort.code(403).send({ fehler: "Dafür fehlt die Berechtigung." });
    // Rechnungen bekommen ihre Nummer nur beim Festschreiben. Hier keine Nummer ziehen, sonst entstünde eine Lücke.
    if (anfrage.params.s === "rechnungen") return antwort.code(403).send({ fehler: "Rechnungen entstehen über einen Rechnungsentwurf und „Festschreiben“." });
    const [id] = await nummernZiehen(regel.kreis, 1);
    const e = await speichern(anfrage.benutzer!, anfrage.params.s, id, anfrage.body?.daten, true);
    return "zeile" in e ? e.zeile : antwort.code(e.code).send({ fehler: e.fehler });
  });

  app.delete<{ Params: { s: string; id: string } }>("/api/daten/:s/:id", { preHandler: brauche() }, async (anfrage, antwort) => {
    const { s, id } = anfrage.params;
    const regel = regelFuer(s, id);
    if (!regel) return antwort.code(404).send({ fehler: "Unbekannte Sammlung." });
    const b = anfrage.benutzer!;
    const r = await rechteVon(b);
    const [alt] = await sql<Zeile[]>`select daten from daten where sammlung = ${s} and id = ${id} and not geloescht`;
    if (!alt) return { ok: true };
    const eigenerPoolTermin = s === "auftraege" && alt.daten.tech === b.id && String(alt.daten.quelle ?? "").startsWith("Wartungspool");
    const eigenerEintrag = regel.eigen && alt.daten.tech === b.id && alt.daten.status !== "genehmigt";
    if (!r[regel.loeschen] && !eigenerPoolTermin && !eigenerEintrag) {
      return antwort.code(403).send({ fehler: "Löschen darf nur die Administration." });
    }
    await sql`
      update daten set geloescht = true, version = version + 1, geaendert_am = clock_timestamp(), geaendert_von = ${b.name}
      where sammlung = ${s} and id = ${id}`;
    if (!["kontakte", "zeiten"].includes(s) && !eigenerPoolTermin) await protokolliere(b.name, "Datensatz gelöscht", `${s}: ${id}`);
    return { ok: true };
  });

  /** Nummern vorab holen, damit die App auch ohne Netz Berichte und Aufträge anlegen kann. */
  app.post<{ Body: { kreis: Kreis; anzahl?: number; kz?: string } }>("/api/nummern", { preHandler: brauche("eigene") }, async (anfrage, antwort) => {
    const { kreis } = anfrage.body ?? ({} as { kreis: Kreis });
    const anzahl = Math.min(20, Math.max(1, Number(anfrage.body.anzahl ?? 5)));
    // Auftragsnummern je Bereich: kreis „A“ mit Kennzahl, z. B. kz „18“ → 1801, 1802 …
    if (kreis === "A" && anfrage.body.kz !== undefined) {
      const kz = String(anfrage.body.kz);
      if (!/^\d{2}$/.test(kz)) return antwort.code(400).send({ fehler: "Ungültige Kennzahl." });
      return { nummern: await auftragsnummernZiehen(kz, anzahl) };
    }
    if (!["A", "SB", "NV", "K"].includes(kreis)) return antwort.code(400).send({ fehler: "Unbekannter Nummernkreis." });
    return { nummern: await nummernZiehen(kreis, anzahl) };
  });
}
