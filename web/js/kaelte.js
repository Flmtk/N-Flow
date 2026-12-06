/* N-Flow · Kälte und Wärmepumpe: Sättigungstemperaturen, Kennwerte, Flaschen (für Büro und App)
 *
 * Sättigungsdrücke erzeugt mit CoolProp 8.1 (absolut, bar) in 5-K-Schritten. Gemische mit Temperaturgleit
 * haben zwei Reihen: „tau“ (Taupunkt, für die Überhitzung am Niederdruck) und „siede“ (Siedepunkt, für die
 * Unterkühlung am Hochdruck). Zwischen den Stützstellen wird über ln(p) interpoliert, das ist auf
 * wenige Hundertstel Kelvin genau. Kältemittel ohne Tabelle (z. B. R454B, R454C): der Monteur trägt
 * t₀ und t_c vom Manometer ein.
 */
(function () {
  "use strict";
  const zahl = (x) => { if (x == null || x === "") return null; const n = Number(String(x).replace(/\s/g, "").replace(",", ".")); return isFinite(n) ? n : null; };
  const P_ATM = 1.013;

  const TAB = {"R290":{"von":-40,"schritt":5,"tau":[1.111,1.372,1.678,2.034,2.445,2.916,3.453,4.06,4.745,5.511,6.366,7.315,8.365,9.521,10.79,12.179,13.694,15.343,17.133,19.072,21.168,23.43]},"R32":{"von":-40,"schritt":5,"tau":[1.774,2.214,2.734,3.346,4.058,4.881,5.826,6.906,8.131,9.514,11.069,12.808,14.746,16.896,19.275,21.898,24.783,27.948,31.412,35.199,39.332,43.843]},"R410A":{"von":-40,"schritt":5,"tau":[1.748,2.181,2.693,3.294,3.993,4.8,5.727,6.783,7.981,9.332,10.848,12.543,14.429,16.521,18.834,21.383,24.186,27.261,30.63,34.316,38.348,42.763],"siede":[1.755,2.189,2.703,3.306,4.007,4.817,5.746,6.806,8.007,9.362,10.883,12.583,14.475,16.572,18.891,21.447,24.256,27.338,30.711,34.398,38.426,42.826]},"R134a":{"von":-40,"schritt":5,"tau":[0.512,0.661,0.844,1.064,1.327,1.639,2.006,2.433,2.928,3.497,4.146,4.884,5.717,6.654,7.702,8.87,10.166,11.599,13.179,14.915,16.818,18.898]},"R407C":{"von":-40,"schritt":5,"tau":[0.857,1.097,1.387,1.735,2.147,2.632,3.198,3.853,4.607,5.469,6.449,7.556,8.803,10.199,11.758,13.491,15.412,17.535,19.876,22.453,25.286],"siede":[1.203,1.508,1.871,2.299,2.799,3.379,4.047,4.811,5.679,6.66,7.764,8.999,10.376,11.902,13.59,15.448,17.489,19.722,22.159,24.812,27.694]},"R1234ze(E)":{"von":-40,"schritt":5,"tau":[0.367,0.477,0.611,0.774,0.969,1.201,1.474,1.794,2.166,2.593,3.084,3.642,4.273,4.985,5.783,6.674,7.665,8.761,9.972,11.304,12.766,14.365]},"R744":{"von":-40,"schritt":5,"tau":[10.045,12.024,14.278,16.827,19.696,22.908,26.487,30.459,34.851,39.695,45.022,50.871,57.291,64.342,72.137]},"R404A":{"von":-40,"schritt":5,"tau":[1.31,1.636,2.022,2.475,3.002,3.61,4.307,5.102,6.003,7.018,8.157,9.429,10.844,12.412,14.145,16.053,18.149,20.447,22.961,25.709,28.712],"siede":[1.353,1.685,2.078,2.537,3.071,3.686,4.391,5.194,6.102,7.125,8.271,9.55,10.971,12.546,14.284,16.196,18.295,20.595,23.109,25.854,28.85]},"R507A":{"von":-40,"schritt":5,"tau":[1.387,1.727,2.128,2.598,3.144,3.773,4.493,5.312,6.24,7.284,8.454,9.759,11.209,12.815,14.587,16.537,18.679,21.025,23.592,26.399,29.469]}};

  /* GWP nach Anhang I der F-Gase-Verordnung (EU) 2024/573, gerundet. R290 und R744 sind natürliche Kältemittel. */
  const GWP = { R290: 3, R744: 1, R32: 675, R410A: 2088, R454B: 466, R454C: 148, R407C: 1774, R134a: 1430, "R1234ze(E)": 7, R513A: 631, R404A: 3922, R507A: 3985 };
  const KAELTEMITTEL = Object.keys(GWP);

  /** Sättigungstemperatur in °C aus Überdruck (bar Ü). art: "tau" (Niederdruck) oder "siede" (Hochdruck). */
  function tSat(km, pUe, art) {
    const t = TAB[km], p = zahl(pUe);
    if (!t || p == null) return null;
    const reihe = (art === "siede" && t.siede) || t.tau, pa = p + P_ATM;
    if (pa < reihe[0] * 0.8 || pa > reihe[reihe.length - 1] * 1.05) return null;
    let i = 0;
    while (i < reihe.length - 2 && pa > reihe[i + 1]) i++;
    const l = Math.log(pa), a = Math.log(reihe[i]), b = Math.log(reihe[i + 1]);
    return t.von + t.schritt * (i + (l - a) / (b - a));
  }

  /* Wärmekapazität je Liter und Kelvin: Wasser 1,163 Wh, Sole mit rund 30 % Glykol etwa 1,10 Wh */
  const CP_L = { wasser: 1.163, sole: 1.10 };

  /** Richtwerte allgemein. Herstellerangaben gehen vor. [rot unten, gelb unten, gelb oben, rot oben] */
  const RICHT = {
    uh: [2, 4, 8, 12], uk: [1, 2, 8, 12], hgu: [10, 15, 40, 50], dth: [3, 4, 8, 10], pv: [0, 0, 6, 8],
    dtq_luft: [2, 3, 7, 9], dtq_sole: [2, 2.5, 5, 6], dtq_wasser: [2, 2.5, 5, 6], bil: [0, 0, 10, 20],
  };
  function ampel(x, r) {
    if (x == null || !isFinite(x)) return "";
    if (x >= r[1] && x <= r[2]) return "ok";
    if (x >= r[0] && x <= r[3]) return "wa";
    return "cr";
  }

  /**
   * Kennwerte einer Messung. w: { quelle, km, nd, sg, hd, hg, fl, pel, rl, vl, hv, qe, qa, qv, t0m, tcm }
   * Drücke in bar Überdruck, Temperaturen in °C, Volumenströme in l/h, Leistung in kW.
   */
  function kennwerte(w) {
    const z = (k) => zahl(w[k]);
    const t0 = z("t0m") ?? tSat(w.km, w.nd, "tau"), tc = z("tcm") ?? tSat(w.km, w.hd, "siede");
    const d = (a, b) => (a == null || b == null ? null : a - b);
    const uh = d(z("sg"), t0), uk = d(tc, z("fl")), hgu = d(z("hg"), tc);
    const pv = z("nd") != null && z("hd") != null ? (z("hd") + P_ATM) / (z("nd") + P_ATM) : null;
    const dth = d(z("vl"), z("rl")), dtq = d(z("qe"), z("qa"));
    const qh = z("hv") != null && dth != null ? (z("hv") * CP_L.wasser * dth) / 1000 : null;
    const cop = qh != null && z("pel") ? qh / z("pel") : null;
    const quelle = w.quelle || "luft";
    const qq = quelle !== "luft" && z("qv") != null && dtq != null ? (z("qv") * (quelle === "sole" ? CP_L.sole : CP_L.wasser) * dtq) / 1000 : null;
    const bil = qq != null && qh && z("pel") != null ? ((qq + z("pel") - qh) / qh) * 100 : null;
    const grad = d(tc, z("vl"));
    const L = [
      { k: "t0", l: "Verdampfung t₀", v: t0, e: "°C", d: 1, n: z("t0m") != null ? "vom Manometer" : "aus ND" },
      { k: "tc", l: "Kondensation t_c", v: tc, e: "°C", d: 1, n: z("tcm") != null ? "vom Manometer" : "aus HD" },
      { k: "uh", l: "Überhitzung", v: uh, e: "K", d: 1, n: "Richtwert 4–8 K", a: ampel(uh, RICHT.uh) },
      { k: "uk", l: "Unterkühlung", v: uk, e: "K", d: 1, n: "Richtwert 2–8 K", a: ampel(uk, RICHT.uk) },
      { k: "hgu", l: "Heißgasüberhitzung", v: hgu, e: "K", d: 1, n: "Richtwert 15–40 K", a: ampel(hgu, RICHT.hgu) },
      { k: "pv", l: "Druckverhältnis", v: pv, e: "", d: 2, n: "HD : ND absolut", a: ampel(pv, RICHT.pv) },
      { k: "dth", l: "Spreizung Heizung", v: dth, e: "K", d: 1, n: "Richtwert 4–8 K", a: ampel(dth, RICHT.dth) },
      { k: "dtq", l: "Spreizung Quelle", v: dtq, e: "K", d: 1, n: quelle === "luft" ? "Richtwert 3–7 K" : "Richtwert 2,5–5 K", a: ampel(dtq, RICHT["dtq_" + quelle] || RICHT.dtq_luft) },
      { k: "qh", l: "Heizleistung", v: qh, e: "kW", d: 2, n: "l/h × 1,163 × ΔT" },
      { k: "cop", l: "Leistungszahl", v: cop, e: "", d: 2, n: "momentan" },
      { k: "bil", l: "Energiebilanz", v: bil, e: "%", d: 1, n: quelle === "luft" ? "Luftmenge nicht gemessen" : "Quelle + el. gegen Heizung", a: bil == null ? "" : ampel(Math.abs(bil), RICHT.bil) },
      { k: "grad", l: "Grädigkeit Verflüssiger", v: grad, e: "K", d: 1, n: "t_c minus Vorlauf" },
    ];
    const ohneTabelle = !TAB[w.km] && (z("t0m") == null || z("tcm") == null);
    return { liste: L, t0, tc, ohneTabelle };
  }

  /** Scheinleistung in kVA aus dem Elektrik-Teil { netz:"1"|"3", u12,u23,u31,i1,i2,i3, un, i1p } */
  function scheinleistung(e) {
    if (!e) return null;
    if (e.netz === "1") { const u = zahl(e.un), i = zahl(e.i1p); return u != null && i != null ? (u * i) / 1000 : null; }
    const U = [e.u12, e.u23, e.u31].map(zahl).filter((x) => x != null), I = [e.i1, e.i2, e.i3].map(zahl).filter((x) => x != null);
    if (!U.length || !I.length) return null;
    const m = (a) => a.reduce((s, x) => s + x, 0) / a.length;
    return (Math.sqrt(3) * m(U) * m(I)) / 1000;
  }

  /* ---------- Flaschen ---------- */
  /* Stickstoff wird gewogen. Bezug 15 °C und 1,013 bar: Dichte 1,185 kg/m³, also 1 kg ≈ 844 l.
     Gaslieferanten rechnen teils mit 0 °C (1,25 kg/m³, 1 kg ≈ 800 l); der Wert steht deshalb hier an einer Stelle. */
  const N2_DICHTE = 1.185;
  const n2Liter = (kg) => (kg == null ? null : (kg / N2_DICHTE) * 1000);
  const ARTEN = { neu: "Neuware", rec: "Recycling", anl: "Anlagenflasche", n2: "Stickstoff" };
  const BUCHUNG = {
    eingang: "Eingang vom Lieferanten", befuellung: "Befüllung Anlage", absaugung: "Absaugung aus Anlage",
    umpumpen_ab: "Umgepumpt in andere Flasche", umpumpen_zu: "Umgepumpt aus anderer Flasche",
    kontrolle: "Kontrollwägung", rueckgabe: "Rückgabe an Lieferanten", n2: "Stickstoff verbraucht",
  };
  const co2e = (km, kg) => (GWP[km] != null && kg != null ? (kg * GWP[km]) / 1000 : null);

  /** Bilanz einer Flasche aus den Buchungen (Mengen mit Vorzeichen, kg) */
  function bilanz(f) {
    const B = Array.isArray(f && f.buchungen) ? f.buchungen : [];
    const s = (art) => B.filter((b) => b.art === art).reduce((x, b) => x + (Number(b.menge) || 0), 0);
    return {
      eingang: s("eingang") + s("absaugung") + s("umpumpen_zu"),
      anlagen: 0 - s("befuellung"), umgepumpt: 0 - s("umpumpen_ab"), rueckgabe: 0 - s("rueckgabe"),
      differenz: s("kontrolle"), n2: 0 - s("n2"),
      inhalt: B.reduce((x, b) => x + (Number(b.menge) || 0), 0),
    };
  }
  const neueKennung = () => { const c = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let x = "FL"; for (let i = 0; i < 8; i++) x += c[Math.floor(Math.random() * c.length)]; return x; };

  window.NFKAELTE = { zahl, tSat, kennwerte, scheinleistung, ampel, GWP, KAELTEMITTEL, TAB, RICHT, N2_DICHTE, n2Liter, ARTEN, BUCHUNG, co2e, bilanz, neueKennung };
})();
