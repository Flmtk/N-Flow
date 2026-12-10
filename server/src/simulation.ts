import type { FastifyInstance } from "fastify";
import { config } from "./config.js";
import { sql } from "./db.js";
import { messDemo } from "./demodaten.js";
import { protokolliere } from "./protokoll.js";
import { pruefen, plusTage, qualiFuer, sammlung } from "./pruefung.js";
import { nachSpeichern } from "./push.js";
import { auftragsnummer, nummernZiehen } from "./routes/daten.js";
import { brauche, type Benutzer } from "./sitzung.js";

/**
 * Simulation des Tagesbetriebs, nur in der Testumgebung.
 *
 * Eine eigene Uhr läuft in Schritten von 10 Minuten (Werktage 7–17 Uhr). Je Schritt passiert,
 * was im Betrieb passiert: Störungen und fällige Wartungen kommen rein, das Büro plant ein,
 * Monteure arbeiten ab und schreiben Berichte, melden Material, Kunden sagen ab, jemand wird krank,
 * der Einkauf bestellt, Lieferungen und Eingangsrechnungen kommen, Rechnungen werden bezahlt.
 *
 * Sicher gemacht:
 * - Alles, was die Simulation anlegt, trägt "sim": true und lässt sich komplett wieder entfernen.
 * - Echte Datensätze ändert sie nicht, sie liest nur Anlagen, Kunden und Mitarbeiter.
 * - Keine E-Mails an Kunden oder Lieferanten, keine Ablage in SharePoint, kein Lagerabgang.
 *   Push-Mitteilungen an die Monteure nur, wenn das in der Simulation eingeschaltet ist.
 */

type Daten = Record<string, unknown>;
interface Zustand { an: boolean; tempo: "langsam" | "normal" | "schnell"; mitteilungen: boolean; fehler: boolean; tag: string; min: number; schritte: number; seit: string | null }

const TAKT = { langsam: 30, normal: 10, schnell: 3 } as const;
const SCHRITT = 10;
const BEGINN = 7 * 60, ENDE = 17 * 60;
const SIM: Benutzer = { id: "simulation", name: "Simulation", email: "", kuerzel: "SIM", rolle: "Geschäftsführung" as Benutzer["rolle"] };

const leer = (): Zustand => ({ an: false, tempo: "normal", mitteilungen: false, fehler: true, tag: "", min: BEGINN, schritte: 0, seit: null });
let Z: Zustand = leer();
let laeuft = false, letzter = 0;

/* ---------- Hilfen ---------- */
const zufall = <T>(L: T[]): T => L[Math.floor(Math.random() * L.length)];
const chance = (p: number) => Math.random() < p;
const zahl = (x: unknown) => Number(String(x ?? 0).replace(",", ".")) || 0;
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const minuten = (t: unknown) => { const [h, m] = String(t ?? "").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
const werktag = (tag: string) => { const g = new Date(tag + "T12:00Z").getUTCDay(); return g !== 0 && g !== 6; };
const naechsterWerktag = (tag: string, n = 1) => { let t = tag, k = 0; while (k < n) { t = plusTage(t, 1); if (werktag(t)) k++; } return t; };
const abs = () => Date.parse(Z.tag + "T00:00Z") / 60000 + Z.min;
const simIso = () => new Date(Date.parse(Z.tag + "T00:00Z") + Z.min * 60000).toISOString().replace("Z", "");
const uhrText = () => `${new Date(Z.tag + "T12:00Z").toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" })} ${hhmm(Z.min)}`;
const berlinHeute = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
const berlinMin = () => { const [h, m] = new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }).split(":").map(Number); return h * 60 + m; };
const verfuegbar = () => config.instanz === "test";

async function speichernZustand() {
  await sql`insert into einstellungen (schluessel, wert) values ('simulation', ${sql.json(Z as never)})
    on conflict (schluessel) do update set wert = excluded.wert`;
}

async function log(art: string, text: string, ref = "") {
  await sql`insert into simulation_log (simzeit, art, text, ref) values (${uhrText()}, ${art}, ${text}, ${ref})`;
}

/** Schreibt einen simulierten Datensatz. Alles, was die Simulation anfasst, ist ihr eigener Datensatz. */
async function schreiben(s: string, id: string, d: Daten, alt: Daten | null = null): Promise<Daten> {
  const neu: Daten = { ...d, sim: true, simT: abs() };
  await sql`insert into daten (sammlung, id, daten, geaendert_von) values (${s}, ${id}, ${sql.json(neu as never)}, 'Simulation')
    on conflict (sammlung, id) do update set daten = excluded.daten, version = daten.version + 1, geloescht = false,
      geaendert_am = clock_timestamp(), geaendert_von = 'Simulation'`;
  if (Z.mitteilungen && (s === "auftraege" || s === "abwesenheiten")) void nachSpeichern(s, id, alt, neu, SIM);
  return neu;
}

