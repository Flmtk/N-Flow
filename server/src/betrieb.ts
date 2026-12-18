import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { appendFile, mkdir, open, readdir, rm, stat, statfs, writeFile, copyFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import postgres from "postgres";
import type { FastifyInstance } from "fastify";
import { config, microsoftAktiv } from "./config.js";
import { sql } from "./db.js";
import { protokolliere } from "./protokoll.js";
import { brauche } from "./sitzung.js";
import { mailSenden } from "./mail.js";
import { esc, firmaLaden, logoPng, mailHtml, VON_INFO } from "./mailvorlage.js";
import { pdfAusHtml } from "./druck.js";
import { RECHNUNG_FEST } from "./fakturierung.js";
import { sperren } from "./routes/oeffentlich.js";
import { ablageWurzel, dateienListe, elementLoeschen, herunterladen, hochladen, hochladenDatei, ordner, spEingerichtet } from "./sharepoint.js";

/**
 * Betrieb: jede Nacht eine verschlüsselte Kopie der Sicherung außer Haus (SharePoint),
 * jeden Morgen ein Prüflauf mit kurzer Mail und PDF, sonntags ein Wiederherstellungstest
 * aus der Kopie und ein Wochenbericht. Alles intern, nichts geht an Kunden.
 */

type Stufe = "ok" | "warnung" | "fehler";
type Daten = Record<string, unknown>;
interface Pruefung { bereich: string; name: string; stufe: Stufe; text: string }
type Art = "kopie" | "pruefung" | "wiederherstellung" | "woche";

const SICHERUNGEN = () => process.env.SICHERUNG_PFAD || "/sicherungen";
const UHR_KOPIE = () => (process.env.BETRIEB_KOPIE_UHRZEIT || "03:00").trim();
const UHR_TEST = () => (process.env.BETRIEB_TEST_UHRZEIT || "04:00").trim();
const UHR_BERICHT = () => (process.env.BETRIEB_BERICHT_UHRZEIT || "06:30").trim();
const PG_RESTORE = () => process.env.PG_RESTORE || "pg_restore";
const BEHALTEN: Record<string, number> = { "Täglich": 14, "Wöchentlich": 8, "Monatlich": 12 };
const MAGIE = Buffer.from("NFLOWSIC1"); // Kennung des Dateiformats: MAGIE | IV (12) | verschlüsselt | Tag (16)

/* ---------- Zeit (deutsche Zeit) ---------- */
const tag = (d = new Date()) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
const uhr = (d = new Date()) => d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const wochentag = (t: string) => new Date(t + "T12:00:00Z").getUTCDay(); // 0 = Sonntag
const plusTage = (t: string, n: number) => { const d = new Date(t + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const deDatum = (t: string) => new Date(t + "T12:00:00Z").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
const deZeit = (d: Date | string) => new Date(d).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const mb = (b: number) => b >= 1024 ** 3 ? (b / 1024 ** 3).toFixed(2).replace(".", ",") + " GB" : b >= 1024 ** 2 ? (b / 1024 ** 2).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(b / 1024)) + " kB";
function kw(t: string): number {
  const d = new Date(t + "T12:00:00Z"); const w = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - w + 3);
  const j = new Date(Date.UTC(d.getUTCFullYear(), 0, 4)); return 1 + Math.round(((d.getTime() - j.getTime()) / 864e5 - 3 + ((j.getUTCDay() + 6) % 7)) / 7);
}

/* ---------- Schlüssel und Verschlüsselung ---------- */
function schluessel(): Buffer | null {
  const s = (process.env.SICHERUNG_SCHLUESSEL || "").trim();
  if (!s) return null;
  const b = /^[0-9a-f]{64}$/i.test(s) ? Buffer.from(s, "hex") : Buffer.from(s, "base64");
  return b.length === 32 ? b : null;
}
/** Kurze Kennung des Schlüssels (nicht der Schlüssel selbst), damit man sieht, welcher verwendet wurde */
const schluesselKennung = (k: Buffer) => createHash("sha256").update(k).digest("hex").slice(0, 8);

function hashStrom(h: ReturnType<typeof createHash>) {
  return new Transform({ transform(c, _e, w) { h.update(c); w(null, c); } });
}

/** AES-256-GCM. Gibt die Prüfsumme (SHA-256) der unverschlüsselten Datei zurück. */
export async function verschluesseln(quelle: string, ziel: string, k: Buffer): Promise<string> {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", k, iv), h = createHash("sha256");
  await writeFile(ziel, Buffer.concat([MAGIE, iv]));
  await pipeline(createReadStream(quelle), hashStrom(h), c, createWriteStream(ziel, { flags: "a" }));
  await appendFile(ziel, c.getAuthTag());
  return h.digest("hex");
}

export async function entschluesseln(quelle: string, ziel: string, k: Buffer): Promise<string> {
  const f = await open(quelle, "r");
  const groesse = (await f.stat()).size;
  const kopf = Buffer.alloc(MAGIE.length + 12), tagB = Buffer.alloc(16);
  if (groesse < kopf.length + 16) { await f.close(); throw new Error("Datei zu kurz, keine gültige Sicherung."); }
  await f.read(kopf, 0, kopf.length, 0); await f.read(tagB, 0, 16, groesse - 16); await f.close();
  if (!kopf.subarray(0, MAGIE.length).equals(MAGIE)) throw new Error("Keine N-Flow-Sicherung (Dateikennung fehlt).");
  const d = createDecipheriv("aes-256-gcm", k, kopf.subarray(MAGIE.length)); d.setAuthTag(tagB);
  const h = createHash("sha256");
  try {
    await pipeline(createReadStream(quelle, { start: kopf.length, end: groesse - 17 }), d, hashStrom(h), createWriteStream(ziel));
  } catch (e) {
    await rm(ziel, { force: true });
    throw new Error(/auth/i.test((e as Error).message) ? "Entschlüsseln fehlgeschlagen: falscher Schlüssel oder Datei beschädigt." : (e as Error).message);
  }
  return h.digest("hex");
}

/* ---------- Ziel der Kopie: SharePoint, sonst ein Ordner (z. B. NAS, später der Server in Frankfurt) ---------- */
interface Ziel {
  name: string;
  datei(pfad: string[], datei: string): Promise<string | null>;
  puffer(pfad: string[], inhalt: Buffer, typ: string): Promise<string | null>;
  liste(pfad: string[]): Promise<{ id: string; name: string; groesse: number }[]>;
  laden(id: string, ziel: string): Promise<void>;
  loeschen(id: string): Promise<void>;
}

function zielWaehlen(): Ziel | null {
  if (spEingerichtet()) {
    const betrieb = async () => (await ordner("wurzel:Betrieb", await ablageWurzel(), "Betrieb")).id;
    return {
      name: "SharePoint",
      datei: async (p, d) => (await hochladenDatei(await betrieb(), p, d)).webUrl ?? null,
      puffer: async (p, i, t) => (await hochladen(await betrieb(), p, i, t)).webUrl ?? null,
      liste: async (p) => (await dateienListe(await betrieb(), p)).map((x) => ({ id: x.id, name: x.name, groesse: x.size })),
      laden: (id, z) => herunterladen(id, z),
      loeschen: (id) => elementLoeschen(id),
    };
  }
  const o = (process.env.SICHERUNG_KOPIE_ORDNER || "").trim();
  if (!o) return null;
  const basis = path.join(o, "Betrieb");
  const voll = (p: string[]) => path.join(basis, ...p);
  return {
    name: "Ordner " + o,
    datei: async (p, d) => { await mkdir(path.dirname(voll(p)), { recursive: true }); await copyFile(d, voll(p)); return null; },
    puffer: async (p, i) => { await mkdir(path.dirname(voll(p)), { recursive: true }); await writeFile(voll(p), i); return null; },
    liste: async (p) => {
      try {
        const n = await readdir(voll(p));
        return Promise.all(n.map(async (x) => ({ id: path.join(voll(p), x), name: x, groesse: (await stat(path.join(voll(p), x))).size })));
      } catch { return []; }
    },
    laden: async (id, z) => { await copyFile(id, z); },
    loeschen: async (id) => { await rm(id, { force: true }); },
  };
}

/* ---------- Läufe speichern ---------- */
async function speichern(art: Art, datum: string, stufe: Stufe, ergebnis: Daten, url: string | null = null) {
  await sql`insert into betrieb_laeufe (art, datum, stufe, ergebnis, url) values (${art}, ${datum}, ${stufe}, ${sql.json(ergebnis as never)}, ${url})
    on conflict (art, datum) do update set stufe = excluded.stufe, ergebnis = excluded.ergebnis, url = excluded.url, erstellt = now()`;
}
async function letzter(art: Art) {
  const [z] = await sql<{ datum: string; stufe: Stufe; ergebnis: Daten; url: string | null; erstellt: Date }[]>`
    select datum::text, stufe, ergebnis, url, erstellt from betrieb_laeufe where art = ${art} order by datum desc limit 1`;
  return z ?? null;
}
const gesamt = (l: { stufe: Stufe }[]): Stufe => l.some((x) => x.stufe === "fehler") ? "fehler" : l.some((x) => x.stufe === "warnung") ? "warnung" : "ok";

async function neuesteSicherung() {
  const ordnerT = path.join(SICHERUNGEN(), "taeglich");
  try {
    const liste = (await Promise.all((await readdir(ordnerT)).filter((d) => d.endsWith(".dump")).map(async (d) => {
      const s = await stat(path.join(ordnerT, d)); return { datei: path.join(ordnerT, d), name: d, zeit: s.mtime, groesse: s.size };
    }))).sort((a, b) => b.zeit.getTime() - a.zeit.getTime());
    return liste;
  } catch { return []; }
}

/* ---------- 1. Kopie außer Haus ---------- */
export async function kopieMachen(datum = tag()): Promise<Stufe> {
  const start = Date.now(), k = schluessel(), ziel = zielWaehlen();
  const fertig = async (stufe: Stufe, e: Daten, url: string | null = null) => { await speichern("kopie", datum, stufe, { ...e, dauer: Math.round((Date.now() - start) / 1000) }, url); return stufe; };
  if (!k) return fertig("fehler", { text: "In der .env fehlt SICHERUNG_SCHLUESSEL (32 Byte, Base64). Ohne Schlüssel wird keine Kopie außer Haus gelegt." });
  if (!ziel) return fertig("fehler", { text: "Kein Ziel für die Kopie: SharePoint ist nicht eingerichtet und SICHERUNG_KOPIE_ORDNER ist leer." });
  const [neu] = await neuesteSicherung();
  if (!neu) return fertig("fehler", { text: "Im Sicherungsordner liegt keine Sicherung." });
  const alterStd = (Date.now() - neu.zeit.getTime()) / 36e5;
  const tmp = path.join(os.tmpdir(), `nflow-kopie-${process.pid}.enc`);
  try {
    const summe = await verschluesseln(neu.datei, tmp, k);
    const groesse = (await stat(tmp)).size;
    const name = neu.name.replace(/\.dump$/, ".nflow-sicherung");
    const ordnerArten = ["Täglich", ...(wochentag(datum) === 0 ? ["Wöchentlich"] : []), ...(datum.endsWith("-01") ? ["Monatlich"] : [])];
    let url: string | null = null;
    for (const o of ordnerArten) {
      const u = await ziel.datei(["Sicherungen", o, name], tmp);
      url ??= u;
      // Alte Kopien aufräumen (in SharePoint landen sie im Papierkorb, 93 Tage wiederherstellbar)
      const alle = (await ziel.liste(["Sicherungen", o])).filter((x) => x.name.endsWith(".nflow-sicherung")).sort((a, b) => b.name.localeCompare(a.name));
      for (const alt of alle.slice(BEHALTEN[o])) await ziel.loeschen(alt.id).catch(() => {});
    }
    const stufe: Stufe = alterStd > 26 ? "warnung" : "ok";
    return fertig(stufe, {
      text: `${neu.name} verschlüsselt nach ${ziel.name} (${ordnerArten.join(", ")})${stufe === "warnung" ? ` · Achtung: Sicherung ist ${Math.round(alterStd)} Stunden alt` : ""}`,
      datei: name, quelle: neu.name, groesse, original: neu.groesse, sha256: summe, schluessel: schluesselKennung(k), ziel: ziel.name, ordner: ordnerArten,
    }, url);
  } catch (e) {
    return fertig("fehler", { text: "Kopie fehlgeschlagen: " + (e as Error).message, quelle: neu.name });
  } finally {
    await rm(tmp, { force: true });
  }
}

/* ---------- 2. Wiederherstellungstest ---------- */
function prozess(befehl: string, args: string[], env: NodeJS.ProcessEnv): Promise<{ code: number; aus: string }> {
  return new Promise((ok) => {
    const p = spawn(befehl, args, { env: { ...process.env, ...env } });
    let aus = "";
    p.stdout.on("data", (d) => (aus += d)); p.stderr.on("data", (d) => (aus += d));
    p.on("error", (e) => ok({ code: -1, aus: e.message }));
    p.on("close", (code) => ok({ code: code ?? -1, aus: aus.slice(-2000) }));
  });
}

async function zaehlen(db: postgres.Sql): Promise<Record<string, number>> {
  const z: Record<string, number> = {};
  for (const r of await db<{ s: string; n: number }[]>`select sammlung as s, count(*)::int as n from daten where not geloescht group by sammlung`) z[r.s] = r.n;
  for (const t of ["mitarbeiter", "dateien", "protokoll"]) {
    const [r] = await db.unsafe<{ n: number }[]>(`select count(*)::int as n from ${t}`); z["Tabelle " + t] = r.n;
  }
  return z;
}

export async function wiederherstellungTesten(datum = tag()): Promise<Stufe> {
  const start = Date.now(), k = schluessel(), ziel = zielWaehlen();
  const tmpEnc = path.join(os.tmpdir(), `nflow-test-${process.pid}.enc`), tmpDump = path.join(os.tmpdir(), `nflow-test-${process.pid}.dump`);
  const PRUEF_DB = "nflow_pruef";
  const fertig = async (stufe: Stufe, e: Daten) => { await speichern("wiederherstellung", datum, stufe, { ...e, dauer: Math.round((Date.now() - start) / 1000) }); return stufe; };
  try {
    let quelle = "";
    let erwartet: string | null = null;
    if (ziel && k) {
      // Wie im Ernstfall: die Kopie von außer Haus holen und entschlüsseln
      const liste = (await ziel.liste(["Sicherungen", "Täglich"])).filter((x) => x.name.endsWith(".nflow-sicherung")).sort((a, b) => b.name.localeCompare(a.name));
      if (!liste.length) return fertig("fehler", { text: `In ${ziel.name} liegt noch keine Kopie.` });
      const neu = liste[0];
      await ziel.laden(neu.id, tmpEnc);
      const summe = await entschluesseln(tmpEnc, tmpDump, k);
      const [kz] = await sql<{ e: Daten }[]>`select ergebnis as e from betrieb_laeufe where art = 'kopie' and ergebnis->>'datei' = ${neu.name} order by datum desc limit 1`;
      erwartet = (kz?.e?.sha256 as string) ?? null;
      if (erwartet && erwartet !== summe) return fertig("fehler", { text: "Die Kopie unterscheidet sich von der Sicherung (Prüfsumme). Datei beschädigt?", datei: neu.name });
      quelle = `${neu.name} aus ${ziel.name}, entschlüsselt`;
    } else {
      const [neu] = await neuesteSicherung();
      if (!neu) return fertig("fehler", { text: "Keine Sicherung vorhanden." });
      await copyFile(neu.datei, tmpDump);
      quelle = `${neu.name} (nur lokal, keine Kopie außer Haus eingerichtet)`;
    }
    const u = new URL(config.datenbankUrl);
    await sql.unsafe(`drop database if exists ${PRUEF_DB}`);
    await sql.unsafe(`create database ${PRUEF_DB}`);
    const r = await prozess(PG_RESTORE(), ["--no-owner", "--no-privileges", "--exit-on-error", "-d", PRUEF_DB, tmpDump], {
      PGHOST: u.hostname, PGPORT: u.port || "5432", PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password),
    });
    if (r.code !== 0) return fertig("fehler", { text: "Zurückspielen fehlgeschlagen: " + r.aus.split("\n").filter(Boolean).slice(-2).join(" "), quelle });
    u.pathname = "/" + PRUEF_DB;
    const pdb = postgres(u.toString(), { max: 1, onnotice: () => {} });
    const zurueck = await zaehlen(pdb).finally(() => pdb.end({ timeout: 5 }));
    const live = await zaehlen(sql);
    const zeilen: [string, number, number][] = [], probleme: string[] = [];
    for (const key of Object.keys({ ...live, ...zurueck }).sort()) {
      const a = live[key] ?? 0, b = zurueck[key] ?? 0;
      zeilen.push([key, b, a]);
      if (a > 0 && b === 0) probleme.push(`${key}: leer`);
      else if (b < a * 0.9 - 5 && !key.endsWith("protokoll")) probleme.push(`${key}: ${b} statt ${a}`);
    }
    const stufe: Stufe = probleme.some((p) => p.endsWith("leer")) ? "fehler" : probleme.length ? "warnung" : "ok";
    return fertig(stufe, {
      text: stufe === "ok" ? `Zurückgespielt und vollständig: ${Object.values(zurueck).reduce((s, n) => s + n, 0)} Datensätze.` : "Auffällig: " + probleme.join(", "),
      quelle, zaehlung: zeilen, pruefsumme: erwartet ? "stimmt" : "nicht vorhanden",
    });
  } catch (e) {
    return fertig("fehler", { text: "Test fehlgeschlagen: " + (e as Error).message });
  } finally {
    await rm(tmpEnc, { force: true }); await rm(tmpDump, { force: true });
    await sql.unsafe(`drop database if exists ${PRUEF_DB}`).catch(() => {});
  }
}

