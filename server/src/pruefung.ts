import { sql } from "./db.js";

/**
 * Prüfung auf Auffälligkeiten im Datenbestand: Doppelbelegungen, verplante Abwesende,
 * fehlende Qualifikation, liegengebliebene Störungen, überfällige Rechnungen usw.
 * Läuft für die Simulation (mit der Uhr der Simulation) und für die Warnungen
 * im Wochen- und Monatsbericht (mit der echten Uhr).
 */

type Daten = Record<string, unknown>;
export interface Befund { stufe: "hoch" | "mittel"; art: string; text: string; ref: string }

const zahl = (x: unknown) => Number(String(x ?? 0).replace(",", ".")) || 0;
const minuten = (hhmm: unknown) => { const [h, m] = String(hhmm ?? "").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
export const plusTage = (tag: string, n: number) => { const d = new Date(tag + "T12:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const datumDe = (tag: string) => tag ? `${tag.slice(8, 10)}.${tag.slice(5, 7)}.` : "";

/** Welche Qualifikation eine Anlage verlangt. */
export function qualiFuer(en: unknown): string | null {
  const e = String(en ?? "");
  if (e === "Gas") return "Gas";
  if (e === "Öl") return "Öl";
  if (e === "Wärmepumpe") return "Wärmepumpe";
  if (e === "Kälte") return "Kältemittel (F-Gase)";
  return null;
}

export async function sammlung(s: string): Promise<Daten[]> {
  const z = await sql<{ daten: Daten; erstellt: string }[]>`
    select daten, erstellt_am::text as erstellt from daten where sammlung = ${s} and not geloescht`;
  return z.map((x) => ({ ...x.daten, _erstellt: x.erstellt }));
}

/**
 * @param heute  Stichtag (YYYY-MM-DD), bei laufender Simulation deren Tag
 * @param jetztAbs  Minuten seit 1970 für Altersprüfungen (Simulation: deren Uhr)
 */
export async function pruefen(heute: string, jetztAbs: number): Promise<Befund[]> {
  const [auf, anl, ber, re, best, bed, er, abw, zeiten, team] = await Promise.all([
    sammlung("auftraege"), sammlung("anlagen"), sammlung("berichte"), sammlung("rechnungen"), sammlung("bestellungen"),
    sammlung("bedarf"), sammlung("eingangsrechnungen"), sammlung("abwesenheiten"), sammlung("zeiten"),
    sql<{ id: string; name: string; qualifikationen: string[]; wochenstunden: number }[]>`
      select id::text, name, qualifikationen, wochenstunden::float from mitarbeiter where aktiv and not gesperrt`,
  ]);
  const B: Befund[] = [];
  const name = new Map(team.map((t) => [t.id, t.name]));
  const anlage = new Map(anl.map((a) => [String(a.nv), a]));
  const nameVon = (id: unknown) => name.get(String(id)) ?? "unbekannt";
  const alterMin = (d: Daten) => {
    if (typeof d.simT === "number") return jetztAbs - d.simT;
    const e = Date.parse(String(d._erstellt ?? ""));
    return isFinite(e) ? (Date.now() - e) / 60000 : 0;
  };

  // Tagespläne je Monteur
  const geplant = auf.filter((o) => o.status === "geplant" && o.tech && o.date);
  const tage = new Map<string, Daten[]>();
  for (const o of geplant) { const k = `${o.tech}|${o.date}`; tage.set(k, [...(tage.get(k) ?? []), o]); }
  for (const [k, L] of tage) {
    const [tech, tag] = k.split("|");
    const s = L.map((o) => ({ o, a: minuten(o.time), e: minuten(o.time) + zahl(o.dauer) * 60 })).sort((x, y) => x.a - y.a);
    for (let i = 1; i < s.length; i++) {
      if (s[i].a < s[i - 1].e) {
        B.push({ stufe: "hoch", art: "Doppelbelegung", ref: String(s[i].o.id),
          text: `${nameVon(tech)} am ${datumDe(tag)}: ${s[i - 1].o.id} (${s[i - 1].o.time}) und ${s[i].o.id} (${s[i].o.time}) überschneiden sich.` });
      }
    }
    const summe = L.reduce((x, o) => x + zahl(o.dauer), 0);
    const soll = (team.find((t) => t.id === tech)?.wochenstunden ?? 40) / 5;
    if (summe > soll + 1) B.push({ stufe: "mittel", art: "Überbucht", ref: tech, text: `${nameVon(tech)} am ${datumDe(tag)}: ${summe.toLocaleString("de-DE")} h verplant bei ${soll.toLocaleString("de-DE")} h Tagessoll.` });
  }

  for (const o of geplant) {
    const a = anlage.get(String(o.nv));
    const weg = abw.find((x) => x.tech === o.tech && x.status === "genehmigt" && String(x.von) <= String(o.date) && String(x.bis ?? x.von) >= String(o.date));
    if (weg) B.push({ stufe: "hoch", art: "Abwesend verplant", ref: String(o.id), text: `${o.id} am ${datumDe(String(o.date))} liegt bei ${nameVon(o.tech)}, der da ${String(weg.art ?? "abwesend").toLowerCase()} ist.` });
    const q = a ? qualiFuer(a.en) : null;
    const t = team.find((x) => x.id === o.tech);
    if (q && t && !t.qualifikationen.includes(q)) B.push({ stufe: "hoch", art: "Qualifikation fehlt", ref: String(o.id), text: `${o.id} (${a!.en}) ist ${t.name} zugeteilt, ihm fehlt die Qualifikation „${q}“.` });
    if (String(o.date) < heute) B.push({ stufe: "mittel", art: "Nicht abgeschlossen", ref: String(o.id), text: `${o.id} war am ${datumDe(String(o.date))} geplant und ist nicht erledigt.` });
  }

  for (const o of auf) {
    if (!["offen", "geplant"].includes(String(o.status))) continue;
    if (!anlage.has(String(o.nv)) && o.nv !== "INTERN") B.push({ stufe: "hoch", art: "Anlage fehlt", ref: String(o.id), text: `${o.id} verweist auf die Anlage ${o.nv}, die es nicht gibt.` });
    if (o.status === "offen" && o.art === "Störung" && o.prio === "hoch" && alterMin(o) > 120) {
      B.push({ stufe: "hoch", art: "Störung liegt", ref: String(o.id), text: `Störung ${o.id} mit hoher Priorität ist seit ${Math.round(alterMin(o) / 60)} h nicht eingeplant.` });
    }
  }
  const offenJe = new Map<string, Daten[]>();
  for (const o of auf.filter((x) => ["offen", "geplant"].includes(String(x.status)))) { const k = `${o.nv}|${o.art}`; offenJe.set(k, [...(offenJe.get(k) ?? []), o]); }
  for (const [k, L] of offenJe) if (L.length > 1) B.push({ stufe: "mittel", art: "Doppelter Auftrag", ref: String(L[1].id), text: `${L.map((x) => x.id).join(", ")}: ${L.length === 2 ? "zweimal" : L.length + "-mal"} ${k.split("|")[1]} für ${k.split("|")[0]} offen.` });

  for (const b of ber) if (b.status === "neu" && String(b.datum) < plusTage(heute, -3)) B.push({ stufe: "mittel", art: "Bericht ungeprüft", ref: String(b.sb), text: `Bericht ${b.sb} vom ${datumDe(String(b.datum))} ist seit über 3 Tagen nicht geprüft.` });
  for (const r of re) if (r.status === "offen" && String(r.datum) < plusTage(heute, -14)) B.push({ stufe: "mittel", art: "Rechnung überfällig", ref: String(r.re), text: `Rechnung ${r.re} vom ${datumDe(String(r.datum))} über ${zahl(r.brutto).toLocaleString("de-DE", { minimumFractionDigits: 2 })} € ist offen.` });
  for (const o of best) if (o.status === "gesendet" && alterMin(o) > 3 * 24 * 60) B.push({ stufe: "mittel", art: "Bestellung unbestätigt", ref: String(o.nr), text: `Bestellung ${o.nr} ist seit über 3 Tagen ohne Bestätigung des Lieferanten.` });
  for (const m of bed) if (m.status === "gemeldet" && alterMin(m) > 2 * 24 * 60) B.push({ stufe: "mittel", art: "Bedarf liegt", ref: String(m.nr), text: `Bedarfsmeldung ${m.nr} von ${nameVon(m.tech)} ist seit über 2 Tagen unbearbeitet.` });
  for (const r of er) if (!["bezahlt", "abgelehnt"].includes(String(r.status)) && r.faellig && String(r.faellig) < heute) B.push({ stufe: "hoch", art: "Zahlungsziel verpasst", ref: String(r.nr), text: `Eingangsrechnung ${r.nr} war am ${datumDe(String(r.faellig))} fällig und ist nicht bezahlt.` });

  // Wartungsverträge ohne Termin über die Fälligkeit hinaus
  for (const a of anl) {
    if (!a.vertrag) continue;
    const letzte = [String(a.letzte ?? ""), ...ber.filter((b) => b.nv === a.nv && b.art === "Wartung").map((b) => String(b.datum))].sort().pop() ?? "";
    if (!letzte) continue;
    const d = new Date(letzte + "T12:00Z"); d.setUTCMonth(d.getUTCMonth() + (zahl(a.zyk) || 12));
    const faellig = d.toISOString().slice(0, 10);
    if (faellig < heute && !auf.some((o) => o.nv === a.nv && o.art === "Wartung" && ["offen", "geplant"].includes(String(o.status)))) {
      B.push({ stufe: "mittel", art: "Wartung überfällig", ref: String(a.nv), text: `${a.nv}: Wartung lt. Vertrag ${a.vertrag} war am ${datumDe(faellig)}${faellig.slice(0, 4)} fällig, kein Auftrag angelegt.` });
    }
  }

  // Erledigte Einsätze ohne Arbeitszeit am selben Tag
  const mitZeit = new Set(zeiten.map((z) => `${z.tech}|${z.datum}`));
  const erledigt = new Set(ber.filter((b) => String(b.datum) < heute && String(b.datum) >= plusTage(heute, -14)).map((b) => `${b.tech}|${b.datum}`));
  for (const k of erledigt) if (!mitZeit.has(k)) { const [t, tag] = k.split("|"); B.push({ stufe: "mittel", art: "Arbeitszeit fehlt", ref: t, text: `${nameVon(t)} hat am ${datumDe(tag)} Berichte, aber keine Arbeitszeit erfasst.` }); }

  return B.sort((x, y) => (x.stufe === y.stufe ? x.art.localeCompare(y.art) : x.stufe === "hoch" ? -1 : 1));
}