async function simListe(s: string): Promise<Daten[]> {
  const z = await sql<{ daten: Daten }[]>`select daten from daten where sammlung = ${s} and not geloescht and daten->>'sim' = 'true'`;
  return z.map((x) => x.daten);
}

interface Welt {
  anlagen: Daten[]; kunden: Map<string, Daten>; monteure: { id: string; name: string; qualifikationen: string[]; wochenstunden: number }[];
  auftraege: Daten[]; abwesend: Daten[]; artikel: Daten[]; std: number;
}

async function welt(): Promise<Welt> {
  const [anlagen, kunden, monteure, auftraege, abwesend, artikel, preise] = await Promise.all([
    sammlung("anlagen"), sammlung("kunden"),
    sql<Welt["monteure"]>`select id::text, name, qualifikationen, wochenstunden::float from mitarbeiter
      where aktiv and not gesperrt and einplanbar order by name`,
    sammlung("auftraege"), sammlung("abwesenheiten"), sammlung("artikel"),
    sql<{ daten: Daten }[]>`select daten from daten where sammlung = 'einstellungen' and id = 'preise' and not geloescht`,
  ]);
  const std = zahl(((preise[0]?.daten?.preise ?? {}) as Daten).std) || 120;
  return { anlagen: anlagen.filter((a) => !a.intern), kunden: new Map(kunden.map((k) => [String(k.nr), k])), monteure: [...monteure], auftraege, abwesend, artikel, std };
}

const kundeVon = (w: Welt, a: Daten) => { const k = w.kunden.get(String(a.knr)); return k ? String(k.name1 ?? k.name ?? a.knr) : String(a.knr ?? a.nv); };
const istAbwesend = (w: Welt, tech: string, tag: string) =>
  w.abwesend.some((x) => x.tech === tech && x.status === "genehmigt" && String(x.von) <= tag && String(x.bis ?? x.von) >= tag);

/* ---------- Texte ---------- */
const STOERUNG: Record<string, string[]> = {
  Gas: ["Gerät geht auf Störung, Anzeige F.28 (keine Flamme)", "Kein Warmwasser, Heizung läuft", "Brenner taktet stark, Geräusche beim Start", "Druck fällt ständig ab, muss nachfüllen", "Abgasgeruch im Heizraum"],
  Öl: ["Brenner geht nach dem Start auf Störung", "Heizung kalt, Ölstand laut Kunde ausreichend", "Rußgeruch im Keller", "Brenner läuft nicht an, Lampe rot"],
  Wärmepumpe: ["Wärmepumpe meldet Hochdruckstörung", "Außeneinheit vereist, Haus wird nicht warm", "Fehler E21 im Display", "Laute Geräusche von der Außeneinheit", "Warmwasser nur lauwarm"],
  Kälte: ["Kühlung bringt keine Leistung", "Anlage schaltet auf Niederdruck ab", "Wasser tropft aus der Inneneinheit"],
};
const MELDER = ["Hr. Schmitt", "Fr. Weber", "Hausmeister Hr. Roth", "Fr. Klein", "Hr. Becker", "Fr. Wagner (Verwaltung)", "Hr. Hoffmann"];
const MATERIAL = [
  { nr: "87167", bez: "Zündelektrode Satz", ep: 38.5 }, { nr: "7099 015", bez: "Umwälzpumpe UPM3 25-70", ep: 189 },
  { nr: "63039", bez: "Gasarmatur CG 20", ep: 412 }, { nr: "DÜSE 0,60", bez: "Öldüse 0,60 gph 60° S", ep: 14.2 },
  { nr: "AV-22", bez: "Ausdehnungsgefäß 25 l", ep: 64 }, { nr: "SI-01", bez: "Sicherheitsventil 3 bar", ep: 22.8 },
  { nr: "FAU-55", bez: "Feuerungsautomat", ep: 268 }, { nr: "WP-SENS", bez: "Temperaturfühler NTC 10k", ep: 29.9 },
];
const LIEFERANT = ["GC Gruppe Hanau", "Richter+Frenzel Frankfurt", "Cordes & Graefe Aschaffenburg", "Hölscher Wassertechnik"];

/* ---------- Ereignisse ---------- */

async function neuerAuftrag(w: Welt, a: Daten, art: string, quelle: string, grund: string, dauer: number, extra: Daten = {}) {
  const id = await auftragsnummer(String(a.nv));
  const d = await schreiben("auftraege", id, { id, nv: a.nv, art, quelle, grund, dauer, tech: null, date: null, time: null, status: "offen", eingang: simIso(), ...extra });
  w.auftraege.push(d);
  return d;
}

