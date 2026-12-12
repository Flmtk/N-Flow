/*
 * Leihgeräte (Notbrenner) im Büro und in der App: Standort, Einsätze beim Kunden, Rechnungspositionen.
 * Dieselbe Rechnung wie server/src/leihgeraete.ts: der Standort ergibt sich aus der letzten Bewegung,
 * ein Einsatz läuft vom Einbau bis zur nächsten Bewegung, gezählt wird jeder angefangene Kalendertag.
 */
(function () {
  const ORTE = { lager: "Im Lager", fahrzeug: "Im Fahrzeug", kunde: "Beim Kunden", wartung: "In Wartung" };
  const FARBE = { lager: "ok", fahrzeug: "bl", kunde: "or", wartung: "" };
  const tag = (d) => Math.round(Date.parse(d + "T12:00:00Z") / 864e5);
  const datumVon = (x) => String(x.datum || String(x.zeit || "").slice(0, 10));
  const bewegungen = (d) => ((d && d.bewegungen) || []).filter((x) => x && x.id && ORTE[x.aktion])
    .slice().sort((a, b) => String(a.zeit || "").localeCompare(String(b.zeit || "")));

  function einsaetze(d) {
    const B = bewegungen(d), ab = (d && d.abgerechnet) || {}, out = [];
    B.forEach((x, i) => {
      if (x.aktion !== "kunde") return;
      const von = datumVon(x), n = B[i + 1], bis = n ? datumVon(n) : null;
      out.push({ id: x.id, nv: String(x.nv || ""), von, bis, tage: bis ? Math.max(1, tag(bis) - tag(von) + 1) : null, re: ab[x.id] || null, name: x.name || "" });
    });
    return out;
  }

  /** Standort aus den Bewegungen, genau wie der Server ihn setzt. */
  function stand(B) {
    const l = B.slice().sort((a, b) => String(a.zeit || "").localeCompare(String(b.zeit || ""))).at(-1);
    return { status: l ? l.aktion : "lager", bei: l && l.aktion === "fahrzeug" ? String(l.bei || l.von || "") : null,
      nv: l && l.aktion === "kunde" ? String(l.nv || "") : null, seit: l ? datumVon(l) : null };
  }

  /** Tage seit dem Einbau bis heute (für ein laufendes Gerät). */
  const laufendTage = (von, heute) => Math.max(1, tag(heute) - tag(von) + 1);

  /** Eine neue Bewegung. `wer` = {id, name}. */
  function bewegung(aktion, wer, extra, datum, heute) {
    const id = "BW-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
    // nachgetragene Bewegungen (anderes Datum als heute) ordnen sich über die Zeit an ihrem Tag ein
    const zeit = !heute || datum === heute ? new Date().toISOString() : datum + "T12:00:00.000Z";
    return Object.assign({ id, aktion, zeit, datum, von: wer.id, name: wer.name }, extra || {});
  }

  /** Teil zum Speichern: neue Bewegung anhängen und Standort gleich mitsetzen (der Server rechnet nach). */
  function buchen(g, bw) {
    const B = ((g && g.bewegungen) || []).concat([bw]);
    return Object.assign({ bewegungen: B }, stand(B));
  }

  /**
   * Rechnungspositionen für einen abgeschlossenen Einsatz.
   * preise: {leihBereit, leihTag, leihTag2, leihRabatt}; leihTag2 gilt ab dem 8. Tag (0 = wie leihTag).
   * vertrag: true, wenn die Anlage einen Wartungsvertrag hat (Tagesmiete mit Nachlass).
   */
  function positionen(g, e, preise, vertrag) {
    const P = preise || {}, name = [g.hersteller, g.typ].filter(Boolean).join(" ") || g.bez || g.id;
    const rab = vertrag ? Math.min(100, Math.max(0, Number(P.leihRabatt == null ? 50 : P.leihRabatt) || 0)) : 0;
    const f = (x) => Math.round((Number(x) || 0) * (1 - rab / 100) * 100) / 100;
    const zeit = `${fmtD(e.von)}–${fmtD(e.bis)}`, leih = { g: g.id, e: e.id };
    const L = [{ nr: "L-LEIH-B", bez: `Bereitstellung Notbrenner ${name}`, menge: 1, einh: "Pausch.", ep: Number(P.leihBereit) || 0, ohnePreis: !(Number(P.leihBereit) > 0), leih }];
    const t1 = Number(P.leihTag) || 0, t2 = Number(P.leihTag2) || 0, zusatz = rab ? `, ${rab} % Nachlass Wartungsvertrag` : "";
    if (t2 > 0 && e.tage > 7) {
      L.push({ nr: "L-LEIH-T", bez: `Miete Notbrenner ${name}, Tag 1–7 (${zeit})${zusatz}`, menge: 7, einh: "Tag", ep: f(t1), ohnePreis: !(t1 > 0), leih });
      L.push({ nr: "L-LEIH-T2", bez: `Miete Notbrenner ${name}, ab Tag 8${zusatz}`, menge: e.tage - 7, einh: "Tag", ep: f(t2), ohnePreis: false, leih });
    } else {
      L.push({ nr: "L-LEIH-T", bez: `Miete Notbrenner ${name}, ${e.tage} ${e.tage === 1 ? "Tag" : "Tage"} (${zeit})${zusatz}`, menge: e.tage, einh: "Tag", ep: f(t1), ohnePreis: !(t1 > 0), leih });
    }
    return L;
  }
  const fmtD = (d) => (d ? d.slice(8, 10) + "." + d.slice(5, 7) + "." + d.slice(0, 4) : "");

  window.NFLEIH = { ORTE, FARBE, bewegungen, einsaetze, laufendTage, bewegung, buchen, stand, positionen, fmtD };
})();
