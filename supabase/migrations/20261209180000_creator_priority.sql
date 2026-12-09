-- Owner-chosen batches (e.g. the joi casting) go to Instantly before the rest; 0 = normal order by AI score.
alter table creators add column if not exists priority int not null default 0;