async function stoerungKommt(w: Welt) {
  // Meist eine Anlage ohne offene Störung; mit eingestreuten Fehlern ruft ein Kunde auch doppelt an
  const ruhig = w.anlagen.filter((x) => !w.auftraege.some((o) => o.nv === x.nv && o.art === "Störung" && ["offen", "geplant"].includes(String(o.status))));
  const doppelt = Z.fehler && chance(0.1);
  if (!ruhig.length && !doppelt) return;
  const a = ruhig.length && !doppelt ? zufall(ruhig) : zufall(w.anlagen), hoch = chance(0.55);
  const L = STOERUNG[String(a.en)] ?? STOERUNG.Gas;
  const d = await neuerAuftrag(w, a, "Störung", zufall(["Telefon", "Telefon", "QR-Aufkleber", "E-Mail"]), `Kunde meldet: ${zufall(L)}`, zufall([1, 1.5, 2]),
    { prio: hoch ? "hoch" : "normal", melder: zufall(MELDER) });
  await log("Störung", `${kundeVon(w, a)} (${a.nv}, ${a.en}): ${String(d.grund).replace("Kunde meldet: ", "")}${hoch ? " · hohe Priorität" : ""}`, String(d.id));
}

async function wartungFaellig(w: Welt) {
  // Nur Anlagen ohne offene und ohne kürzlich erledigte Wartung (letzte Wartung älter als 10 Monate)
  const grenze = plusTage(Z.tag, -300);
  const frei = w.anlagen.filter((a) => String(a.letzte ?? "") < grenze
    && !w.auftraege.some((o) => o.nv === a.nv && o.art === "Wartung" && (["offen", "geplant"].includes(String(o.status)) || String(o.erledigtAm ?? "") >= grenze)));
  if (!frei.length) return;
  const a = zufall(frei), kw = zahl(a.kw);
  const d = await neuerAuftrag(w, a, "Wartung", "Wartungszyklus", a.vertrag ? "Jährliche Wartung lt. Vertrag" : "Wartung auf Kundenwunsch", kw > 100 ? 4 : kw > 40 ? 2.5 : 1.5);
  await log("Wartung", `Wartung für ${kundeVon(w, a)} (${a.nv}) angelegt`, String(d.id));
}

/** Freie Zeit eines Monteurs an einem Tag ab einer Minute suchen, auf 30 Minuten gerastert. */
function freiAb(w: Welt, tech: string, tag: string, dauer: number, ab: number, ueberlappen = false): number | null {
  const belegt = w.auftraege.filter((o) => o.tech === tech && o.date === tag && o.status === "geplant")
    .map((o) => [minuten(o.time), minuten(o.time) + zahl(o.dauer) * 60]);
  const d = Math.round(dauer * 60);
  for (let s = Math.max(ab, 7 * 60 + 30); s + d <= ENDE; s += 30) {
    if (ueberlappen || !belegt.some(([a, e]) => s < e && s + d > a)) return s;
  }
  return null;
}

async function bueroPlant(w: Welt) {
  const offen = w.auftraege.filter((o) => o.sim && o.status === "offen")
    .sort((x, y) => (x.prio === "hoch" ? 0 : 1) - (y.prio === "hoch" ? 0 : 1) || String(x.eingang).localeCompare(String(y.eingang)));
  let n = 0;
  for (const o of offen) {
    if (n >= 2 || !chance(o.prio === "hoch" ? 0.7 : 0.35)) continue;
    const a = w.anlagen.find((x) => x.nv === o.nv);
    const q = a ? qualiFuer(a.en) : null;
    const fehler = Z.fehler && chance(0.06);
    let kandidaten = w.monteure.filter((m) => !q || m.qualifikationen.includes(q));
    if (!kandidaten.length || (fehler && chance(0.5))) kandidaten = w.monteure;
    const tage = o.prio === "hoch" ? [Z.tag, naechsterWerktag(Z.tag)] : [1, 2, 3, 4, 5].map((k) => naechsterWerktag(Z.tag, k));
    let wahl: { m: Welt["monteure"][number]; tag: string; s: number } | null = null;
    for (const tag of tage) {
      const ab = tag === Z.tag ? Math.ceil((Z.min + 60) / 30) * 30 : 0;
      const L = kandidaten.filter((m) => fehler || !istAbwesend(w, m.id, tag))
        .map((m) => ({ m, tag, s: freiAb(w, m.id, tag, zahl(o.dauer), ab, fehler && chance(0.5)) }))
        .filter((x): x is { m: Welt["monteure"][number]; tag: string; s: number } => x.s != null)
        .sort((x, y) => x.s - y.s);
      if (L.length) { wahl = L[0]; break; }
    }
    if (!wahl) { if (o.prio === "hoch") await log("Planung", `Für ${o.id} ist heute und morgen niemand frei`, String(o.id)); continue; }
    const alt = { ...o };
    Object.assign(o, { tech: wahl.m.id, date: wahl.tag, time: hhmm(wahl.s), status: "geplant", geplantAm: simIso() });
    await schreiben("auftraege", String(o.id), o, alt);
    n++;
    await log("Planung", `${o.id} (${o.art}) an ${wahl.m.name} für ${wahl.tag === Z.tag ? "heute" : wahl.tag.slice(8, 10) + "." + wahl.tag.slice(5, 7) + "."} ${hhmm(wahl.s)} Uhr${fehler ? " · Fehler eingestreut" : ""}`, String(o.id));
  }
}

