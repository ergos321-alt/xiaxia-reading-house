begin;
create table if not exists study_versions (
 id uuid not null,
 version integer not null check(version > 0),
 kind text not null,
 author text not null check(author in ('user','xiaxia')),
 editor text not null check(editor in ('user','xiaxia')),
 book_id uuid references books(id) on delete set null,
 parent uuid,
 data jsonb not null check(jsonb_typeof(data)='object'),
 archived boolean not null default false,
 created_at timestamptz not null default now(),
 primary key(id,version)
);
create index if not exists study_latest on study_versions(id, version desc);
create table if not exists study_media (
 id uuid primary key, mime text not null, object_path text unique not null,
 author text not null, created_at timestamptz not null default now()
);
alter table study_versions enable row level security;
alter table study_media enable row level security;
revoke all on study_versions,study_media from public, anon, authenticated;
create table if not exists study_rounds (
 round_id uuid not null, owner text not null check(owner in ('user','xiaxia')),
 book_id uuid not null references books(id) on delete cascade,
 progress jsonb, publication jsonb,
 completed uuid[] not null default '{}', finished_at timestamptz,
 reflection text, rating int check(rating between 1 and 5), letter text,
 updated_at timestamptz not null default now(), primary key(round_id,owner)
);
create table if not exists study_trace_rounds (
 trace_id uuid primary key, round_id uuid not null, book_id uuid references books(id) on delete cascade
);
alter table study_rounds enable row level security;
alter table study_trace_rounds enable row level security;
revoke all on study_rounds, study_trace_rounds from public,anon,authenticated;
commit;
