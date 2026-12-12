begin;
create table if not exists reading_oauth (
  grant_id uuid primary key,
  client_id text not null,
  challenge text not null,
  audience text not null,
  scope text not null,
  code_hash text unique,
  access_hash text unique,
  refresh_hash text unique,
  access_until timestamptz,
  expires timestamptz not null
);
create table if not exists reading_oauth_used (
  digest text primary key,
  grant_id uuid not null references reading_oauth on delete cascade
);
alter table reading_oauth enable row level security;
alter table reading_oauth_used enable row level security;
revoke all on reading_oauth,reading_oauth_used from public,anon,authenticated;
commit;