async function monteureArbeiten(w: Welt) {
  for (const o of w.auftraege.filter((x) => x.sim && x.status === "geplant" && x.date === Z.tag)) {
    const ende = minuten(o.time) + zahl(o.dauer) * 60;
    // Kunde sagt kurzfristig ab
    if (Z.min < minuten(o.time) && chance(0.004)) {
      const alt = { ...o };
      Object.assign(o, { status: "offen", tech: null, date: null, time: null, absage: `Kunde hat am ${Z.tag} abgesagt`, grund: `${o.grund} (Termin abgesagt, neu vereinbaren)` });
      await schreiben("auftraege", String(o.id), o, alt);
      await log("Absage", `Kunde sagt ${o.id} ab, geht zurück in die offenen Aufträge`, String(o.id));
      continue;
    }
    if (Z.min < ende + zufall([0, 10, 20, 30])) continue;
    await abschliessen(w, o);
  }
}

async function abschliessen(w: Welt, o: Daten) {
  const a = w.anlagen.find((x) => x.nv === o.nv) ?? {};
  const m = w.monteure.find((x) => x.id === o.tech);
  const az = Math.max(0.5, Math.round((zahl(o.dauer) + zufall([-0.5, -0.25, 0, 0, 0.25, 0.5, 1])) * 4) / 4);
  const maengel = chance(o.art === "Störung" ? 0.25 : 0.15);
  const mat = Array.from({ length: zufall([0, 1, 1, 2]) }, () => zufall(MATERIAL));
  const [sb] = await nummernZiehen("SB", 1);
  const typ = a.en === "Öl" ? "boel" : a.en === "Gas" ? (zahl(a.kw) > 100 ? "bgas" : "heiz") : null;
  const zv = minuten(o.time), zb = zv + Math.round(az * 60);
  await schreiben("berichte", sb, {
    sb, id: o.id, nv: o.nv, tech: o.tech, art: o.art, datum: Z.tag, status: "neu", az, fz: zufall([0.5, 0.75, 1]), km: zufall([14, 22, 31, 46, 58]),
    mat: mat.length, qa: typ && o.art === "Wartung" ? Math.round((2 + Math.random() * 4) * 10) / 10 : null,
    zustand: maengel ? "Mängel" : "In Ordnung", folge: maengel ? 1 : 0, plan: o.dauer,
    materialListe: mat.map((x) => ({ nr: x.nr, menge: 1 })),
    daten: {
      einsatzart: o.art, grund: o.grund, zd: Z.tag, zv: hhmm(zv), zb: hhmm(zb), fz: "0,75", km: "22",
      diagnose: o.art === "Störung" ? "Fehler gefunden und behoben." : "Anlage im Rahmen der Wartung geprüft.",
      arbeiten: o.art === "Wartung" ? "Anlage gereinigt, geprüft und eingestellt." : "Fehlersuche, defektes Bauteil getauscht, Funktionsprüfung.",
      ...(typ && o.art === "Wartung" ? { mess: messDemo(typ, zahl(a.kw) || 24) } : {}),
      material: mat.map((x) => ({ nr: x.nr, bez: x.bez, menge: 1, kfz: true })), zustand: maengel ? "Mängel" : "In Ordnung", sbt: "ok",
      hinweis: maengel ? "Bei der Arbeit sind Mängel aufgefallen, ein Angebot folgt." : "Die Anlage wurde in betriebssicherem Zustand übergeben.",
      mailKunde: false, sigName: "Simulation", fotos: [],
    },
  });
  const alt = { ...o };
  Object.assign(o, { status: "erledigt", sb, erledigtAm: simIso() });
  await schreiben("auftraege", String(o.id), o, alt);
  await log("Erledigt", `${m?.name ?? "Monteur"} schließt ${o.id} ab (${String(az).replace(".", ",")} h${maengel ? ", Mängel" : ""}), Bericht ${sb}`, sb);
  const reparaturOffen = w.auftraege.some((x) => x.nv === o.nv && x.art === "Reparatur" && ["offen", "geplant"].includes(String(x.status)));
  if (maengel && !reparaturOffen && chance(0.6)) {
    const f = await neuerAuftrag(w, a, "Reparatur", `Folgeauftrag aus ${o.id}`, zufall(["Umwälzpumpe tauschen", "Gasarmatur tauschen, Angebot nötig", "Ausdehnungsgefäß erneuern", "Fühler tauschen"]), zufall([1.5, 2, 3]), { folge_von: o.id, dring: "In 2 Wochen" });
    await log("Folgeauftrag", `${m?.name ?? "Monteur"} legt Folgeauftrag ${f.id} an`, String(f.id));
    if (chance(0.6)) await bedarfMelden(w, String(o.tech), String(f.id));
  }
}

