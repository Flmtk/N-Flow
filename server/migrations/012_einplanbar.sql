-- N-Flow · Außendienst unabhängig von der Rolle
--
-- Ob jemand auf der Plantafel erscheint, Qualifikationen hat und Anlagen im Pool betreuen kann,
-- hing bisher an der Rolle „Monteur“. Die Geschäftsführung fährt aber auch selbst raus.
-- Neu: ein eigener Schalter je Mitarbeiter. Rolle = Rechte, einplanbar = Außendienst.
alter table mitarbeiter add column einplanbar boolean not null default false;
update mitarbeiter set einplanbar = true where rolle = 'Monteur';
