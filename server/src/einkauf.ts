import type { FastifyInstance } from "fastify";
import { config } from "./config.js";
import { sql } from "./db.js";
import { vormerken } from "./ablage.js";
import { nummernZiehen } from "./routes/daten.js";
import { pdfErzeugen } from "./druck.js";
import { mailSenden } from "./mail.js";
import { EINKAUF, VON_INFO, VON_RECHNUNG, esc, firmaLaden, mailHtml } from "./mailvorlage.js";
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

export const BESTELLUNG_GESCHUETZT = ["status", "nr", "erstellt", "gesendet", "bestaetigung", "wareneingang", "verlauf", "bedarf", "kommission"] as const;
export const BEDARF_GESCHUETZT = ["status", "nr", "erstellt", "entschieden", "bestellung", "verlauf"] as const;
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

type Vorgang = "bestellungen" | "eingangsrechnungen" | "bedarf";

async function laden(s: Vorgang, id: string): Promise<Daten | null> {
  const [z] = await sql<{ d: Daten }[]>`select daten as d from daten where sammlung = ${s} and id = ${id} and not geloescht`;
  return z?.d ?? null;
}

/** Ändert Felder und hängt einen Eintrag an den Verlauf. */
async function aendern(s: Vorgang, id: string, teil: Daten, b: Benutzer, schritt: string): Promise<Daten> {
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

/**
 * Kommission: Ware wird nicht geliefert, sondern beim Großhändler an der Theke abgeholt.
 * Der Kommissionsname ist das, was der Monteur am Lager sagt – kurz und eindeutig.
 */
export function kommissionDaten(o: Daten, nr: string): { name: string; abholer: string; ab: string | null } | null {
  if (String(o.art ?? "lieferung") !== "kommission") return null;
  const k = (o.kommission ?? {}) as Daten;
  const abholer = String(k.abholer ?? "").trim() || "NOVIS Anlagentechnik";
  return {
    name: String(k.name ?? "").trim() || `NOVIS ${nr}`,
    abholer,
    ab: String(k.ab ?? o.termin ?? "").slice(0, 10) || null,
  };
}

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
/** Die Obergrenzen einer Person. Fehlt ein eigener Wert, gilt die Vorgabe aus den Einstellungen. */
export async function grenzenVon(id: string): Promise<{ bedarf: number; bestellung: number; freigabe: number }> {
  const [e] = await sql<{ d: Daten }[]>`select daten as d from daten where sammlung = 'einstellungen' and id = 'einkauf'`;
  const [m] = await sql<{ g: Daten; rolle: Rolle }[]>`select grenzen as g, rolle from mitarbeiter where id::text = ${id}`;
  const vor = (e?.d?.grenzen ?? {}) as Daten;
  const eig = (m?.g ?? {}) as Daten;
  const gf = m?.rolle === "Geschäftsführung";
  const hole = (k: string, standard: number) => {
    const x = zahl(eig[k]);
    if (x > 0) return x;
    const v = zahl(vor[k]);
    return v > 0 ? v : standard;
  };
  return {
    bedarf: hole("bedarf", gf ? Infinity : 150),
    bestellung: hole("bestellung", gf ? Infinity : 0),
    freigabe: hole("freigabe", gf ? Infinity : 0),
  };
}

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
    const eigen = (await grenzenVon(b.id)).bestellung;
    if (bestellSumme(o) > eigen) {
      throw nein(eigen > 0
        ? `Deine Bestellgrenze liegt bei ${eur(eigen)}. Diese Bestellung über ${eur(bestellSumme(o))} netto muss die Geschäftsführung rausgeben.`
        : "Bestellungen gibt die Geschäftsführung raus. Du kannst den Entwurf vorbereiten.", 403);
    }
    const komm = kommissionDaten(o, nr);
    let mail = false, fehler: string | undefined;
    await vormerken("bestellung", nr, 5);
    try {
      const pdf = await pdfErzeugen("bestellung", nr);
      const html = mailHtml({
        titel: komm ? `Kommission ${nr} zur Abholung` : `Bestellung ${nr}`, anrede: "Guten Tag,",
        absaetze: komm
          ? [
              "anbei unsere Bestellung als PDF. Bitte stellen Sie die Ware zur Abholung an der Theke bereit.",
              `Die Kommission läuft auf <b>${esc(komm.name)}</b>, abgeholt wird von <b>${esc(komm.abholer)}</b>${komm.ab ? ` ab dem ${esc(datum(komm.ab))}` : ""}.`,
              `Bitte geben Sie die Bestellnummer <b>${esc(nr)}</b> auf Auftragsbestätigung, Lieferschein und Rechnung an.`,
            ]
          : ["anbei unsere Bestellung als PDF. Bitte bestätigen Sie uns Liefertermin und Preise.", `Bitte geben Sie die Bestellnummer <b>${esc(nr)}</b> auf Auftragsbestätigung, Lieferschein und Rechnung an.`],
        fakten: [
          ["Bestellnummer", esc(nr)],
          ["Unsere Kundennummer", esc(l.kundennr ?? "–")],
          ...(komm
            ? [["Kommission", esc(komm.name)] as [string, string], ["Abholung durch", esc(komm.abholer)] as [string, string]]
            : [["Lieferort", esc(o.lieferort ?? "–")] as [string, string]]),
          [komm ? "Abholung ab" : "Wunschtermin", esc(datum(komm ? komm.ab : o.termin))],
          ["Summe netto", esc(eur(bestellSumme(o)))],
        ],
        absender: EINKAUF(), firma: await firmaLaden(),
      });
      await mailSenden({
        von: EINKAUF(), an: String(l.mail ?? "").trim() || EINKAUF(), kopie: String(l.mail ?? "").trim() ? EINKAUF() : undefined,
        betreff: komm ? `Kommission ${nr} zur Abholung · NOVIS Anlagentechnik` : `Bestellung ${nr} · NOVIS Anlagentechnik`, html,
        anhaenge: [{ name: `${nr}.pdf`, typ: "application/pdf", inhalt: pdf }],
      });
      mail = true;
    } catch (e) { fehler = (e as Error).message; }
    const d = await aendern("bestellungen", nr, { status: "gesendet", gesendet: { ...wer(b), mail, fehler: fehler ?? null }, ...(komm ? { kommission: komm } : {}) }, b,
      mail ? (komm ? `Als Kommission ${komm.name} bestellt` : "An den Lieferanten gesendet") : "Bestellung ausgelöst, Mail fehlgeschlagen");
    await protokolliere(b.name, komm ? "Kommission bestellt" : "Bestellung gesendet", `${nr} · ${String(l.name ?? "")} · ${eur(bestellSumme(o))} netto`);
    // Wer abholen soll, erfährt es sofort – bei einer Kommission liegt die Ware gleich bereit.
    if (komm && o.tech) {
      void pushSenden([String(o.tech)], "lieferung", `Zum Abholen bereit: ${String(l.name ?? "")}`,
        `Kommission ${komm.name} · ${posListe(o).length} Position(en)`, `/app/#lieferung=${encodeURIComponent(nr)}`);
    }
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

  /*
   * Leere Einträge: entstanden, als neue Einträge beim Anlegen ihre Nummer verloren (bis 12.12.2026).
   * Ohne „entfernen“ nur zählen, mit „entfernen“ als gelöscht vermerken. Erfasst wird nur, was
   * wirklich leer ist; sobald etwas eingetragen ist, bleibt der Eintrag stehen.
   */
  app.post<{ Body: { entfernen?: boolean } }>("/api/einkauf/leere", { preHandler: brauche("einkauf") }, async (anfrage) => {
    const b = anfrage.benutzer!;
    const alle = await sql<{ s: string; id: string; d: Daten }[]>`
      select sammlung as s, id, daten as d from daten where not geloescht and sammlung in ('eingangsrechnungen', 'bestellungen', 'bedarf')`;
    const leer = alle.filter(({ s, d }) => {
      const l = (d.lieferant ?? {}) as Daten;
      if (s === "eingangsrechnungen") return d.status === "neu" && !String(l.name ?? "").trim() && !String(d.reNr ?? "").trim()
        && !zahl(d.netto) && !zahl(d.brutto) && !d.datei && !((d.kontierung ?? []) as unknown[]).length && !(d.zuweisung as Daten | undefined)?.an;
      if (s === "bestellungen") return d.status === "entwurf" && !posListe(d).length && !String(l.name ?? "").trim();
      return d.status === "offen" && !posListe(d).length && !String(d.ref ?? "").trim();
    });
    const zaehlen = (s: string) => leer.filter((x) => x.s === s).map((x) => x.id);
    const erg = { eingangsrechnungen: zaehlen("eingangsrechnungen"), bestellungen: zaehlen("bestellungen"), bedarf: zaehlen("bedarf") };
    if (anfrage.body?.entfernen && leer.length) {
      for (const x of leer) {
        await sql`update daten set daten = daten || ${sql.json({ geloeschtVermerk: { grund: "leerer Eintrag", ...wer(b) } } as never)},
          geloescht = true, version = version + 1, geaendert_am = clock_timestamp(), geaendert_von = ${b.name}
          where sammlung = ${x.s} and id = ${x.id}`;
      }
      await protokolliere(b.name, "Leere Einträge entfernt",
        `${erg.eingangsrechnungen.length} Eingangsrechnungen, ${erg.bestellungen.length} Bestellungen, ${erg.bedarf.length} Bedarfsmeldungen: ${leer.map((x) => x.id).join(", ")}`);
    }
    return { ...erg, entfernt: Boolean(anfrage.body?.entfernen) };
  });

  /* ----- Eingangsrechnungen ----- */
  const rRoute = (pfad: string, recht: "einkauf" | "eigene", f: (b: Benutzer, nr: string, r: Daten, body: Daten) => Promise<unknown>) =>
    app.post<{ Params: { nr: string }; Body: Daten }>(`/api/eingangsrechnungen/:nr/${pfad}`, { preHandler: brauche(recht) }, async (anfrage, antwort) => {
      const nr = anfrage.params.nr, r = await laden("eingangsrechnungen", nr);
      if (!r) return antwort.code(404).send({ fehler: "Rechnung nicht gefunden." });
      try { return await f(anfrage.benutzer!, nr, r, anfrage.body ?? {}); }
      catch (e) { const x = e as Error & { code?: number }; return antwort.code(x.code ?? 400).send({ fehler: x.message }); }
    });

  /**
   * Zuweisen und Weiterleiten sind derselbe Schritt, nur mit anderem Absender:
   * Das Büro weist zu, der falsch Zugewiesene leitet weiter. Beides setzt die Prüfvermerke
   * zurück, denn bestätigen muss die Person, die es wirklich beurteilen kann.
   */
  async function zuweisungSetzen(b: Benutzer, nr: string, r: Daten, body: Daten, weiter: boolean): Promise<Daten> {
    const an = String(body.an ?? "").trim();
    const [m] = await sql<{ id: string; name: string; email: string | null }[]>`select id, name, email from mitarbeiter where id::text = ${an} and aktiv and not gesperrt`;
    if (!m) throw nein("Diese Person gibt es nicht oder sie ist nicht aktiv.", 400);
    if (m.id === b.id && weiter) throw nein("An dich selbst weiterleiten geht nicht. Wähle jemand anderen.", 400);
    const vorher = (r.zuweisung ?? {}) as Daten;
    if (weiter && String(vorher.an ?? "") === m.id) throw nein("Die Rechnung liegt schon bei dieser Person.", 400);
    const bis = String(body.bis ?? "").slice(0, 10) || (vorher.bis ? String(vorher.bis) : null);
    const grund = String(body.grund ?? "").trim().slice(0, 500);
    if (weiter && grund.length < 4) throw nein("Bitte kurz schreiben, warum du weiterleitest.", 400);
    const schritt = weiter
      ? `Weitergeleitet an ${m.name}${grund ? ": " + grund : ""}`
      : `Zugewiesen an ${m.name}${vorher.name ? ` (vorher ${String(vorher.name)})` : ""}`;
    const d = await aendern("eingangsrechnungen", nr, {
      status: "zug",
      zuweisung: { ...wer(b), an: m.id, name: m.name, bis, vorher: vorher.name ?? null, grund: grund || null, weitergeleitet: weiter },
      sachlich: null, rueckfrage: null,
    }, b, schritt);
    const l = (r.lieferant ?? {}) as Daten, { brutto } = erSummen(r);
    void pushSenden([m.id], "pruefung", `Rechnung prüfen: ${String(l.name ?? "")}`,
      `${eur(brutto)} · ${nr}${bis ? ` · bis ${datum(bis)}` : ""}${weiter ? ` · von ${b.name}` : ""}`, `/app/#rechnung=${encodeURIComponent(nr)}`);
    void mailSenden({
      // an die Person, die prüfen soll; nur ohne hinterlegte Adresse an rechnung@
      von: VON_INFO(), an: String(m.email ?? "").trim() || VON_RECHNUNG(),
      betreff: `Eingangsrechnung ${nr} bitte prüfen – ${String(l.name ?? "")}`,
      html: mailHtml({
        titel: `Eingangsrechnung ${nr} bitte prüfen`, anrede: `Hallo ${esc(m.name.split(" ")[0])},`,
        absaetze: [
          weiter
            ? `${esc(b.name)} hat diese Rechnung an dich weitergeleitet: ${esc(grund)}`
            : "bitte prüfe, ob die Leistung so erbracht bzw. geliefert wurde.",
          ...(bis ? [`Wir brauchen die Rückmeldung bis ${esc(datum(bis))}.`] : []),
        ],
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
    // Wer die Rechnung vorher hatte, soll nicht weiter darauf warten.
    const raus = String(vorher.an ?? "");
    if (raus && raus !== m.id && raus !== b.id) {
      void pushSenden([raus], "pruefung", `Rechnung ${nr} liegt jetzt bei ${m.name}`, `${b.name} hat sie weitergegeben.`, "");
    }
    if (weiter) {
      void pushSenden(await mitRecht("einkauf", b.id), "freigabe", `Rechnung ${nr} weitergeleitet`,
        `${b.name} → ${m.name}: ${grund}`, `/buero/#er=${encodeURIComponent(nr)}`);
    }
    await protokolliere(b.name, weiter ? "Eingangsrechnung weitergeleitet" : "Eingangsrechnung zugewiesen",
      `${nr} → ${m.name}${grund ? " · " + grund : ""}`);
    return d;
  }

  rRoute("zuweisen", "einkauf", async (b, nr, r, body) => {
    if (["frei", "bezahlt"].includes(String(r.status))) throw nein("Die Rechnung ist schon freigegeben.");
    return zuweisungSetzen(b, nr, r, body, false);
  });

  /** Falsch zugewiesen: Der Empfänger schiebt sie weiter, mit Begründung. */
  rRoute("weiterleiten", "eigene", async (b, nr, r, body) => {
    if (["frei", "bezahlt"].includes(String(r.status))) throw nein("Die Rechnung ist schon freigegeben.");
    const zu = (r.zuweisung ?? {}) as Daten;
    const rechte = (await rechteLaden())[b.rolle];
    if (String(zu.an ?? "") !== b.id && !rechte.einkauf) throw nein("Diese Rechnung ist nicht dir zugewiesen.", 403);
    return zuweisungSetzen(b, nr, r, body, true);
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
    const eigen = (await grenzenVon(b.id)).freigabe;
    if (brutto > eigen) {
      throw nein(`Deine Freigabegrenze liegt bei ${eur(eigen)}. Diese Rechnung über ${eur(brutto)} muss die Geschäftsführung freigeben.`, 403);
    }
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
  /**
   * Löschen mit Pflicht-Grund, solange die Rechnung nicht freigegeben ist. Gelöscht wird nur als
   * Vermerk (geloescht = true), der Datensatz bleibt mit Grund und Verlauf erhalten.
   * Freigegebene Rechnungen sind gebucht: dort hilft nur der Storno der Kontierung.
   */
  rRoute("loeschen", "einkauf", async (b, nr, r, body) => {
    if (["frei", "bezahlt"].includes(String(r.status))) throw nein("Freigegebene Rechnungen werden nicht gelöscht. Bitte die Kontierung stornieren.");
    const grund = String(body.grund ?? "").trim();
    if (grund.length < 4) throw nein("Bitte kurz den Grund für das Löschen eintragen.", 400);
    await aendern("eingangsrechnungen", nr, { geloeschtVermerk: { grund, ...wer(b) } }, b, "Gelöscht: " + grund);
    await sql`update daten set geloescht = true, version = version + 1, geaendert_am = clock_timestamp(), geaendert_von = ${b.name}
      where sammlung = 'eingangsrechnungen' and id = ${nr}`;
    await protokolliere(b.name, "Eingangsrechnung gelöscht", `${nr} · ${String((r.lieferant as Daten | undefined)?.name ?? "ohne Lieferant")} · Grund: ${grund}`);
    return { ok: true };
  });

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

  /* ---------- Bedarfsmeldung ---------- */

  const bmRoute = (pfad: string, recht: "einkauf" | "eigene", f: (b: Benutzer, nr: string, m: Daten, body: Daten) => Promise<unknown>) =>
    app.post<{ Params: { nr: string }; Body: Daten }>(`/api/bedarf/:nr/${pfad}`, { preHandler: brauche(recht) }, async (anfrage, antwort) => {
      const nr = anfrage.params.nr, m = await laden("bedarf", nr);
      if (!m) return antwort.code(404).send({ fehler: "Bedarfsmeldung nicht gefunden." });
      try { return await f(anfrage.benutzer!, nr, m, anfrage.body ?? {}); }
      catch (e) { const x = e as Error & { code?: number }; return antwort.code(x.code ?? 400).send({ fehler: x.message }); }
    });

  /**
   * Der Monteur schickt seine Meldung ans Büro. Will er selbst abholen, zählt seine
   * Obergrenze – darüber muss das Büro ran, damit niemand unbemerkt groß einkauft.
   */
  bmRoute("einreichen", "eigene", async (b, nr, m) => {
    if (String(m.tech ?? "") !== b.id && !(await rechteLaden())[b.rolle].einkauf) throw nein("Das ist nicht deine Meldung.", 403);
    if (String(m.status) !== "offen") throw nein("Die Meldung ist schon beim Büro.");
    if (!posListe(m).length) throw nein("Bitte zuerst eintragen, was du brauchst.", 400);
    if (!String(m.ref ?? "").trim()) throw nein("Bitte eintragen, wofür du das brauchst.", 400);
    const schaetzung = zahl(m.schaetzung);
    if (m.abholung) {
      if (schaetzung <= 0) throw nein("Bitte den geschätzten Betrag eintragen, wenn du selbst abholen willst.", 400);
      const g = (await grenzenVon(b.id)).bedarf;
      if (schaetzung > g) {
        throw nein(g > 0
          ? `Dein Rahmen zum Selbstabholen liegt bei ${eur(g)}. Melde es trotzdem ohne Haken „selbst abholen“, dann bestellt das Büro.`
          : "Zum Selbstabholen hast du keinen Rahmen. Melde es ohne den Haken, dann bestellt das Büro.", 403);
      }
    }
    const d = await aendern("bedarf", nr, { status: "gemeldet", gemeldet: wer(b) }, b, "Ans Büro gemeldet");
    const artText = String(ZUORDNUNG[String(m.art) as keyof typeof ZUORDNUNG] ?? "");
    void pushSenden(await mitRecht("einkauf", b.id), "lieferung", `Bedarf von ${b.name}`,
      `${posListe(m).length} Position(en) · ${artText} ${String(m.ref ?? "")}${m.abholung ? " · will selbst abholen" : ""}`,
      `/buero/#bedarf=${encodeURIComponent(nr)}`);
    void mailSenden({
      von: VON_INFO(), an: EINKAUF(), betreff: `Bedarfsmeldung ${nr} von ${b.name}`,
      html: mailHtml({
        titel: `Bedarfsmeldung ${nr}`, anrede: "Hallo Einkauf,",
        absaetze: [`${esc(b.name)} braucht Material.${m.abholung ? " Er möchte es selbst beim Großhändler abholen (Kommission)." : ""}`],
        fakten: [
          ["Für", esc(`${artText} ${String(m.ref ?? "")}`)],
          ...(m.lieferant ? [["Wunschlieferant", esc(String((m.lieferant as Daten).name ?? ""))] as [string, string]] : []),
          ...(schaetzung > 0 ? [["Geschätzt", esc(eur(schaetzung))] as [string, string]] : []),
          ...(m.bemerkung ? [["Bemerkung", esc(String(m.bemerkung))] as [string, string]] : []),
        ],
        tabelle: {
          kopf: ["Menge", "Artikel", "Bezeichnung"],
          zeilen: posListe(m).map((p) => [`${zahl(p.menge)} ${String(p.einheit ?? "")}`, esc(String(p.nr ?? "–")), esc(String(p.bez ?? ""))]),
        },
        nachher: link("") ? [`<a href="${esc(link(`/buero/#bedarf=${encodeURIComponent(nr)}`))}" style="color:#C2510B">Im Büro öffnen</a>`] : [],
        gruss: "N-Flow", absender: VON_INFO(), firma: await firmaLaden(), intern: true,
      }),
    }).catch(() => {});
    await protokolliere(b.name, "Bedarf gemeldet", `${nr} · ${artText} ${String(m.ref ?? "")}`);
    return d;
  });

  /** Aus der Meldung wird ein Bestellentwurf. Abholung heißt Kommission. */
  bmRoute("bestellung", "einkauf", async (b, nr, m, body) => {
    if (m.bestellung) throw nein(`Daraus ist schon die Bestellung ${String(m.bestellung)} geworden.`);
    if (String(m.status) === "abgelehnt") throw nein("Die Meldung ist abgelehnt. Bitte zuerst wieder öffnen.");
    const abholung = body.abholung == null ? Boolean(m.abholung) : Boolean(body.abholung);
    const lief = { ...((m.lieferant ?? {}) as Daten), ...((body.lieferant ?? {}) as Daten) };
    const [bNr] = await nummernZiehen("B", 1);
    const [t] = await sql<{ kuerzel: string; name: string }[]>`select kuerzel, name from mitarbeiter where id::text = ${String(m.tech ?? "")}`;
    const bestellung: Daten = {
      nr: bNr, status: "entwurf", art: abholung ? "kommission" : "lieferung",
      lieferant: lief, positionen: posListe(m).map((p) => ({ bez: p.bez ?? "", nr: p.nr ?? "", menge: zahl(p.menge) || 1, einheit: p.einheit ?? "Stk.", ep: zahl(p.ep) })),
      zweck: { art: m.art ?? "kosten", ref: m.ref ?? "" },
      lieferort: abholung ? `Abholung bei ${String(lief.name ?? "Großhändler")}` : String(body.lieferort ?? ""),
      tech: m.tech ?? null, termin: String(body.termin ?? m.termin ?? "").slice(0, 10) || null,
      bemerkung: m.bemerkung ?? "", bedarf: nr,
      ...(abholung ? { kommission: { name: `NOVIS ${t?.kuerzel ?? ""} ${bNr}`.replace(/\s+/g, " ").trim(), abholer: t?.name ?? "NOVIS Anlagentechnik", ab: String(body.termin ?? m.termin ?? "").slice(0, 10) || null } } : {}),
      erstellt: { ...wer(b), ausBedarf: nr },
      verlauf: [{ schritt: `Aus Bedarfsmeldung ${nr}`, ...wer(b) }],
    };
    await sql`insert into daten (sammlung, id, daten, geaendert_von) values ('bestellungen', ${bNr}, ${sql.json(bestellung as never)}, ${b.name})`;
    const d = await aendern("bedarf", nr, { status: "bestellt", bestellung: bNr, entschieden: wer(b) }, b, `Bestellentwurf ${bNr} angelegt`);
    await protokolliere(b.name, "Bedarf übernommen", `${nr} → ${bNr}${abholung ? " (Kommission)" : ""}`);
    return { ...d, bestellung: bNr };
  });

  bmRoute("ablehnen", "einkauf", async (b, nr, m, body) => {
    if (m.bestellung) throw nein("Daraus ist schon eine Bestellung geworden.");
    const grund = String(body.grund ?? "").trim().slice(0, 500);
    if (!grund) throw nein("Bitte einen Grund angeben.", 400);
    const d = await aendern("bedarf", nr, { status: "abgelehnt", entschieden: { ...wer(b), grund } }, b, "Abgelehnt: " + grund);
    if (m.tech) void pushSenden([String(m.tech)], "lieferung", `Bedarfsmeldung ${nr} abgelehnt`, grund, "");
    await protokolliere(b.name, "Bedarf abgelehnt", `${nr} · ${grund}`);
    return d;
  });

  /** Was der angemeldete Mitarbeiter selbst darf – die App zeigt es ihm, bevor er meldet. */
  app.get("/api/einkauf/grenzen", { preHandler: brauche("eigene") }, async (anfrage) => {
    const g = await grenzenVon(anfrage.benutzer!.id);
    const endlich = (x: number) => (Number.isFinite(x) ? x : null);
    return { bedarf: endlich(g.bedarf), bestellung: endlich(g.bestellung), freigabe: endlich(g.freigabe) };
  });
}