async function bedarfMelden(w: Welt, tech: string, ref: string) {
  const m = w.monteure.find((x) => x.id === tech);
  const pos = Array.from({ length: zufall([1, 1, 2]) }, () => zufall(MATERIAL)).map((x) => ({ nr: x.nr, bez: x.bez, menge: zufall([1, 1, 2]), einheit: "Stk.", ep: x.ep }));
  const [nr] = await nummernZiehen("BM", 1);
  const wer = { von: tech, name: m?.name ?? "", zeit: simIso() };
  await schreiben("bedarf", nr, {
    nr, tech, art: "auftrag", ref, positionen: pos, abholung: false, schaetzung: Math.round(pos.reduce((s, p) => s + p.menge * p.ep, 0)),
    lieferant: { name: zufall(LIEFERANT) }, termin: null, bemerkung: "", status: "gemeldet", erstellt: wer, gemeldet: wer,
    verlauf: [{ schritt: "Ans Büro gemeldet", ...wer }],
  });
  await log("Bedarf", `${m?.name ?? "Monteur"} meldet Material für ${ref}: ${pos.map((p) => p.bez).join(", ")}`, nr);
}

async function krankmeldung(w: Welt) {
  const m = zufall(w.monteure);
  if (istAbwesend(w, m.id, Z.tag)) return;
  const id = `SIM-${m.id.slice(0, 8)}-${Z.tag}`;
  const d = await schreiben("abwesenheiten", id, { id, tech: m.id, art: "Krank", von: Z.tag, bis: Z.tag, status: "genehmigt", grund: "Krankmeldung" });
  w.abwesend.push(d);
  const n = w.auftraege.filter((o) => o.tech === m.id && o.date === Z.tag && o.status === "geplant").length;
  await log("Krank", `${m.name} meldet sich heute krank${n ? `, ${n} Einsatz${n > 1 ? "e" : ""} müssen umgeplant werden` : ""}`, m.id);
}

async function bueroReagiert(w: Welt) {
  // Aufträge von abwesenden Monteuren wieder freigeben (das Büro schafft es nicht immer sofort)
  for (const o of w.auftraege.filter((x) => x.sim && x.status === "geplant" && x.tech && istAbwesend(w, String(x.tech), String(x.date)))) {
    if (!chance(0.5)) continue;
    const alt = { ...o };
    Object.assign(o, { status: "offen", tech: null, date: null, time: null });
    await schreiben("auftraege", String(o.id), o, alt);
    await log("Umplanung", `${o.id} wegen Abwesenheit zurück in die offenen Aufträge`, String(o.id));
  }
}

