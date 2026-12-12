-- Bestellungen, Eingangsrechnungen und Bedarfsmeldungen haben beim Anlegen ihre Nummer im Datensatz verloren
-- (das Feld „nr“ wurde beim Schutz der Felder wieder entfernt). Die Nummer steht aber in der ID: nachtragen.
update daten
   set daten = jsonb_set(daten, '{nr}', to_jsonb(id))
 where sammlung in ('bestellungen', 'eingangsrechnungen', 'bedarf')
   and coalesce(daten->>'nr', '') = '';
