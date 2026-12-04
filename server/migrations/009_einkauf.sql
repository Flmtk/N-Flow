-- N-Flow · Einkauf: Kostenobergrenzen je Mitarbeiter und Kostenstellen ab 2027

-- Obergrenzen je Person: { "bedarf": 150, "bestellung": 2000, "freigabe": 1000 }
-- Fehlt ein Wert, gilt die Vorgabe aus Einkauf > Einstellungen.
alter table mitarbeiter add column grenzen jsonb not null default '{}';

-- Kostenstellen für Kosten, die zu keinem Auftrag, keiner Anlage und keinem Fahrzeug gehören.
-- Nummern bewusst in Zehnerschritten, damit später etwas dazwischen passt.
-- Das Sachkonto bleibt leer, bis der Steuerberater den Kontenrahmen vorgegeben hat.
insert into daten (sammlung, id, daten, geaendert_von) values
  ('kostenstellen', '1000', '{"nr":"1000","bez":"Verwaltung und Büro","art":"Verwaltung","konto":"","ab":"2027-01-01","aktiv":true}', 'N-Flow'),
  ('kostenstellen', '1010', '{"nr":"1010","bez":"Software und IT","art":"Verwaltung","konto":"","ab":"2027-01-01","aktiv":true}', 'N-Flow'),
  ('kostenstellen', '1020', '{"nr":"1020","bez":"Versicherungen, Kammer und Berufsgenossenschaft","art":"Verwaltung","konto":"","ab":"2027-01-01","aktiv":true}', 'N-Flow'),
  ('kostenstellen', '1030', '{"nr":"1030","bez":"Rechts- und Beratungskosten","art":"Verwaltung","konto":"","ab":"2027-01-01","aktiv":true}', 'N-Flow'),
  ('kostenstellen', '1100', '{"nr":"1100","bez":"Werbung und Vertrieb","art":"Vertrieb","konto":"","ab":"2027-01-01","aktiv":true}', 'N-Flow'),
  ('kostenstellen', '1110', '{"nr":"1110","bez":"Fortbildung und Schulung","art":"Verwaltung","konto":"","ab":"2027-01-01","aktiv":true}', 'N-Flow'),
  ('kostenstellen', '2000', '{"nr":"2000","bez":"Werkstatt und Lager","art":"Werkstatt","konto":"","ab":"2027-01-01","aktiv":true}', 'N-Flow'),
  ('kostenstellen', '2010', '{"nr":"2010","bez":"Werkzeug und Kleingeräte","art":"Werkstatt","konto":"","ab":"2027-01-01","aktiv":true}', 'N-Flow'),
  ('kostenstellen', '2020', '{"nr":"2020","bez":"Messgeräte und Kalibrierung","art":"Werkstatt","konto":"","ab":"2027-01-01","aktiv":true}', 'N-Flow'),
  ('kostenstellen', '2030', '{"nr":"2030","bez":"Arbeitskleidung und Schutzausrüstung","art":"Werkstatt","konto":"","ab":"2027-01-01","aktiv":true}', 'N-Flow'),
  ('kostenstellen', '2040', '{"nr":"2040","bez":"Verbrauchsmaterial ohne Auftrag","art":"Werkstatt","konto":"","ab":"2027-01-01","aktiv":true}', 'N-Flow'),
  ('kostenstellen', '3000', '{"nr":"3000","bez":"Fahrzeuge allgemein","art":"Fahrzeuge","konto":"","ab":"2027-01-01","aktiv":true}', 'N-Flow'),
  ('kostenstellen', '9000', '{"nr":"9000","bez":"Gründung 2027 (einmalig)","art":"Einmalig","konto":"","ab":"2027-01-01","aktiv":true}', 'N-Flow')
on conflict (sammlung, id) do nothing;