async function einkaufArbeitet(w: Welt) {
  const t = abs(), wer = { von: SIM.id, name: "Büro (Simulation)", zeit: simIso() };
  for (const m of await simListe("bedarf")) {
    if (m.status !== "gemeldet" || t - zahl(m.simT) < 90 || !chance(0.3)) continue;
    const [nr] = await nummernZiehen("B", 1);
    const lief = (m.lieferant ?? { name: zufall(LIEFERANT) }) as Daten;
    await schreiben("bestellungen", nr, {
      nr, status: "gesendet", art: "lieferung", lieferant: lief, positionen: m.positionen, zweck: { art: m.art, ref: m.ref },
      lieferort: "Bornweg 34a, 63599 Biebergemünd", tech: m.tech, termin: naechsterWerktag(Z.tag, 2), bemerkung: "", bedarf: m.nr,
      erstellt: { ...wer, ausBedarf: m.nr }, gesendet: { ...wer, mail: null, fehler: "Simulation: keine Mail an den Lieferanten" },
      verlauf: [{ schritt: `Aus Bedarfsmeldung ${m.nr}`, ...wer }, { schritt: "Bestellung gesendet (Simulation, ohne Mail)", ...wer }],
    });
    await schreiben("bedarf", String(m.nr), { ...m, status: "bestellt", bestellung: nr, entschieden: wer, verlauf: [...(m.verlauf as Daten[] ?? []), { schritt: `Bestellung ${nr}`, ...wer }] });
    await log("Bestellung", `Einkauf bestellt ${m.nr} bei ${lief.name} als ${nr}`, nr);
  }
  for (const o of await simListe("bestellungen")) {
    const alter = t - zahl(o.simT), v = (o.verlauf ?? []) as Daten[];
    if (o.status === "gesendet" && alter > 240 && chance(Z.fehler ? 0.12 : 0.2)) {
      await schreiben("bestellungen", String(o.nr), { ...o, status: "bestaetigt", bestaetigung: { ...wer, nr: "AB-" + Math.floor(10000 + Math.random() * 89999) }, verlauf: [...v, { schritt: "Bestätigung erfasst", ...wer }] });
      await log("Bestellung", `${o.nr} vom Lieferanten bestätigt`, String(o.nr));
    } else if (o.status === "bestaetigt" && alter > 600 && chance(0.15)) {
      await schreiben("bestellungen", String(o.nr), { ...o, status: "geliefert", wareneingang: { ...wer, am: Z.tag, vollstaendig: true }, verlauf: [...v, { schritt: "Wareneingang vollständig", ...wer }] });
      await log("Lieferung", `${o.nr} geliefert und quittiert`, String(o.nr));
    } else if (o.status === "geliefert" && !o.er && alter > 600 && chance(0.15)) {
      const netto = Math.round(((o.positionen ?? []) as Daten[]).reduce((s, p) => s + zahl(p.menge) * zahl(p.ep), 0) * 100) / 100;
      const mwst = Math.round(netto * 19) / 100;
      const [er] = await nummernZiehen("ER", 1);
      const fehlerZiel = Z.fehler && chance(0.1);
      await schreiben("eingangsrechnungen", er, {
        nr: er, lieferant: o.lieferant, reNr: "R-" + Math.floor(100000 + Math.random() * 899999), reDatum: Z.tag,
        faellig: plusTage(Z.tag, fehlerZiel ? 3 : 30), netto, mwst, brutto: Math.round((netto + mwst) * 100) / 100, bestellung: o.nr,
        status: "neu", erfasst: wer, verlauf: [{ schritt: "Erfasst (Simulation)", ...wer }],
      });
      await schreiben("bestellungen", String(o.nr), { ...o, er });
      await log("Eingangsrechnung", `${(o.lieferant as Daten)?.name ?? "Lieferant"} stellt ${er} über ${(netto + mwst).toLocaleString("de-DE", { minimumFractionDigits: 2 })} €${fehlerZiel ? " · kurzes Zahlungsziel eingestreut" : ""}`, er);
    }
  }
  for (const r of await simListe("eingangsrechnungen")) {
    const alter = t - zahl(r.simT), v = (r.verlauf ?? []) as Daten[];
    const best = (await simListe("bestellungen")).find((o) => o.nr === r.bestellung);
    const tech = best?.tech ? String(best.tech) : w.monteure[0]?.id;
    const tn = w.monteure.find((m) => m.id === tech)?.name ?? "";
    let teil: Daten | null = null, text = "";
    if (r.status === "neu" && alter > 120 && chance(0.3)) { teil = { status: "zug", zuweisung: { ...wer, an: tech, name: tn } }; text = `${r.nr} an ${tn} zur Prüfung`; }
    else if (r.status === "zug" && alter > 240 && chance(0.25)) { teil = { status: "pruef", sachlich: { von: tech, name: tn, zeit: simIso() } }; text = `${tn} bestätigt ${r.nr} sachlich`; }
    else if (r.status === "pruef" && alter > 240 && chance(0.25)) {
      teil = { status: "frei", rechnerisch: wer, kontierung: [{ zu: best?.zweck ? (best.zweck as Daten).art : "kosten", ref: best?.zweck ? (best.zweck as Daten).ref : "2000", netto: r.netto }], freigabe: { ...wer, vierAugen: false } };
      text = `${r.nr} kontiert und freigegeben`;
    } else if (r.status === "frei" && alter > 1440 && chance(0.2)) { teil = { status: "bezahlt", bezahlt: { ...wer, am: Z.tag, skonto: false } }; text = `${r.nr} bezahlt`; }
    if (teil) { await schreiben("eingangsrechnungen", String(r.nr), { ...r, ...teil, verlauf: [...v, { schritt: text, ...wer }] }); await log("Eingangsrechnung", text, String(r.nr)); }
  }
}

