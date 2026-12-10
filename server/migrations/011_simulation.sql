-- N-Flow · Simulation des Tagesbetriebs (nur Testumgebung)
-- Ereignisprotokoll der Simulation. Die simulierten Datensätze selbst liegen in "daten"
-- und tragen das Feld "sim": true, damit sie sich vollständig wieder entfernen lassen.
create table simulation_log (
  id        bigserial primary key,
  zeit      timestamptz not null default now(),
  simzeit   text not null default '',
  art       text not null,
  text      text not null,
  ref       text not null default ''
);
create index simulation_log_zeit_idx on simulation_log (id desc);
