-- Änderungshistorie: Bei jeder Änderung an einem Datensatz wird die vorherige Fassung festgehalten.
-- Das passiert in der Datenbank selbst, damit keine Änderung durchrutscht, egal woher sie kommt
-- (Büro, App, Hintergrundläufe, Simulation). Die Historie wird nie geändert oder gelöscht.
create table daten_historie (
  nr            bigserial primary key,
  sammlung      text not null,
  datensatz     text not null,
  version       integer not null,
  daten         jsonb not null,
  geloescht     boolean not null,
  geaendert_am  timestamptz not null,   -- seit wann diese Fassung galt
  geaendert_von text not null,          -- wer diese Fassung geschrieben hat
  ersetzt_am    timestamptz not null default clock_timestamp(),
  ersetzt_von   text not null           -- wer sie durch die nächste ersetzt hat
);
create index daten_historie_satz_idx on daten_historie (sammlung, datensatz, nr desc);

-- Zwischenstände einer laufenden Bearbeitung (dieselbe Person, innerhalb von 10 Minuten) werden
-- zusammengefasst, damit z. B. das Ausfüllen eines Berichts in der App nicht hunderte Fassungen erzeugt.
-- Rechnungen, Mahnungen, Eingangsrechnungen, Einstellungen und Leihgeräte: jede Fassung einzeln.
create function daten_historie_schreiben() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.daten is not distinct from new.daten and old.geloescht = new.geloescht then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and old.sammlung not in ('rechnungen', 'rechnungsentwuerfe', 'mahnungen', 'eingangsrechnungen', 'einstellungen', 'leihgeraete', 'lieferangebote')
     and old.geaendert_von = new.geaendert_von
     and old.geloescht = new.geloescht
     and old.geaendert_am > clock_timestamp() - interval '10 minutes'
     and exists (select 1 from daten_historie h where h.sammlung = old.sammlung and h.datensatz = old.id
                   and h.ersetzt_von = new.geaendert_von and h.ersetzt_am > clock_timestamp() - interval '10 minutes') then
    return new;
  end if;
  insert into daten_historie (sammlung, datensatz, version, daten, geloescht, geaendert_am, geaendert_von, ersetzt_von)
  values (old.sammlung, old.id, old.version, old.daten, old.geloescht, old.geaendert_am, old.geaendert_von,
          case when tg_op = 'DELETE' then 'endgültig gelöscht' else new.geaendert_von end);
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger daten_historie_aenderung before update on daten for each row execute function daten_historie_schreiben();
create trigger daten_historie_loeschung before delete on daten for each row execute function daten_historie_schreiben();

-- Erklärte Lücken im Rechnungsnummernkreis (GoBD): nur eintragen, nie ändern oder löschen
create table nummern_vermerke (
  nr      text primary key,
  grund   text not null,
  von     text not null,
  zeit    timestamptz not null default now()
);

-- Historie und Vermerke sind unveränderbar: Ändern und Löschen weist die Datenbank selbst ab
create function nur_anhaengen() returns trigger language plpgsql as $$
begin
  raise exception 'Die Tabelle % ist unveränderbar (GoBD). Einträge werden nur angehängt.', tg_table_name;
end $$;
create trigger daten_historie_fest before update or delete on daten_historie for each row execute function nur_anhaengen();
create trigger nummern_vermerke_fest before update or delete on nummern_vermerke for each row execute function nur_anhaengen();
