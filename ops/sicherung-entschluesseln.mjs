#!/usr/bin/env node
// N-Flow · Notfall: verschlüsselte Sicherung aus SharePoint wieder lesbar machen
//
// Braucht nur Node.js (ab Version 18), kein N-Flow, keinen Server. Läuft auf Mac, Windows und Linux.
//
//   node sicherung-entschluesseln.mjs  <datei.nflow-sicherung>  <ziel.dump>
//
// Den Schlüssel fragt das Programm ab (oder Umgebungsvariable SICHERUNG_SCHLUESSEL).
// Die entstandene .dump-Datei spielt man mit pg_restore in eine leere Datenbank ein, siehe docs/betrieb.md.

import { createDecipheriv, createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import readline from "node:readline/promises";

const MAGIE = Buffer.from("NFLOWSIC1");
const [quelle, ziel] = process.argv.slice(2);
if (!quelle || !ziel) {
  console.log("Aufruf: node sicherung-entschluesseln.mjs <datei.nflow-sicherung> <ziel.dump>");
  process.exit(1);
}

let s = (process.env.SICHERUNG_SCHLUESSEL || "").trim();
if (!s) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  s = (await rl.question("Schlüssel (SICHERUNG_SCHLUESSEL): ")).trim();
  rl.close();
}
const k = /^[0-9a-f]{64}$/i.test(s) ? Buffer.from(s, "hex") : Buffer.from(s, "base64");
if (k.length !== 32) { console.error("Der Schlüssel hat nicht die richtige Länge (32 Byte)."); process.exit(1); }
console.log("Schlüssel-Kennung:", createHash("sha256").update(k).digest("hex").slice(0, 8));

const f = await open(quelle, "r");
const groesse = (await f.stat()).size;
const kopf = Buffer.alloc(MAGIE.length + 12), tag = Buffer.alloc(16);
await f.read(kopf, 0, kopf.length, 0);
await f.read(tag, 0, 16, groesse - 16);
await f.close();
if (!kopf.subarray(0, MAGIE.length).equals(MAGIE)) { console.error("Das ist keine N-Flow-Sicherung."); process.exit(1); }

const d = createDecipheriv("aes-256-gcm", k, kopf.subarray(MAGIE.length));
d.setAuthTag(tag);
const h = createHash("sha256");
try {
  await pipeline(
    createReadStream(quelle, { start: kopf.length, end: groesse - 17 }),
    d,
    new Transform({ transform(c, _e, w) { h.update(c); w(null, c); } }),
    createWriteStream(ziel),
  );
} catch (e) {
  console.error("Entschlüsseln fehlgeschlagen: falscher Schlüssel oder Datei beschädigt.", e.message);
  process.exit(1);
}
console.log("Fertig:", ziel);
console.log("Prüfsumme (SHA-256):", h.digest("hex"));
