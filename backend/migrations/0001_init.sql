-- StemMe initial schema (docs/04 §2). Applied to the Supabase "Personal" project
-- via MCP. The app reads/writes this schema via search_path (STEMME_DB_SCHEMA).
-- IDs are application-generated text (uuid hex / slugs), so no DB-side defaults.

create schema if not exists stemme;

-- Songs: one row per unique track (deduped by fingerprint).
create table if not exists stemme.songs (
    id            text primary key,
    title         text,
    artist        text,
    duration_sec  double precision,
    sample_rate   integer,
    channels      integer,
    fingerprint   text not null unique,           -- dedup key (content hash)
    source_key    text not null,                  -- object-storage key of original audio
    source        text not null default 'upload', -- 'upload' | 'library'
    status        text not null default 'queued', -- queued|processing|ready|failed
    owner_id      text,
    created_at    timestamptz not null default now()
);
create index if not exists songs_status_idx on stemme.songs (status);

-- Stems: six rows per ready song.
create table if not exists stemme.stems (
    id           text primary key,
    song_id      text not null references stemme.songs(id) on delete cascade,
    stem_type    text not null,                   -- vocals|drums|bass|guitar|piano|other
    storage_key  text not null,
    format       text not null,                   -- flac|mp3|opus|wav
    size_bytes   bigint,
    sample_rate  integer
);
create index if not exists stems_song_idx on stemme.stems (song_id);

-- Separation jobs: lifecycle + progress for the async pipeline.
create table if not exists stemme.separation_jobs (
    id           text primary key,
    song_id      text not null references stemme.songs(id) on delete cascade,
    model_name   text not null default 'htdemucs_6s',
    status       text not null default 'queued',   -- queued|processing|ready|failed
    progress     double precision not null default 0,  -- 0..1
    error        text,
    attempts     integer not null default 0,
    created_at   timestamptz not null default now()
);
create index if not exists jobs_song_idx on stemme.separation_jobs (song_id);
create index if not exists jobs_status_idx on stemme.separation_jobs (status);