async function bueroRechnetAb(w: Welt) {
  const t = abs();
  for (const b of await simListe("berichte")) {
    if (b.status === "neu" && t - zahl(b.simT) > 120 && chance(Z.fehler ? 0.08 : 0.15)) {
      await schreiben("berichte", String(b.sb), { ...b, status: "geprüft" });
      await log("Bericht", `${b.sb} geprüft`, String(b.sb));
    } else if (b.status === "geprüft" && t - zahl(b.simT) > 60 && chance(0.2)) {
      const a = w.anlagen.find((x) => x.nv === b.nv) ?? {};
      const L: Daten[] = b.art === "Wartung" && a.vertrag
        ? [{ nr: "P-WART-V", bez: "Wartung lt. Vertrag " + a.vertrag, menge: 1, einh: "Pausch.", ep: zahl(a.pausch) || 189 }]
        : [{ nr: "AZ", bez: "Arbeitszeit Monteur", menge: zahl(b.az), einh: "Std.", ep: w.std }, { nr: "AF", bez: "Anfahrt", menge: 1, einh: "Pausch.", ep: 55 }];
      for (const m of ((b.daten as Daten)?.material ?? []) as Daten[]) {
        const x = MATERIAL.find((y) => y.nr === m.nr);
        L.push({ nr: m.nr, bez: m.bez, menge: zahl(m.menge) || 1, einh: "Stk.", ep: Math.round((x?.ep ?? 20) * 1.25 * 100) / 100 });
      }
      const netto = Math.round(L.reduce((s, p) => s + zahl(p.menge) * zahl(p.ep), 0) * 100) / 100, ust = Math.round(netto * 19) / 100;
      const [re] = await nummernZiehen("RE", 1);
      await schreiben("rechnungen", re, { re, sb: b.sb, nv: b.nv, datum: Z.tag, leist: b.datum, status: "offen", L, netto, ust, brutto: Math.round((netto + ust) * 100) / 100 });
      await schreiben("berichte", String(b.sb), { ...b, status: "abgerechnet", re });
      await protokolliere("Simulation", "Rechnung erstellt", `${re} · ${b.sb} (simuliert)`);
      await log("Rechnung", `${re} zu ${b.sb} über ${(netto + ust).toLocaleString("de-DE", { minimumFractionDigits: 2 })} € gestellt`, re);
    }
  }
  for (const r of await simListe("rechnungen")) {
    if (r.status !== "offen" || t - zahl(r.simT) < 3 * 1440 || r.saeumig) continue;
    if (chance(0.03)) {
      await schreiben("rechnungen", String(r.re), { ...r, status: "bezahlt", bezahlt: Z.tag });
      await protokolliere("Simulation", "Rechnung bezahlt", `${r.re} (simuliert)`);
      await log("Zahlung", `Kunde bezahlt ${r.re}`, String(r.re));
    } else if (Z.fehler && chance(0.002)) {
      await schreiben("rechnungen", String(r.re), { ...r, saeumig: true });
      await log("Zahlung", `${r.re}: Kunde zahlt nicht (eingestreut, sollte im Mahnwesen auftauchen)`, String(r.re));
    }
  }
}

/** Feierabend: Angefangenes fertig machen, Nichtgeschafftes zurück ans Büro, Arbeitszeiten buchen, nächster Werktag. */
async function feierabend(w: Welt) {
  for (const o of w.auftraege.filter((x) => x.sim && x.status === "geplant" && x.date === Z.tag)) {
    if (minuten(o.time) < ENDE - 30 && !istAbwesend(w, String(o.tech), Z.tag)) { await abschliessen(w, o); continue; }
    const alt = { ...o };
    Object.assign(o, { status: "offen", tech: null, date: null, time: null, grund: `${o.grund} (nicht geschafft, neu planen)` });
    await schreiben("auftraege", String(o.id), o, alt);
    await log("Verschoben", `${o.id} nicht geschafft, zurück an das Büro zum Neuplanen`, String(o.id));
  }
  const heute = w.auftraege.filter((x) => x.sim && x.status === "erledigt" && String(x.erledigtAm ?? "").startsWith(Z.tag));
  for (const m of w.monteure) {
    const L = heute.filter((o) => o.tech === m.id);
    if (!L.length) continue;
    const id = `${m.id}_${Z.tag}`;
    const [da] = await sql`select 1 from daten where sammlung = 'zeiten' and id = ${id} and not geloescht`;
    if (da) continue;
    if (Z.fehler && chance(0.08)) { await log("Zeiten", `${m.name} vergisst die Arbeitszeit (eingestreut)`, m.id); continue; }
    const a = Math.min(...L.map((o) => minuten(o.time))) - 30, e = Math.max(...L.map((o) => minuten(o.time) + zahl(o.dauer) * 60)) + 30;
    await schreiben("zeiten", id, { tech: m.id, datum: Z.tag, kommen: hhmm(Math.max(6 * 60, a)), gehen: hhmm(Math.min(19 * 60, e)), pause: 30, pauseSeit: null, nach: false, bem: "Simulation" });
  }
  await log("Tag", `Feierabend ${Z.tag.slice(8, 10)}.${Z.tag.slice(5, 7)}.: ${heute.length} Einsätze erledigt`);
  Z.tag = naechsterWerktag(Z.tag); Z.min = BEGINN;
  await log("Tag", `Neuer Arbeitstag`);
}

async function schritt() {
  const w = await welt();
  if (!w.anlagen.length || !w.monteure.length) {
    Z.an = false; await speichernZustand();
    await log("Halt", "Keine Anlagen oder keine Monteure. Bitte zuerst Beispieldaten einspielen.");
    return;
  }
  Z.min += SCHRITT; Z.schritte++;
  if (Z.schritte % 100 === 0) await sql`delete from simulation_log where id < (select max(id) - 3000 from simulation_log)`;
  if (Z.min >= ENDE) { await feierabend(w); await speichernZustand(); return; }
  if (Z.min === BEGINN + SCHRITT && chance(0.06)) await krankmeldung(w);
  if (chance(0.09)) await stoerungKommt(w);
  if (chance(0.05)) await wartungFaellig(w);
  if (chance(0.01)) await bedarfMelden(w, zufall(w.monteure).id, "Fahrzeuglager");
  await bueroReagiert(w);
  await bueroPlant(w);
  await monteureArbeiten(w);
  await einkaufArbeitet(w);
  await bueroRechnetAb(w);
  await speichernZustand();
}

