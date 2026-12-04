import type { FastifyInstance } from "fastify";
import { config } from "./config.js";
import { sql } from "./db.js";
import { vormerken } from "./ablage.js";
import { pdfErzeugen } from "./druck.js";
import { EINKAUF } from "./lager.js";
import { mailSenden } from "./mail.js";
import { VON_INFO, VON_RECHNUNG, esc, firmaLaden, mailHtml } from "./mailvorlage.js";
import { protokolliere } from "./protokoll.js";
import { senden as pushSenden } from "./push.js";
import { rechteLaden, type Rolle } from "./rechte.js";
import { brauche, type Benutzer } from "./sitzung.js";

/**
 * Einkauf: Bestellung → Bestellbestätigung → Wareneingang → Eingangsrechnung.
 *
 * Bestellung   B-JJJJ-NNNN   Entwurf → gesendet → bestätigt → geliefert (oder teilgeliefert)
 * Rechnung     ER-JJJJ-NNNN  neu → zugewiesen → in Prüfung → freigegeben → bezahlt
 *
 * Zwei Grundsätze:
 * - Ohne vollständige Kontierung keine Freigabe. Die Prüfung steht in `kontierungFehlt`
 *   und läuft im Büro und auf dem Server mit denselben Regeln.
 * - Das Original der Rechnung bleibt unverändert (GoBD). Der Kontierungsstempel kommt
 *   auf ein eigenes Deckblatt, das zusammen mit dem Original abgelegt wird.
 *
 * Den Status ändern nur diese Routen; über /api/daten ist er geschützt (siehe pruefe in daten.ts).
 */

type Daten = Record<string, unknown>;

export const BESTELLUNG_GESCHUETZT = ["status", "nr", "erstellt", "gesendet", "bestaetigung", "wareneingang", "verlauf"] as const;
export const ER_GESCHUETZT = ["status", "nr", "erfasst", "zuweisung", "sachlich", "rechnerisch", "freigabe", "bezahlt", "verlauf", "rueckfrage", "storno"] as const;

/** Wohin eine Rechnungszeile kontiert wird. „kosten“ ist die Kostenstelle ohne eigenen Vorgang. */
export const ZUORDNUNG = {
  auftrag: "Auftrag",
  anlage: "Anlage",
  vertrag: "Wartungsvertrag",
  fahrzeug: "Fahrzeug",
  kosten: "Kostenstelle",
} as const;