/* ---------- Lücken im Rechnungsnummernkreis (GoBD) ---------- */
/**
 * Jede Rechnungsnummer gehört zu genau einem Dokument. Fehlt eine Nummer zwischen der ersten und
 * der letzten des Jahres oder hat der Zähler Nummern gezogen, zu denen es keine Rechnung gibt, ist das
 * eine Lücke. Sie lässt sich nicht löschen, nur mit einem Vermerk dauerhaft erklären.
 */
export async function rechnungsLuecken() {
  const ids = (await sql<{ id: string }[]>`select id from daten where sammlung = 'rechnungen'`).map((x) => x.id);
  const vermerke = new Map((await sql<{ nr: string; grund: string; von: string; zeit: Date }[]>`select nr, grund, von, zeit from nummern_vermerke`).map((v) => [v.nr, v]));
  const kreise = new Map((await sql<{ jahr: number; letzte: number }[]>`select jahr, letzte from nummernkreise where kreis = 'RE'`).map((k) => [String(k.jahr), k.letzte]));
  const jahre: Record<string, Set<number>> = {};
  for (const id of ids) { const m = /^RE-(\d{4})-(\d+)$/.exec(id); if (m) (jahre[m[1]] ??= new Set()).add(+m[2]); }
  const luecken: { nr: string; vermerk: { grund: string; von: string; zeit: Date } | null }[] = [];
  let kreisZuNiedrig = "";
  for (const j of new Set([...Object.keys(jahre), ...kreise.keys()])) {
    const n = jahre[j] ?? new Set<number>(), max = Math.max(0, ...n), min = n.size ? Math.min(...n) : 1, letzte = kreise.get(j) ?? 0;
    if (letzte < max) kreisZuNiedrig = `Nummernkreis ${j} steht auf ${letzte}, es gibt aber schon Nummer ${max}. Doppelte Nummern drohen.`;
    for (let i = min; i <= Math.max(max, letzte); i++) {
      if (n.has(i)) continue;
      const nr = `RE-${j}-${String(i).padStart(4, "0")}`;
      luecken.push({ nr, vermerk: vermerke.get(nr) ?? null });
    }
  }
  return { luecken, kreisZuNiedrig };
}

