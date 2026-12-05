/* Erzeugt web/js/plz.js: Postleitzahl → Mittelpunkt und Ort, für die Anreisezonen.
 *
 * Warum überhaupt: die Anreisezone hing am Ortsnamen. Tippfehler, Stadtteile und Namen,
 * die mit demselben Wort anfangen, haben zu falschen Entfernungen geführt — "Bad Nauheim"
 * landete auf Bad Orb, 7 statt 58 km, also Zone 1 statt Zone 3. Das lief bis in die
 * Anfahrtspauschale auf Rechnungen. Die Postleitzahl steht an jeder Anlage und an jedem
 * Kunden und ist eindeutig.
 *
 * Quellen:
 *   zipcode-coordinates (PyPI)  Mittelpunkt je Postleitzahl, aus OpenStreetMap über
 *                               suche-postleitzahl.org. Das ist der Schwerpunkt des
 *                               Postleitzahlgebiets, nicht der Kirchturm — für Zonen von
 *                               25 und 50 km genau genug.
 *   german-zip-codes (npm)      Ortsname je Postleitzahl, nur zur Anzeige.
 *
 * Aufruf:
 *   cd ops
 *   pip download --no-deps zipcode-coordinates -d /tmp/plz && unzip -o /tmp/plz/*.whl -d /tmp/plz
 *   npm i --no-save german-zip-codes
 *   node plz-tabelle.js /tmp/plz/zipcode_coordinates/data/de.py
 *
 * Aufgenommen wird nur, was im Umkreis von RADIUS um den Betriebssitz liegt. Alles darüber
 * ist nach der Zonentabelle ohnehin Zone 3 und braucht keinen Eintrag.
 */
const fs = require("fs");
const path = require("path");

const SITZ = [50.1749, 9.3142]; // 63599 Biebergemünd, Bornweg 34a
const RADIUS = 150;             // km, Luftlinie × 1,3 wie in N-Flow
const ZIEL = path.join(__dirname, "..", "web", "js", "plz.js");
const QUELLE = process.argv[2];

if (!QUELLE || !fs.existsSync(QUELLE)) {
  console.error("Aufruf: node plz-tabelle.js <pfad zu zipcode_coordinates/data/de.py>");
  process.exit(1);
}

const strecke = (a, b) => {
  const r = Math.PI / 180, dl = (b[0] - a[0]) * r, dg = (b[1] - a[1]) * r;
  const x = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dg / 2) ** 2;
  return Math.round(6371 * 2 * Math.asin(Math.sqrt(x)) * 1.3);
};

// 1. Mittelpunkte lesen. Die Quelle ist ein flaches Python-Wörterbuch: '12345': (lat, lon)
const roh = fs.readFileSync(QUELLE, "utf8");
const pos = new Map();
for (const m of roh.matchAll(/'(\d{5})':\s*\(([-\d.]+),\s*([-\d.]+)\)/g)) pos.set(m[1], [+m[2], +m[3]]);
if (pos.size < 7000) throw new Error(`Nur ${pos.size} Postleitzahlen gelesen — Quelle oder Format geprüft?`);

// 2. Ortsnamen dazu, nur zur Anzeige
const namen = new Map();
const nmod = path.join(__dirname, "node_modules", "german-zip-codes", "data", "data.js");
if (fs.existsSync(nmod)) {
  const liste = eval(fs.readFileSync(nmod, "utf8").replace(/^const data =/, "(").replace(/;?\s*(module\.exports.*)?$/s, ")"));
  for (const z of liste) {
    const plz = String(z.plz).padStart(5, "0");
    if (!namen.has(plz) && z.ort) namen.set(plz, String(z.ort));
  }
} else {
  console.warn("Hinweis: german-zip-codes fehlt, die Tabelle entsteht ohne Ortsnamen.");
}

// 3. Auf den Umkreis begrenzen und schreiben
const nah = [...pos].filter(([, p]) => strecke(SITZ, p) <= RADIUS).sort(([a], [b]) => a.localeCompare(b));
const zeilen = [];
for (let i = 0; i < nah.length; i += 4) {
  zeilen.push(" " + nah.slice(i, i + 4)
    .map(([plz, p]) => `"${plz}":[${p[0].toFixed(3)},${p[1].toFixed(3)},"${(namen.get(plz) || "").replace(/"/g, "")}"]`)
    .join(","));
}
fs.writeFileSync(ZIEL, `/* Postleitzahl → Mittelpunkt und Ort für die Anreisezonen. ERZEUGT, nicht von Hand ändern.
 * Neu erzeugen mit ops/plz-tabelle.js (Quellen und Aufruf stehen dort im Kopf).
 * Stand ${new Date().toISOString().slice(0, 10)} · ${nah.length} Postleitzahlen im Umkreis von ${RADIUS} km um
 * ${SITZ[0]}, ${SITZ[1]} (63599 Biebergemünd). Alles darüber ist nach der Zonentabelle Zone 3.
 * Die Werte sind Mittelpunkte der Postleitzahlgebiete, für Zonen von 25 und 50 km genau genug.
 * Daten: © OpenStreetMap-Mitwirkende (ODbL), aufbereitet von suche-postleitzahl.org;
 * Ortsnamen aus dem Paket german-zip-codes (MIT). */
const PLZ_POS={
${zeilen.join(",\n")}};
/* Mittelpunkt zu einer Postleitzahl als [Breite, Länge], oder null. */
function plzPos(plz){const e=PLZ_POS[String(plz||"").trim().replace(/\\D/g,"")];return e?[e[0],e[1]]:null}
/* Ort zu einer Postleitzahl, oder "" — nur zur Bestätigung der Eingabe. */
function plzOrt(plz){const e=PLZ_POS[String(plz||"").trim().replace(/\\D/g,"")];return e?e[2]:""}
`, "utf8");

console.log(`Postleitzahlen in der Quelle : ${pos.size}`);
console.log(`davon mit Ortsnamen          : ${nah.filter(([plz]) => namen.get(plz)).length} von ${nah.length} im Umkreis`);
console.log(`geschrieben (≤ ${RADIUS} km)       : ${nah.length}  →  web/js/plz.js (${(fs.statSync(ZIEL).size / 1024).toFixed(0)} KB)`);