const jetzt = () => new Date().toISOString();
const wer = (b: Benutzer) => ({ von: b.id, name: b.name, zeit: jetzt() });
const eur = (x: number) => (Math.round(x * 100) / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const datum = (iso: unknown) => (iso ? new Date(String(iso)).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Berlin" }) : "–");
const zahl = (x: unknown) => Number(String(x ?? 0).replace(",", ".")) || 0;
const nein = (text: string, code = 409) => Object.assign(new Error(text), { code });

async function laden(s: "bestellungen" | "eingangsrechnungen", id: string): Promise<Daten | null> {
  const [z] = await sql<{ d: Daten }[]>`select daten as d from daten where sammlung = ${s} and id = ${id} and not geloescht`;
  return z?.d ?? null;
}

/** Ändert Felder und hängt einen Eintrag an den Verlauf. */
async function aendern(s: "bestellungen" | "eingangsrechnungen", id: string, teil: Daten, b: Benutzer, schritt: string): Promise<Daten> {
  const alt = (await laden(s, id))!;
  const verlauf = [...((alt.verlauf ?? []) as Daten[]), { schritt, ...wer(b) }].slice(-40);
  const [z] = await sql<{ d: Daten }[]>`update daten set daten = daten || ${sql.json({ ...teil, verlauf } as never)},
    version = version + 1, geaendert_am = clock_timestamp(), geaendert_von = ${b.name}
    where sammlung = ${s} and id = ${id} returning daten as d`;
  return z.d;
}

async function mitRecht(recht: "einkauf", ohne = ""): Promise<string[]> {
  const m = await rechteLaden();
  const rollen = (Object.keys(m) as Rolle[]).filter((r) => m[r][recht]);
  if (!rollen.length) return [];
  const z = await sql<{ id: string }[]>`select id from mitarbeiter where aktiv and not gesperrt and rolle in ${sql(rollen)} and id::text <> ${ohne}`;
  return z.map((x) => x.id);
}

const link = (pfad: string) => (config.baseUrl ? `${config.baseUrl}${pfad}` : "");

/* ---------- Bestellungen ---------- */

const posListe = (o: Daten) => (o.positionen ?? []) as Daten[];
export const bestellSumme = (o: Daten) => posListe(o).reduce((s, p) => s + zahl(p.menge) * zahl(p.ep), 0);

/** Wareneingang: Welche Menge ist je Position angekommen? Ohne Eintrag gilt die bestellte Menge. */
function geliefert(o: Daten): { offen: Daten[]; vollstaendig: boolean } {
  const we = (o.wareneingang ?? {}) as Daten;
  const da = (we.positionen ?? {}) as Record<string, unknown>;
  const offen: Daten[] = [];
  posListe(o).forEach((p, i) => {
    const soll = zahl(p.menge), ist = we.am ? zahl(da[String(i)]) : soll;
    if (ist + 0.0001 < soll) offen.push({ i, bez: p.bez, soll, ist, fehlt: Math.round((soll - ist) * 1000) / 1000 });
  });
  return { offen, vollstaendig: offen.length === 0 };
}

/* ---------- Kontierung ---------- */

export const erSummen = (r: Daten) => {
  const netto = zahl(r.netto), mwst = r.mwst != null ? zahl(r.mwst) : 0;
  return { netto, mwst, brutto: r.brutto != null ? zahl(r.brutto) : netto + mwst };
};
const kontZeilen = (r: Daten) => (r.kontierung ?? []) as Daten[];
export const kontSumme = (r: Daten) => Math.round(kontZeilen(r).reduce((s, z) => s + zahl(z.netto), 0) * 100) / 100;

/**
 * Pflichtprüfung vor der Freigabe. Gibt die fehlenden Angaben in Klartext zurück;
 * eine leere Liste heißt: freigabefähig. Dieselbe Prüfung läuft im Büro vor dem Knopf.
 */
export function kontierungFehlt(r: Daten): string[] {
  const f: string[] = [];
  const zeilen = kontZeilen(r);
  if (!zeilen.length) f.push("Kontierung (keine Zeile)");
  zeilen.forEach((z, i) => {
    const n = `Zeile ${i + 1}`;
    if (!z.zu || !(String(z.zu) in ZUORDNUNG)) f.push(`${n}: Zuordnung`);
    else if (!String(z.ref ?? "").trim()) f.push(`${n}: ${ZUORDNUNG[String(z.zu) as keyof typeof ZUORDNUNG]}`);
    if (zahl(z.netto) <= 0) f.push(`${n}: Betrag`);
    if (!String(z.konto ?? "").trim()) f.push(`${n}: Sachkonto`);
  });
  const { netto } = erSummen(r);
  if (netto <= 0) f.push("Rechnungsbetrag");
  else if (zeilen.length && Math.abs(kontSumme(r) - netto) > 0.01) {
    f.push(`Aufteilung (${eur(kontSumme(r))} von ${eur(netto)})`);
  }
  if (!(r.sachlich as Daten | undefined)?.name) f.push("Vermerk „sachlich richtig“");
  if (!(r.rechnerisch as Daten | undefined)?.name) f.push("Vermerk „rechnerisch richtig“");
  return f;
}

/** Grenzbetrag, ab dem die zweite Geschäftsführung freigeben muss (Einstellungen › Einkauf). */
async function grenze(): Promise<number> {
  const [z] = await sql<{ d: Daten }[]>`select daten as d from daten where sammlung = 'einstellungen' and id = 'einkauf'`;
  const g = zahl(z?.d?.grenze);
  return g > 0 ? g : 1000;
}

/** Nach der Freigabe: Stempel-Deckblatt, Ablage in SharePoint, Mail an rechnung@. */
async function freigabeVorbereiten(nr: string, r: Daten): Promise<{ mail: boolean; fehler?: string }> {
  await vormerken("eingangsrechnung", nr, 5);
  try {
    const pdf = await pdfErzeugen("kontierung", nr);
    const l = (r.lieferant ?? {}) as Daten;
    const { netto, brutto } = erSummen(r);
    const html = mailHtml({
      titel: `Eingangsrechnung ${nr} freigegeben`,
      anrede: "Hallo zusammen,",
      absaetze: ["die Rechnung ist kontiert und freigegeben. Sie kann zur Zahlung eingeplant werden."],
      fakten: [
        ["Lieferant", esc(l.name ?? "")],
        ["Rechnung", esc(`${r.reNr ?? ""} vom ${datum(r.reDatum)}`)],
        ["Betrag", `${esc(eur(netto))} netto · ${esc(eur(brutto))} brutto`],
        ["Fällig", esc(datum(r.faellig)) + (r.skontoBis ? ` · ${esc(zahl(r.skontoProzent))} % Skonto bis ${esc(datum(r.skontoBis))}` : "")],
        ["Kontierung", kontZeilen(r).map((z) => esc(`${ZUORDNUNG[String(z.zu) as keyof typeof ZUORDNUNG] ?? "?"} ${z.ref ?? ""}: ${eur(zahl(z.netto))}`)).join("<br>")],
        ["Geprüft / Freigegeben", esc(`${(r.sachlich as Daten | undefined)?.name ?? "–"} · ${(r.rechnerisch as Daten | undefined)?.name ?? "–"} / ${(r.freigabe as Daten | undefined)?.name ?? "–"}`)],
      ],
      nachher: link("") ? [`<a href="${esc(link(`/buero/#er=${encodeURIComponent(nr)}`))}" style="color:#C2510B">In N-Flow öffnen</a>`] : [],
      gruss: "N-Flow", absender: VON_INFO(), firma: await firmaLaden(), intern: true,
    });
    await mailSenden({
      von: VON_INFO(), an: VON_RECHNUNG(), betreff: `Eingangsrechnung ${nr} freigegeben – ${String(l.name ?? "")} – ${eur(brutto)}`,
      html, anhaenge: [{ name: `${nr} Kontierung.pdf`, typ: "application/pdf", inhalt: pdf }],
    });
    return { mail: true };
  } catch (e) {
    return { mail: false, fehler: (e as Error).message };
  }
}

export async function einkaufRouten(app: FastifyInstance) {
  /* ----- Bestellungen ----- */
  const bRoute = (pfad: string, recht: "einkauf" | "eigene", f: (b: Benutzer, nr: string, o: Daten, body: Daten) => Promise<unknown>) =>
    app.post<{ Params: { nr: string }; Body: Daten }>(`/api/bestellungen/:nr/${pfad}`, { preHandler: brauche(recht) }, async (anfrage, antwort) => {
      const nr = anfrage.params.nr, o = await laden("bestellungen", nr);
      if (!o) return antwort.code(404).send({ fehler: "Bestellung nicht gefunden." });
      try { return await f(anfrage.benutzer!, nr, o, anfrage.body ?? {}); }
      catch (e) { const x = e as Error & { code?: number }; return antwort.code(x.code ?? 400).send({ fehler: x.message }); }
    });

  /** Bestellung rausgeben: PDF an den Lieferanten (in Kopie an einkauf@), Ablage in SharePoint. */
  bRoute("senden", "einkauf", async (b, nr, o) => {
    if (o.status !== "entwurf") throw nein("Diese Bestellung ist schon raus.");
    if (!posListe(o).length) throw nein("Die Bestellung hat noch keine Position.", 400);
    const l = (o.lieferant ?? {}) as Daten;
    if (!String(l.name ?? "").trim()) throw nein("Bitte zuerst den Lieferanten eintragen.", 400);
    let mail = false, fehler: string | undefined;
    await vormerken("bestellung", nr, 5);
    try {
      const pdf = await pdfErzeugen("bestellung", nr);
      const html = mailHtml({
        titel: `Bestellung ${nr}`, anrede: "Guten Tag,",
        absaetze: ["anbei unsere Bestellung als PDF. Bitte bestätigen Sie uns Liefertermin und Preise.", `Bitte geben Sie die Bestellnummer <b>${esc(nr)}</b> auf Auftragsbestätigung, Lieferschein und Rechnung an.`],
        fakten: [
          ["Bestellnummer", esc(nr)],
          ["Unsere Kundennummer", esc(l.kundennr ?? "–")],
          ["Lieferort", esc(o.lieferort ?? "–")],
          ["Wunschtermin", esc(datum(o.termin))],
          ["Summe netto", esc(eur(bestellSumme(o)))],
        ],
        absender: EINKAUF(), firma: await firmaLaden(),
      });
      await mailSenden({
        von: EINKAUF(), an: String(l.mail ?? "").trim() || EINKAUF(), kopie: String(l.mail ?? "").trim() ? EINKAUF() : undefined,
        betreff: `Bestellung ${nr} · NOVIS Anlagentechnik`, html,
        anhaenge: [{ name: `${nr}.pdf`, typ: "application/pdf", inhalt: pdf }],
      });
      mail = true;
    } catch (e) { fehler = (e as Error).message; }
    const d = await aendern("bestellungen", nr, { status: "gesendet", gesendet: { ...wer(b), mail, fehler: fehler ?? null } }, b,
      mail ? "An den Lieferanten gesendet" : "Bestellung ausgelöst, Mail fehlgeschlagen");
    await protokolliere(b.name, "Bestellung gesendet", `${nr} · ${String(l.name ?? "")} · ${eur(bestellSumme(o))} netto`);
    return { ...d, hinweis: mail ? null : fehler };
  });

  /**
   * Bestellbestätigung des Lieferanten eintragen (PDF hochgeladen oder aus der Mail abgelegt).
   * Danach weiß der Monteur, wann was kommt: Mitteilung und Eintrag unter „Lieferungen“.
   */
  bRoute("bestaetigung", "einkauf", async (b, nr, o, body) => {
    if (o.status === "entwurf") throw nein("Die Bestellung ist noch nicht raus.");
    if (o.status === "geliefert") throw nein("Die Lieferung ist schon quittiert.");
    const termin = String(body.termin ?? "").slice(0, 10) || String(o.termin ?? "");
    const best = {
      datei: /^[0-9a-f-]{36}$/i.test(String(body.datei ?? "")) ? String(body.datei) : null,
      nr: String(body.nr ?? "").trim().slice(0, 60) || null,
      termin: termin || null,
      hinweis: String(body.hinweis ?? "").trim().slice(0, 500),
      abweichung: Array.isArray(body.abweichung) ? (body.abweichung as string[]).map((x) => String(x).slice(0, 200)).slice(0, 20) : [],
      ...wer(b),
    };
    const d = await aendern("bestellungen", nr, { status: "bestaetigt", bestaetigung: best, termin: termin || o.termin }, b,
      "Bestellbestätigung eingetragen" + (best.abweichung.length ? ` · ${best.abweichung.length} Abweichung(en)` : ""));
    if (best.datei) await vormerken("bestellung", nr, 10);
    const l = (o.lieferant ?? {}) as Daten;
    const empf = String(o.tech ?? "");
    if (empf) {
      void pushSenden([empf], "lieferung", `Lieferung erwartet${termin ? " am " + datum(termin) : ""}`,
        `${String(l.name ?? "Lieferant")} · ${String(o.lieferort ?? "")} · Bestellung ${nr}`, `/app/#lieferung=${encodeURIComponent(nr)}`);
    }
    if (best.abweichung.length) {
      void mailSenden({
        von: VON_INFO(), an: EINKAUF(), betreff: `Bestellung ${nr}: Abweichung in der Bestätigung`,
        html: mailHtml({
          titel: `Bestellung ${nr} · Abweichung`, anrede: "Hallo zusammen,",
          absaetze: ["die Bestellbestätigung weicht von der Bestellung ab:"],
          fakten: best.abweichung.map((a, i) => [`Punkt ${i + 1}`, esc(a)] as [string, string]),
          gruss: "N-Flow", absender: VON_INFO(), firma: await firmaLaden(), intern: true,
        }),
      }).catch(() => {});
    }
    await protokolliere(b.name, "Bestellbestätigung", `${nr} · Termin ${datum(termin)}`);
    return d;
  });

  /**
   * Wareneingang quittieren. Macht der Monteur in der App (oder das Büro).
   * Vollständig: Material wird dem Auftrag bzw. Fahrzeuglager gutgeschrieben.
   * Fehlmenge oder Schaden: Meldung an einkauf@, der Rest bleibt als Rückstand offen.
   */
  bRoute("wareneingang", "eigene", async (b, nr, o, body) => {
    const eigen = String(o.tech ?? "") === b.id;
    const rechte = (await rechteLaden())[b.rolle];
    if (!eigen && !rechte.einkauf && !rechte.planung) throw nein("Diese Lieferung ist nicht dir zugeordnet.", 403);
    if (o.status === "entwurf") throw nein("Die Bestellung ist noch nicht raus.");
    const mengen: Record<string, number> = {};
    const roh = (body.positionen ?? {}) as Record<string, unknown>;
    posListe(o).forEach((p, i) => {
      const soll = zahl(p.menge);
      const x = roh[String(i)];
      mengen[String(i)] = x == null ? soll : Math.max(0, Math.min(soll, zahl(x)));
    });
    const we = {
      ...wer(b), positionen: mengen,
      lieferschein: /^[0-9a-f-]{36}$/i.test(String(body.lieferschein ?? "")) ? String(body.lieferschein) : null,
      fotos: Array.isArray(body.fotos) ? (body.fotos as string[]).filter((x) => /^[0-9a-f-]{36}$/i.test(String(x))).slice(0, 10) : [],
      hinweis: String(body.hinweis ?? "").trim().slice(0, 500),
    };
    const stand = geliefert({ ...o, wareneingang: we });
    const d = await aendern("bestellungen", nr, { status: stand.vollstaendig ? "geliefert" : "teil", wareneingang: { ...we, vollstaendig: stand.vollstaendig } }, b,
      stand.vollstaendig ? "Lieferung vollständig quittiert" : `Lieferung mit Fehlmenge quittiert (${stand.offen.length} Position(en))`);
    if (we.lieferschein || we.fotos.length) await vormerken("bestellung", nr, 20);
    await protokolliere(b.name, "Wareneingang", `${nr} · ${stand.vollstaendig ? "vollständig" : stand.offen.map((x) => `${x.bez}: ${x.ist} von ${x.soll}`).join(", ")}`);
    if (!stand.vollstaendig || we.hinweis) {
      const l = (o.lieferant ?? {}) as Daten;
      void mailSenden({
        von: VON_INFO(), an: EINKAUF(), betreff: `Bestellung ${nr}: ${stand.vollstaendig ? "Hinweis zum Wareneingang" : "Fehlmenge beim Wareneingang"}`,
        html: mailHtml({
          titel: `Bestellung ${nr}`, anrede: "Hallo zusammen,",
          absaetze: [`${esc(b.name)} hat die Lieferung von ${esc(l.name ?? "")} quittiert.${stand.vollstaendig ? "" : " Es fehlt etwas oder es ist beschädigt angekommen."}`],
          fakten: [
            ...stand.offen.map((x) => [String(x.bez ?? ""), esc(`geliefert ${x.ist} von ${x.soll}`)] as [string, string]),
            ...(we.hinweis ? [["Hinweis", esc(we.hinweis)] as [string, string]] : []),
          ],
          nachher: link("") ? [`<a href="${esc(link(`/buero/#best=${encodeURIComponent(nr)}`))}" style="color:#C2510B">Bestellung in N-Flow öffnen</a>`] : [],
          gruss: "N-Flow", absender: VON_INFO(), firma: await firmaLaden(), intern: true,
        }),
      }).catch(() => {});
      void pushSenden(await mitRecht("einkauf", b.id), "lieferung", `Bestellung ${nr}: Fehlmenge`,
        `${b.name}: ${stand.offen.map((x) => x.bez).join(", ") || we.hinweis}`, `/buero/#best=${encodeURIComponent(nr)}`);
    }
    return d;
  });

  /* ----- Eingangsrechnungen ----- */
  const rRoute = (pfad: string, recht: "einkauf" | "eigene", f: (b: Benutzer, nr: string, r: Daten, body: Daten) => Promise<unknown>) =>
    app.post<{ Params: { nr: string }; Body: Daten }>(`/api/eingangsrechnungen/:nr/${pfad}`, { preHandler: brauche(recht) }, async (anfrage, antwort) => {
      const nr = anfrage.params.nr, r = await laden("eingangsrechnungen", nr);
      if (!r) return antwort.code(404).send({ fehler: "Rechnung nicht gefunden." });
      try { return await f(anfrage.benutzer!, nr, r, anfrage.body ?? {}); }
      catch (e) { const x = e as Error & { code?: number }; return antwort.code(x.code ?? 400).send({ fehler: x.message }); }
    });

  rRoute("zuweisen", "einkauf", async (b, nr, r, body) => {
    if (["frei", "bezahlt"].includes(String(r.status))) throw nein("Die Rechnung ist schon freigegeben.");
    const an = String(body.an ?? "").trim();
    const [m] = await sql<{ id: string; name: string }[]>`select id, name from mitarbeiter where id::text = ${an} and aktiv and not gesperrt`;
    if (!m) throw nein("Diese Person gibt es nicht oder sie ist nicht aktiv.", 400);
    const bis = String(body.bis ?? "").slice(0, 10) || null;
    const d = await aendern("eingangsrechnungen", nr, { status: "zug", zuweisung: { ...wer(b), an: m.id, name: m.name, bis } }, b, `Zugewiesen an ${m.name}`);
    const l = (r.lieferant ?? {}) as Daten, { brutto } = erSummen(r);
    void pushSenden([m.id], "pruefung", `Rechnung prüfen: ${String(l.name ?? "")}`,
      `${eur(brutto)} · ${nr}${bis ? ` · bis ${datum(bis)}` : ""}`, `/app/#rechnung=${encodeURIComponent(nr)}`);
    void mailSenden({
      von: VON_INFO(), an: String(body.mail ?? "").trim() || VON_RECHNUNG(),
      betreff: `Eingangsrechnung ${nr} bitte prüfen – ${String(l.name ?? "")}`,
      html: mailHtml({
        titel: `Eingangsrechnung ${nr} bitte prüfen`, anrede: `Hallo ${esc(m.name.split(" ")[0])},`,
        absaetze: [`bitte prüfe, ob die Leistung so erbracht bzw. geliefert wurde.${bis ? ` Wir brauchen die Rückmeldung bis ${esc(datum(bis))}.` : ""}`],
        fakten: [
          ["Lieferant", esc(l.name ?? "")],
          ["Rechnung", esc(`${r.reNr ?? ""} vom ${datum(r.reDatum)}`)],
          ["Betrag brutto", esc(eur(brutto))],
          ...(r.bestellung ? [["Bestellung", esc(r.bestellung)] as [string, string]] : []),
        ],
        nachher: link("") ? [`<a href="${esc(link(`/app/#rechnung=${encodeURIComponent(nr)}`))}" style="color:#C2510B">In N-Flow öffnen</a>`] : [],
        gruss: "N-Flow", absender: VON_INFO(), firma: await firmaLaden(), intern: true,
      }),
    }).catch(() => {});
    await protokolliere(b.name, "Eingangsrechnung zugewiesen", `${nr} → ${m.name}`);
    return d;
  });

  /** Sachlich richtig: „so geliefert / so gearbeitet“. Darf auch der zugewiesene Monteur. */
  rRoute("sachlich", "eigene", async (b, nr, r, body) => {
    const zu = (r.zuweisung ?? {}) as Daten;
    const rechte = (await rechteLaden())[b.rolle];
    if (String(zu.an ?? "") !== b.id && !rechte.einkauf) throw nein("Diese Rechnung ist nicht dir zugewiesen.", 403);
    if (["frei", "bezahlt"].includes(String(r.status))) throw nein("Die Rechnung ist schon freigegeben.");
    const anm = String(body.anmerkung ?? "").trim().slice(0, 500);
    const d = await aendern("eingangsrechnungen", nr, { status: "pruef", sachlich: { ...wer(b), anmerkung: anm || null }, rueckfrage: null }, b, "Sachlich richtig" + (anm ? ": " + anm : ""));
    void pushSenden(await mitRecht("einkauf", b.id), "freigabe", `Rechnung ${nr} sachlich geprüft`, `${b.name}${anm ? ": " + anm : ""}`, `/buero/#er=${encodeURIComponent(nr)}`);
    return d;
  });

  rRoute("rechnerisch", "einkauf", async (b, nr, r) => {
    if (["frei", "bezahlt"].includes(String(r.status))) throw nein("Die Rechnung ist schon freigegeben.");
    return aendern("eingangsrechnungen", nr, { status: "pruef", rechnerisch: wer(b) }, b, "Rechnerisch richtig");
  });

  /** Rückfrage: geht an die Person zurück, die zugewiesen hat bzw. an den Einkauf. */
  rRoute("rueckfrage", "eigene", async (b, nr, r, body) => {
    const zu = (r.zuweisung ?? {}) as Daten;
    const rechte = (await rechteLaden())[b.rolle];
    if (String(zu.an ?? "") !== b.id && !rechte.einkauf) throw nein("Diese Rechnung ist nicht dir zugewiesen.", 403);
    if (["frei", "bezahlt"].includes(String(r.status))) throw nein("Die Rechnung ist schon freigegeben.");
    const text = String(body.text ?? "").trim().slice(0, 1000);
    if (!text) throw nein("Bitte kurz schreiben, worum es geht.", 400);
    const d = await aendern("eingangsrechnungen", nr, { rueckfrage: { text, ...wer(b) } }, b, "Rückfrage: " + text);
    void pushSenden(await mitRecht("einkauf", b.id), "freigabe", `Rückfrage zu Rechnung ${nr}`, `${b.name}: ${text}`, `/buero/#er=${encodeURIComponent(nr)}`);
    return d;
  });

  /**
   * Kontieren und freigeben. Ohne vollständige Kontierung geht es nicht weiter
   * (dieselbe Prüfung wie im Büro, hier zusätzlich serverseitig).
   */
  rRoute("freigeben", "einkauf", async (b, nr, r) => {
    if (r.status === "bezahlt") throw nein("Die Rechnung ist schon bezahlt.");
    if (r.status === "frei") throw nein("Die Rechnung ist schon freigegeben.");
    const fehlt = kontierungFehlt(r);
    if (fehlt.length) throw nein("Es fehlt noch: " + fehlt.join(", "), 400);
    if (r.bestellung) {
      const o = await laden("bestellungen", String(r.bestellung));
      if (o && !geliefert(o).vollstaendig) {
        throw nein(`Zur Bestellung ${String(r.bestellung)} ist noch nicht alles als geliefert quittiert. Bitte zuerst den Wareneingang klären.`);
      }
    }
    const { brutto } = erSummen(r);
    const g = await grenze();
    if (brutto >= g) {
      const beteiligt = [String((r.erfasst as Daten | undefined)?.von ?? ""), String((r.sachlich as Daten | undefined)?.von ?? ""), String((r.rechnerisch as Daten | undefined)?.von ?? "")];
      if (beteiligt.includes(b.id)) {
        throw nein(`Vier-Augen-Prinzip ab ${eur(g)}: Freigeben muss jemand, der die Rechnung nicht erfasst oder geprüft hat.`, 403);
      }
    }
    let d = await aendern("eingangsrechnungen", nr, { status: "frei", freigabe: { ...wer(b), grenze: g, vierAugen: brutto >= g } }, b, "Kontiert und freigegeben");
    await protokolliere(b.name, "Eingangsrechnung freigegeben",
      `${nr} · ${eur(brutto)} brutto · ${kontZeilen(r).map((z) => `${z.zu}:${z.ref}=${eur(zahl(z.netto))}`).join(" | ")}`);
    const v = await freigabeVorbereiten(nr, d);
    d = await aendern("eingangsrechnungen", nr, { versand: { mail: v.mail, fehler: v.fehler ?? null, zeit: jetzt() } }, b,
      v.mail ? "Mail an rechnung@ gesendet" : "Mail an rechnung@ fehlgeschlagen");
    return { ...d, hinweis: v.mail ? null : v.fehler };
  });

  rRoute("bezahlt", "einkauf", async (b, nr, r, body) => {
    if (r.status !== "frei") throw nein("Erst freigeben, dann bezahlen.");
    const am = String(body.am ?? "").slice(0, 10) || jetzt().slice(0, 10);
    const skonto = zahl(body.skonto);
    const d = await aendern("eingangsrechnungen", nr, { status: "bezahlt", bezahlt: { ...wer(b), am, skonto } }, b,
      `Bezahlt am ${datum(am)}` + (skonto > 0 ? ` · Skonto ${eur(skonto)}` : ""));
    await protokolliere(b.name, "Eingangsrechnung bezahlt", `${nr} · ${datum(am)}${skonto > 0 ? ` · Skonto ${eur(skonto)}` : ""}`);
    return d;
  });

  rRoute("ablehnen", "einkauf", async (b, nr, r, body) => {
    if (["frei", "bezahlt"].includes(String(r.status))) throw nein("Die Rechnung ist schon freigegeben.");
    const text = String(body.grund ?? "").trim().slice(0, 500);
    if (!text) throw nein("Bitte den Grund eintragen.", 400);
    await protokolliere(b.name, "Eingangsrechnung abgelehnt", `${nr} · ${text}`);
    return aendern("eingangsrechnungen", nr, { status: "abgelehnt", abgelehnt: { ...wer(b), grund: text } }, b, "Abgelehnt: " + text);
  });

  /** Storno einer freigegebenen Kontierung: wieder in Prüfung, mit Vermerk und Protokoll. */
  rRoute("storno", "einkauf", async (b, nr, r, body) => {
    if (!["frei", "bezahlt"].includes(String(r.status))) throw nein("Nur freigegebene Rechnungen brauchen einen Storno.");
    const text = String(body.grund ?? "").trim().slice(0, 500);
    if (!text) throw nein("Bitte den Grund für den Storno eintragen.", 400);
    const storno = [...((r.storno ?? []) as Daten[]), { grund: text, kontierung: kontZeilen(r), freigabe: r.freigabe ?? null, ...wer(b) }];
    await protokolliere(b.name, "Kontierung storniert", `${nr} · ${text}`);
    return aendern("eingangsrechnungen", nr, { status: "pruef", storno, freigabe: null, rechnerisch: null }, b, "Kontierung storniert: " + text);
  });

  /**
   * Für die Monteur-App: die eigenen offenen Prüfungen und Lieferungen.
   * Es kommen nur zugewiesene Rechnungen und nur die Felder, die zum Prüfen nötig sind –
   * keine Beträge fremder Rechnungen.
   */
  app.get("/api/einkauf/meins", { preHandler: brauche("eigene") }, async (anfrage) => {
    const b = anfrage.benutzer!;
    const rz = await sql<{ id: string; d: Daten }[]>`
      select id, daten as d from daten where sammlung = 'eingangsrechnungen' and not geloescht
        and daten->'zuweisung'->>'an' = ${b.id} and daten->>'status' in ('zug','pruef') order by id`;
    const rechnungen = rz.map(({ id, d }) => {
      const l = (d.lieferant ?? {}) as Daten;
      return {
        nr: id, lieferant: l.name ?? "", reNr: d.reNr ?? "", reDatum: d.reDatum ?? null,
        brutto: erSummen(d).brutto, bestellung: d.bestellung ?? null, datei: d.datei ?? null,
        positionen: ((d.positionen ?? []) as Daten[]).map((p) => ({ bez: p.bez ?? "", menge: p.menge ?? null, einheit: p.einheit ?? "" })),
        kontierung: kontZeilen(d).map((z) => ({ zu: z.zu, ref: z.ref })),
        bis: (d.zuweisung as Daten | undefined)?.bis ?? null,
        sachlich: d.sachlich ?? null, rueckfrage: d.rueckfrage ?? null, status: d.status,
      };
    });
    return { rechnungen };
  });
}