/* ---------- 3. Prüfungen ---------- */
async function zertifikatTage(): Promise<number | null> {
  const u = new URL(config.baseUrl);
  if (u.protocol !== "https:") return null;
  return new Promise((ok) => {
    const s = tls.connect({ host: u.hostname, port: 443, servername: u.hostname, timeout: 10_000 }, () => {
      const c = s.getPeerCertificate(); s.end();
      ok(c?.valid_to ? Math.floor((new Date(c.valid_to).getTime() - Date.now()) / 864e5) : null);
    });
    s.on("error", () => ok(-1)); s.on("timeout", () => { s.destroy(); ok(-1); });
  });
}

export async function pruefungen(datum: string): Promise<Pruefung[]> {
  const P: Pruefung[] = [];
  const add = (bereich: string, name: string, stufe: Stufe, text: string): void => { P.push({ bereich, name, stufe, text }); };
  const sicher = async (bereich: string, name: string, f: () => Promise<unknown>) => {
    try { await f(); } catch (e) { add(bereich, name, "fehler", "Prüfung nicht möglich: " + (e as Error).message); }
  };

  // Datensicherung
  await sicher("Datensicherung", "Nächtliche Sicherung", async () => {
    const [neu, vor] = await neuesteSicherung();
    if (!neu) return add("Datensicherung", "Nächtliche Sicherung", "fehler", "Keine Sicherung gefunden.");
    const alter = (Date.now() - neu.zeit.getTime()) / 36e5;
    const kleiner = vor && neu.groesse < vor.groesse * 0.5;
    add("Datensicherung", "Nächtliche Sicherung", alter > 26 ? "fehler" : kleiner ? "warnung" : "ok",
      `${deZeit(neu.zeit)} Uhr · ${mb(neu.groesse)}${alter > 26 ? ` · ${Math.round(alter)} Stunden alt` : ""}${kleiner ? ` · nur halb so groß wie die vorige (${mb(vor.groesse)})` : ""}`);
  });
  await sicher("Datensicherung", "Kopie außer Haus", async () => {
    const k = await letzter("kopie");
    if (!k) return add("Datensicherung", "Kopie außer Haus", "fehler", "Noch keine Kopie gemacht.");
    const alt = (Date.now() - new Date(k.erstellt).getTime()) / 36e5 > 26;
    add("Datensicherung", "Kopie außer Haus", alt ? "fehler" : k.stufe, `${deZeit(k.erstellt)} Uhr · ${String(k.ergebnis.text ?? "")}${k.ergebnis.groesse ? " · " + mb(Number(k.ergebnis.groesse)) : ""}`);
  });
  await sicher("Datensicherung", "Wiederherstellungstest", async () => {
    const w = await letzter("wiederherstellung");
    if (!w) return add("Datensicherung", "Wiederherstellungstest", "warnung", "Noch nicht durchgeführt. Läuft sonntags automatisch.");
    const tage = Math.floor((Date.now() - new Date(w.erstellt).getTime()) / 864e5);
    add("Datensicherung", "Wiederherstellungstest", tage > 8 ? "warnung" : w.stufe, `${deDatum(w.datum)} · ${String(w.ergebnis.text ?? "")}`);
  });

  // Daten
  const rechnungen = await sql<{ id: string; d: Daten; geloescht: boolean }[]>`select id, daten as d, geloescht from daten where sammlung = 'rechnungen'`;
  await sicher("Daten", "Rechnungsnummern lückenlos", async () => {
    const { luecken, kreisZuNiedrig } = await rechnungsLuecken();
    if (kreisZuNiedrig) return add("Daten", "Rechnungsnummern lückenlos", "fehler", kreisZuNiedrig);
    const offen = luecken.filter((l) => !l.vermerk), erklaert = luecken.length - offen.length;
    add("Daten", "Rechnungsnummern lückenlos", offen.length ? "fehler" : "ok",
      offen.length ? `Unerklärte Lücken: ${offen.slice(0, 8).map((l) => l.nr).join(", ")}${offen.length > 8 ? " …" : ""}. Bitte in Administration › Betrieb einen Vermerk eintragen.`
        : `${rechnungen.length} Rechnungen, ${erklaert ? `${erklaert} ${erklaert === 1 ? "Lücke mit Vermerk" : "Lücken mit Vermerk"}` : "keine Lücke"}`);
  });
  await sicher("Daten", "Festgeschriebene Rechnungen unverändert", async () => {
    const bekannt = new Map((await sql<{ re: string; summe: string }[]>`select re, summe from betrieb_pruefsummen`).map((x) => [x.re, x.summe]));
    const geaendert: string[] = [], geloescht: string[] = [];
    let neu = 0;
    for (const r of rechnungen) {
      const fest: Daten = {};
      for (const k of RECHNUNG_FEST) fest[k] = r.d[k] ?? null;
      const summe = createHash("sha256").update(JSON.stringify(fest)).digest("hex");
      const alt = bekannt.get(r.id);
      if (r.geloescht) geloescht.push(r.id);
      if (!alt) { await sql`insert into betrieb_pruefsummen (re, summe) values (${r.id}, ${summe}) on conflict do nothing`; neu++; }
      else if (alt !== summe) geaendert.push(r.id);
    }
    const stufe: Stufe = geaendert.length || geloescht.length ? "fehler" : "ok";
    add("Daten", "Festgeschriebene Rechnungen unverändert", stufe,
      stufe === "ok" ? `${rechnungen.length} geprüft${neu ? `, ${neu} neu erfasst` : ""}` : [geaendert.length ? `Verändert: ${geaendert.join(", ")}` : "", geloescht.length ? `Gelöscht: ${geloescht.join(", ")}` : ""].filter(Boolean).join(" · "));
  });
  await sicher("Daten", "Nummernkreise", async () => {
    const probleme: string[] = [];
    for (const [kreis, s, muster] of [["ANG", "angebote", /^ANG-(\d{4})-(\d+)$/], ["SB", "berichte", /^SB-(\d{4})-(\d+)$/], ["ER", "eingangsrechnungen", /^ER-(\d{4})-(\d+)$/]] as const) {
      const ids = await sql<{ id: string }[]>`select id from daten where sammlung = ${s}`;
      const j = String(new Date().getFullYear());
      const max = Math.max(0, ...ids.map((x) => muster.exec(x.id)).filter((m) => m && m[1] === j).map((m) => +m![2]));
      const [k] = await sql<{ letzte: number }[]>`select letzte from nummernkreise where kreis = ${kreis} and jahr = ${+j}`;
      if (max && (!k || k.letzte < max)) probleme.push(`${kreis}: Zähler ${k?.letzte ?? 0}, vergeben bis ${max}`);
    }
    add("Daten", "Nummernkreise", probleme.length ? "fehler" : "ok", probleme.length ? probleme.join(" · ") : "Zähler passen zu den vergebenen Nummern");
  });
  await sicher("Daten", "Aufträge ohne Anlage", async () => {
    const [r] = await sql<{ n: number; ids: string[] }[]>`
      select count(*)::int as n, (array_agg(o.id order by o.id))[1:5] as ids from daten o
      where o.sammlung = 'auftraege' and not o.geloescht and coalesce(o.daten->>'nv', '') not in ('', 'INTERN')
        and not exists (select 1 from daten a where a.sammlung = 'anlagen' and not a.geloescht and a.id = o.daten->>'nv')`;
    add("Daten", "Aufträge ohne Anlage", r.n ? "warnung" : "ok", r.n ? `${r.n} Aufträge verweisen auf eine fehlende Anlage: ${r.ids.join(", ")}` : "Alle Aufträge haben eine Anlage");
  });

  // Technik
  await sicher("Technik", "Speicherplatz", async () => {
    const f = await statfs(SICHERUNGEN()).catch(() => statfs("/"));
    const frei = f.bavail * f.bsize, ges = f.blocks * f.bsize, anteil = frei / ges;
    add("Technik", "Speicherplatz", anteil < 0.1 ? "fehler" : anteil < 0.2 ? "warnung" : "ok", `${mb(frei)} frei von ${mb(ges)} (${Math.round(anteil * 100)} %)`);
  });
  await sicher("Technik", "Datenbank", async () => {
    const [d] = await sql<{ g: string }[]>`select pg_size_pretty(pg_database_size(current_database())) as g`;
    add("Technik", "Datenbank", "ok", `erreichbar · ${d.g}`);
  });
  await sicher("Technik", "HTTPS-Zertifikat", async () => {
    const t = await zertifikatTage();
    if (t === null) return add("Technik", "HTTPS-Zertifikat", "ok", "nicht geprüft (Adresse ohne https)");
    add("Technik", "HTTPS-Zertifikat", t < 0 ? "fehler" : t < 5 ? "fehler" : t < 14 ? "warnung" : "ok", t < 0 ? "Zertifikat nicht abrufbar" : `gültig noch ${t} Tage`);
  });
  await sicher("Technik", "SharePoint-Ablage", async () => {
    if (!spEingerichtet()) return add("Technik", "SharePoint-Ablage", "warnung", "SharePoint ist nicht eingerichtet");
    const [z] = await sql<{ fehler: number; haengt: number }[]>`select count(*) filter (where status = 'fehler')::int as fehler,
      count(*) filter (where status = 'offen' and naechster < now() - interval '1 hour')::int as haengt from ablage`;
    add("Technik", "SharePoint-Ablage", z.fehler ? "fehler" : z.haengt ? "warnung" : "ok",
      z.fehler || z.haengt ? `${z.fehler} fehlgeschlagen, ${z.haengt} warten seit über einer Stunde (Administration › SharePoint)` : "Alle Dokumente abgelegt");
  });
  await sicher("Technik", "Microsoft-Zugang", async () => {
    if (!microsoftAktiv) return add("Technik", "Microsoft-Zugang", "warnung", "Microsoft ist nicht eingerichtet");
    const ab = (process.env.MS_CLIENT_SECRET_ABLAUF || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ab)) return add("Technik", "Microsoft-Zugang", "warnung", "Ablaufdatum des Geheimnisses unbekannt. Bitte MS_CLIENT_SECRET_ABLAUF in der .env eintragen.");
    const t = Math.floor((new Date(ab + "T00:00:00Z").getTime() - Date.now()) / 864e5);
    add("Technik", "Microsoft-Zugang", t < 7 ? "fehler" : t < 30 ? "warnung" : "ok", t < 0 ? "Geheimnis abgelaufen: Anmeldung, Mail und Ablage funktionieren nicht" : `Geheimnis gültig bis ${deDatum(ab)} (noch ${t} Tage)`);
  });

  // Sicherheit
  await sicher("Sicherheit", "Abgelehnte Anmeldungen", async () => {
    const z = await sql<{ wer: string; n: number }[]>`select wer, count(*)::int as n from protokoll where aktion = 'Anmeldung abgelehnt' and zeit > now() - interval '24 hours' group by wer order by n desc`;
    const n = z.reduce((s, x) => s + x.n, 0);
    add("Sicherheit", "Abgelehnte Anmeldungen", n > 10 ? "fehler" : n > 3 ? "warnung" : "ok", n ? `${n} in 24 Stunden: ${z.slice(0, 4).map((x) => `${x.wer} (${x.n})`).join(", ")}` : "keine");
  });
  await sicher("Sicherheit", "Änderungen an Zugängen und Rechten", async () => {
    const z = await sql<{ zeit: Date; wer: string; aktion: string; details: string }[]>`select zeit, wer, aktion, details from protokoll
      where aktion in ('Rechte geändert','Mitarbeiter angelegt','Mitarbeiter bearbeitet','Zugang gesperrt','Zugang entsperrt','Austritt','Anmeldungen beendet','Wiegesystem Kälte freigeschaltet')
        and zeit > now() - interval '24 hours' order by zeit`;
    add("Sicherheit", "Änderungen an Zugängen und Rechten", z.some((x) => x.aktion === "Rechte geändert") ? "warnung" : "ok",
      z.length ? z.slice(0, 6).map((x) => `${deZeit(x.zeit)} ${x.wer}: ${x.aktion} (${x.details.slice(0, 60)})`).join(" · ") : "keine");
  });
  await sicher("Sicherheit", "Servicekarte (PIN und Störmeldungen)", async () => {
    const { pin, pinFalsch, meldung } = sperren;
    sperren.pin = 0; sperren.pinFalsch = 0; sperren.meldung = 0;
    add("Sicherheit", "Servicekarte (PIN und Störmeldungen)", pin > 0 || pinFalsch > 30 ? "warnung" : "ok",
      `${pinFalsch} falsche PIN, ${pin} Sperren, ${meldung} gesperrte Störmeldungen seit dem letzten Bericht`);
  });
  return P;
}