/* ---------- Steuerung ---------- */

/** Stand der Simulationsuhr für die Berichte (null, wenn die Simulation nie lief). */
export function simUhr(): { tag: string; abs: number } | null { return Z.tag ? { tag: Z.tag, abs: abs() } : null; }

export async function simulationStarten(): Promise<void> {
  if (!verfuegbar()) return;
  const [z] = await sql<{ wert: Zustand }[]>`select wert from einstellungen where schluessel = 'simulation'`;
  Z = { ...leer(), ...(z?.wert ?? {}) };
  setInterval(async () => {
    if (!Z.an || laeuft || Date.now() - letzter < TAKT[Z.tempo] * 1000) return;
    laeuft = true; letzter = Date.now();
    try { await schritt(); } catch (e) { console.error("Simulation", e); await log("Fehler", (e as Error).message).catch(() => {}); }
    finally { laeuft = false; }
  }, 1000);
}

async function anzahlen() {
  const z = await sql<{ sammlung: string; n: number }[]>`select sammlung, count(*)::int as n from daten where not geloescht and daten->>'sim' = 'true' group by sammlung`;
  return Object.fromEntries(z.map((x) => [x.sammlung, x.n]));
}

export async function simulationRouten(app: FastifyInstance): Promise<void> {
  app.get("/api/sim/kurz", { preHandler: brauche("admin") }, async () => ({ verfuegbar: verfuegbar(), an: Z.an, uhr: Z.tag ? uhrText() : "" }));

  app.get("/api/sim", { preHandler: brauche("admin") }, async () => {
    const heute = Z.tag && (Z.an || Z.schritte) ? Z.tag : berlinHeute();
    const jetzt = Z.tag && (Z.an || Z.schritte) ? abs() : Date.parse(berlinHeute() + "T00:00Z") / 60000 + berlinMin();
    const [log, befunde, anzahl] = await Promise.all([
      sql`select zeit, simzeit, art, text, ref from simulation_log order by id desc limit 80`,
      pruefen(heute, jetzt), anzahlen(),
    ]);
    return { verfuegbar: verfuegbar(), zustand: { ...Z, uhr: Z.tag ? uhrText() : "" }, log, befunde, anzahl };
  });

  app.post<{ Body: Partial<Zustand> }>("/api/sim", { preHandler: brauche("admin") }, async (anfrage, antwort) => {
    if (!verfuegbar()) return antwort.code(403).send({ fehler: "Die Simulation gibt es nur in der Testumgebung." });
    const b = anfrage.body ?? {};
    if (b.tempo && b.tempo in TAKT) Z.tempo = b.tempo;
    if (typeof b.mitteilungen === "boolean") Z.mitteilungen = b.mitteilungen;
    if (typeof b.fehler === "boolean") Z.fehler = b.fehler;
    if (typeof b.an === "boolean" && b.an !== Z.an) {
      Z.an = b.an;
      if (Z.an) {
        if (!Z.tag) {
          let tag = berlinHeute(), min = Math.max(BEGINN, Math.ceil(berlinMin() / SCHRITT) * SCHRITT);
          if (!werktag(tag) || min >= ENDE) { tag = naechsterWerktag(tag); min = BEGINN; }
          Z.tag = tag; Z.min = min;
        }
        Z.seit = new Date().toISOString();
        await log("Start", `Simulation gestartet (${Z.tempo})`);
      } else await log("Stopp", "Simulation angehalten");
      await protokolliere(anfrage.benutzer!.name, Z.an ? "Simulation gestartet" : "Simulation angehalten", `Tempo ${Z.tempo}`);
    }
    await speichernZustand();
    return { ...Z, uhr: Z.tag ? uhrText() : "" };
  });

  /** Alles wieder weg: simulierte Datensätze löschen (für Büro und App als gelöscht sichtbar), Protokoll leeren. */
  app.post("/api/sim/aufraeumen", { preHandler: brauche("admin") }, async (anfrage, antwort) => {
    if (!verfuegbar()) return antwort.code(403).send({ fehler: "Die Simulation gibt es nur in der Testumgebung." });
    const vorher = await anzahlen();
    await sql`update daten set geloescht = true, version = version + 1, geaendert_am = clock_timestamp(), geaendert_von = 'Simulation'
      where not geloescht and daten->>'sim' = 'true'`;
    await sql`delete from simulation_log`;
    Z = leer();
    await speichernZustand();
    const n = Object.values(vorher).reduce((s, x) => s + x, 0);
    await protokolliere(anfrage.benutzer!.name, "Simulation aufgeräumt", `${n} simulierte Datensätze entfernt`);
    return { entfernt: vorher };
  });
}