/* ---------- 4. Berichte als PDF ---------- */
const FARBE: Record<Stufe, string> = { ok: "#2f7d4f", warnung: "#b26a00", fehler: "#b3261e" };
const HELL: Record<Stufe, string> = { ok: "#e7f3ec", warnung: "#fdf1dc", fehler: "#fbe9e8" };
const WORT: Record<Stufe, string> = { ok: "In Ordnung", warnung: "Hinweis", fehler: "Fehler" };

function rahmen(titel: string, unter: string, inhalt: string): string {
  const logo = logoPng();
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><link rel="stylesheet" href="/css/schriften.css"><style>
@page{size:A4;margin:16mm 15mm 18mm}*{box-sizing:border-box}body{margin:0;font:10pt/1.45 Figtree,sans-serif;color:#1d1b19}
.kopf{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #e9660f;padding-bottom:10px;margin-bottom:16px}
h1{font-size:19pt;margin:0;font-weight:800}.unter{color:#6b6560;font-size:9.5pt;margin-top:2px}.kopf img{height:34px;width:auto;flex-shrink:0;margin-left:16px}
.ampel{border-radius:10px;padding:12px 14px;margin:0 0 16px;display:flex;gap:12px;align-items:center}.ampel b{font-size:13pt}
h2{font-size:11pt;margin:16px 0 6px;font-weight:700}table{width:100%;border-collapse:collapse}
td,th{padding:6px 8px;border-bottom:1px solid #ebe8e4;vertical-align:top;text-align:left}th{font-size:8.5pt;color:#6b6560;font-weight:600}
.chip{display:inline-block;border-radius:20px;padding:1px 8px;font-size:8.5pt;font-weight:700;white-space:nowrap}
.dot{display:inline-block;width:9px;height:9px;border-radius:50%}.klein{font-size:8.5pt;color:#6b6560}.zahl{text-align:right;font-variant-numeric:tabular-nums}
.fuss{margin-top:22px;font-size:8pt;color:#6b6560;border-top:1px solid #ebe8e4;padding-top:6px}
</style></head><body><div class="kopf"><div><h1>${esc(titel)}</h1><div class="unter">${unter}</div></div>${logo ? `<img src="data:image/png;base64,${logo.toString("base64")}" alt="">` : "<b>NOVIS</b>"}</div>${inhalt}
<div class="fuss">N-Flow ${esc(config.version)} · Umgebung ${esc(config.instanz)} · erstellt ${esc(deZeit(new Date()))} Uhr · automatisch erzeugt, intern</div></body></html>`;
}
const chip = (s: Stufe) => `<span class="chip" style="background:${HELL[s]};color:${FARBE[s]}">${WORT[s]}</span>`;

function tagesHtml(datum: string, P: Pruefung[]): string {
  const g = gesamt(P), n = P.filter((x) => x.stufe !== "ok").length;
  const bereiche = [...new Set(P.map((x) => x.bereich))];
  return rahmen("Prüfbericht", `${esc(new Date(datum + "T12:00:00Z").toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }))}`, `
<div class="ampel" style="background:${HELL[g]};color:${FARBE[g]}"><span class="dot" style="background:${FARBE[g]};width:14px;height:14px"></span><div><b>${g === "ok" ? "Alles in Ordnung" : g === "warnung" ? `${n} ${n === 1 ? "Hinweis" : "Hinweise"}` : "Bitte sofort ansehen"}</b><br>${P.length} Prüfungen, ${P.length - n} bestanden</div></div>
${bereiche.map((b) => `<h2>${esc(b)}</h2><table><tr><th style="width:30%">Prüfung</th><th style="width:14%">Ergebnis</th><th>Details</th></tr>
${P.filter((x) => x.bereich === b).map((x) => `<tr><td><b>${esc(x.name)}</b></td><td>${chip(x.stufe)}</td><td>${esc(x.text)}</td></tr>`).join("")}</table>`).join("")}`);
}

function wiederherstellungHtml(w: { datum: string; stufe: Stufe; ergebnis: Daten } | null): string {
  if (!w) return `<p class="klein">Noch kein Wiederherstellungstest.</p>`;
  const z = (w.ergebnis.zaehlung as [string, number, number][] | undefined) ?? [];
  return `<p>${chip(w.stufe)} ${esc(deDatum(w.datum))} · ${esc(String(w.ergebnis.text ?? ""))}<br><span class="klein">Quelle: ${esc(String(w.ergebnis.quelle ?? ""))} · Prüfsumme: ${esc(String(w.ergebnis.pruefsumme ?? "–"))} · Dauer ${esc(String(w.ergebnis.dauer ?? "?"))} s</span></p>
${z.length ? `<table><tr><th>Datenbestand</th><th class="zahl">in der Sicherung</th><th class="zahl">heute live</th></tr>${z.map(([k, b, a]) => `<tr><td>${esc(k)}</td><td class="zahl">${b}</td><td class="zahl">${a}</td></tr>`).join("")}</table>` : ""}`;
}

async function wochenHtml(sonntag: string): Promise<string> {
  const montag = plusTage(sonntag, -6), tage = Array.from({ length: 7 }, (_, i) => plusTage(montag, i));
  const laeufe = await sql<{ art: Art; datum: string; stufe: Stufe; ergebnis: Daten }[]>`
    select art, datum::text, stufe, ergebnis from betrieb_laeufe where datum between ${montag} and ${sonntag}`;
  const pr = new Map(laeufe.filter((l) => l.art === "pruefung").map((l) => [l.datum, (l.ergebnis.pruefungen as Pruefung[]) ?? []]));
  const namen = [...new Map([...pr.values()].flat().map((p) => [p.bereich + "|" + p.name, p])).values()];
  const kurz = (t: string) => new Date(t + "T12:00:00Z").toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });
  const auff = [...pr.entries()].flatMap(([d, l]) => l.filter((p) => p.stufe !== "ok").map((p) => ({ d, ...p })));
  const kopien = laeufe.filter((l) => l.art === "kopie").sort((a, b) => a.datum.localeCompare(b.datum));
  const [w] = await sql<{ datum: string; stufe: Stufe; ergebnis: Daten }[]>`select datum::text, stufe, ergebnis from betrieb_laeufe where art = 'wiederherstellung' and datum <= ${sonntag} order by datum desc limit 1`;
  const alle = [...laeufe.filter((l) => l.art !== "woche")];
  const g = gesamt(alle.length ? alle : [{ stufe: "warnung" }]);
  return rahmen(`Wochenbericht KW ${kw(sonntag)}`, `${esc(deDatum(montag))} bis ${esc(deDatum(sonntag))}`, `
<div class="ampel" style="background:${HELL[g]};color:${FARBE[g]}"><span class="dot" style="background:${FARBE[g]};width:14px;height:14px"></span><div><b>${!alle.length ? "Für diese Woche liegen keine Läufe vor" : g === "ok" ? "Eine ruhige Woche: alles in Ordnung" : `${auff.length} ${auff.length === 1 ? "Auffälligkeit" : "Auffälligkeiten"} in dieser Woche`}</b><br>${pr.size} Prüfläufe, ${kopien.filter((k) => k.stufe === "ok").length} von ${kopien.length} Kopien außer Haus erfolgreich, Wiederherstellungstest: ${w ? WORT[w.stufe] : "keiner"}</div></div>
<h2>Prüfungen der Woche</h2><table><tr><th>Prüfung</th>${tage.map((t) => `<th style="text-align:center">${esc(kurz(t))}</th>`).join("")}</tr>
${namen.map((n) => `<tr><td>${esc(n.name)}<br><span class="klein">${esc(n.bereich)}</span></td>${tage.map((t) => { const p = (pr.get(t) ?? []).find((x) => x.bereich === n.bereich && x.name === n.name); return `<td style="text-align:center">${p ? `<span class="dot" style="background:${FARBE[p.stufe]}"></span>` : '<span class="klein">–</span>'}</td>`; }).join("")}</tr>`).join("")}</table>
<h2>Auffälligkeiten</h2>${auff.length ? `<table><tr><th style="width:16%">Tag</th><th style="width:28%">Prüfung</th><th>Details</th></tr>${auff.map((a) => `<tr><td>${esc(kurz(a.d))}</td><td>${chip(a.stufe)} ${esc(a.name)}</td><td>${esc(a.text)}</td></tr>`).join("")}</table>` : '<p class="klein">Keine.</p>'}
<h2>Kopien außer Haus</h2>${kopien.length ? `<table><tr><th>Tag</th><th>Ergebnis</th><th>Datei</th><th class="zahl">Größe</th></tr>${kopien.map((k) => `<tr><td>${esc(kurz(k.datum))}</td><td>${chip(k.stufe)}</td><td>${esc(String(k.ergebnis.datei ?? k.ergebnis.text ?? ""))}</td><td class="zahl">${k.ergebnis.groesse ? mb(Number(k.ergebnis.groesse)) : "–"}</td></tr>`).join("")}</table>` : '<p class="klein">Keine Kopien in dieser Woche.</p>'}
<h2>Wiederherstellungstest</h2>${wiederherstellungHtml(w ?? null)}`);
}

/* ---------- 5. Morgenbericht und Wochenbericht ---------- */
async function empfaenger(): Promise<string[]> {
  const e = (process.env.BETRIEB_MAIL || "").split(",").map((x) => x.trim()).filter((x) => /@/.test(x));
  if (e.length) return e;
  return (await sql<{ email: string }[]>`select email from mitarbeiter where rolle = 'Geschäftsführung' and aktiv and not gesperrt`).map((x) => x.email);
}

export async function pruefungMachen(datum = tag(), mitMail = true): Promise<Stufe> {
  const P = await pruefungen(datum);
  const g = gesamt(P), ziel = zielWaehlen();
  let url: string | null = null, pdf: Buffer | null = null, ablageFehler = "";
  try {
    pdf = await pdfAusHtml(tagesHtml(datum, P));
    if (ziel) url = await ziel.puffer(["Prüfberichte", datum.slice(0, 4), datum.slice(0, 7), `${datum} Prüfbericht.pdf`], pdf, "application/pdf");
  } catch (e) { ablageFehler = (e as Error).message; }
  await speichern("pruefung", datum, g, { pruefungen: P, ablageFehler }, url);
  let woche: { url: string | null; fehler: string } | null = null;
  if (wochentag(datum) === 0) woche = await wocheMachen(datum);
  if (mitMail) await morgenmail(datum, P, url, ablageFehler ? pdf : null, woche).catch((e) => console.error("Prüfbericht-Mail fehlgeschlagen:", (e as Error).message));
  return g;
}

export async function wocheMachen(sonntag: string): Promise<{ url: string | null; fehler: string }> {
  const ziel = zielWaehlen();
  try {
    const pdf = await pdfAusHtml(await wochenHtml(sonntag));
    const url = ziel ? await ziel.puffer(["Wochenberichte", sonntag.slice(0, 4), `${sonntag.slice(0, 4)} KW ${String(kw(sonntag)).padStart(2, "0")} Wochenbericht.pdf`], pdf, "application/pdf") : null;
    await speichern("woche", sonntag, "ok", { kw: kw(sonntag) }, url);
    return { url, fehler: "" };
  } catch (e) {
    await speichern("woche", sonntag, "fehler", { text: (e as Error).message });
    return { url: null, fehler: (e as Error).message };
  }
}

async function morgenmail(datum: string, P: Pruefung[], url: string | null, anhang: Buffer | null, woche: { url: string | null; fehler: string } | null) {
  if (!microsoftAktiv) return;
  const { betreff, html, g } = await morgenmailInhalt(datum, P, url, anhang, woche);
  for (const an of await empfaenger()) {
    await mailSenden({ von: VON_INFO(), an, betreff, html, wichtig: g === "fehler", anhaenge: anhang ? [{ name: `${datum} Prüfbericht.pdf`, typ: "application/pdf", inhalt: anhang }] : [] });
  }
}

export async function morgenmailInhalt(datum: string, P: Pruefung[], url: string | null, anhang: Buffer | null, woche: { url: string | null; fehler: string } | null) {
  const g = gesamt(P), probleme = P.filter((x) => x.stufe !== "ok"), firma = await firmaLaden();
  const test = config.instanz === "live" ? "" : `[${config.instanz}] `;
  const betreff = `${test}N-Flow Prüfbericht ${deDatum(datum)} · ${g === "ok" ? "Alles in Ordnung" : g === "warnung" ? `${probleme.length} ${probleme.length === 1 ? "Hinweis" : "Hinweise"}` : "FEHLER, bitte ansehen"}`;
  const fakt = (name: string) => { const p = P.find((x) => x.name === name); return p ? `${p.stufe === "ok" ? "✓" : p.stufe === "warnung" ? "!" : "✗"} ${esc(p.text)}` : "–"; };
  const html = mailHtml({
    titel: g === "ok" ? "Alles in Ordnung" : g === "warnung" ? "Kurz ansehen" : "Bitte sofort ansehen",
    anrede: "Guten Morgen,",
    absaetze: [g === "ok" ? `der nächtliche Prüflauf hat ${P.length} Prüfungen gemacht. Alle bestanden.` : `der nächtliche Prüflauf hat ${P.length} Prüfungen gemacht, ${probleme.length} davon ${probleme.length === 1 ? "ist" : "sind"} auffällig.`],
    fakten: [["Sicherung", fakt("Nächtliche Sicherung")], ["Kopie außer Haus", fakt("Kopie außer Haus")], ["Wiederherstellung", fakt("Wiederherstellungstest")]],
    tabelle: probleme.length ? { kopf: ["", "Prüfung", "Details"], zeilen: probleme.map((p) => [p.stufe === "fehler" ? "✗" : "!", esc(p.name), esc(p.text)]) } : undefined,
    nachher: [
      url ? `<a href="${esc(url)}">Prüfbericht als PDF öffnen</a>` : anhang ? "Das PDF liegt bei, weil die Ablage nicht geklappt hat." : "",
      woche ? (woche.url ? `Heute ist Sonntag: <a href="${esc(woche.url)}">Wochenbericht öffnen</a>` : `Wochenbericht konnte nicht abgelegt werden: ${esc(woche.fehler)}`) : "",
    ].filter(Boolean),
    gruss: "N-Flow", absender: VON_INFO(), firma, intern: true,
  });
  return { betreff, html, g };
}

/* ---------- Zeitplan ---------- */
let laeuft = false;
async function faellig(art: Art, datum: string) {
  const [z] = await sql`select 1 from betrieb_laeufe where art = ${art} and datum = ${datum}`;
  return !z;
}
export function betriebPlanen(): void {
  setInterval(async () => {
    if (laeuft || process.env.BETRIEB_AUS === "1") return;
    laeuft = true;
    try {
      const heute = tag(), jetzt = uhr();
      if (jetzt >= UHR_KOPIE() && (await faellig("kopie", heute))) await kopieMachen(heute);
      if (wochentag(heute) === 0 && jetzt >= UHR_TEST() && (await faellig("wiederherstellung", heute))) await wiederherstellungTesten(heute);
      if (jetzt >= UHR_BERICHT() && (await faellig("pruefung", heute))) await pruefungMachen(heute);
    } catch (e) {
      console.error("Betrieb:", (e as Error).message);
    } finally {
      laeuft = false;
    }
  }, 60_000);
}

/* ---------- Administration ---------- */
export async function betriebRouten(app: FastifyInstance): Promise<void> {
  app.get("/api/rechnungen/luecken", { preHandler: brauche("rechnungen") }, async () => rechnungsLuecken());

  /** Vermerk zu einer Lücke: nur Administration, nur für echte Lücken, nur einmal, danach unveränderbar */
  app.post<{ Body: { nr?: string; grund?: string } }>("/api/rechnungen/luecken", { preHandler: brauche("admin") }, async (anfrage, antwort) => {
    const nr = String(anfrage.body?.nr ?? "").trim(), grund = String(anfrage.body?.grund ?? "").trim().slice(0, 1000);
    if (grund.length < 10) return antwort.code(400).send({ fehler: "Bitte den Grund in einem Satz beschreiben." });
    const { luecken } = await rechnungsLuecken();
    const l = luecken.find((x) => x.nr === nr);
    if (!l) return antwort.code(400).send({ fehler: "Diese Nummer ist keine Lücke." });
    if (l.vermerk) return antwort.code(409).send({ fehler: "Zu dieser Lücke gibt es schon einen Vermerk. Er lässt sich nicht ändern." });
    await sql`insert into nummern_vermerke (nr, grund, von) values (${nr}, ${grund}, ${anfrage.benutzer!.name})`;
    await protokolliere(anfrage.benutzer!.name, "Lücke im Rechnungskreis erklärt", `${nr}: ${grund}`);
    return { ok: true };
  });

  app.get("/api/betrieb", { preHandler: brauche("admin") }, async () => {
    const laeufe = await sql`select art, datum::text, stufe, ergebnis, url, erstellt from betrieb_laeufe order by datum desc, art limit 80`;
    const k = schluessel(), ziel = zielWaehlen();
    return {
      einstellungen: {
        schluessel: k ? schluesselKennung(k) : null, ziel: ziel?.name ?? null, empfaenger: await empfaenger(),
        uhrzeiten: { kopie: UHR_KOPIE(), test: UHR_TEST() + " (sonntags)", bericht: UHR_BERICHT() }, aus: process.env.BETRIEB_AUS === "1",
      },
      laeufe,
    };
  });

  app.post<{ Body: { art?: Art; mail?: boolean } }>("/api/betrieb/lauf", { preHandler: brauche("admin") }, async (anfrage, antwort) => {
    const art = anfrage.body?.art;
    if (laeuft) return antwort.code(409).send({ fehler: "Es läuft gerade schon ein Prüflauf. Bitte gleich noch einmal." });
    laeuft = true;
    try {
      const heute = tag();
      const stufe = art === "kopie" ? await kopieMachen(heute)
        : art === "wiederherstellung" ? await wiederherstellungTesten(heute)
        : art === "woche" ? (await wocheMachen(wochentag(heute) === 0 ? heute : plusTage(heute, -wochentag(heute))), "ok")
        : art === "pruefung" ? await pruefungMachen(heute, anfrage.body?.mail !== false)
        : null;
      if (!stufe) return antwort.code(400).send({ fehler: "Unbekannter Lauf." });
      await protokolliere(anfrage.benutzer!.name, "Betrieb", `${art} von Hand gestartet: ${WORT[stufe as Stufe]}`);
      return { ok: true, stufe };
    } finally {
      laeuft = false;
    }
  });
}
