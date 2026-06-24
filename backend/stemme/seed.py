"""Demo seed data — mirrors the frontend fixtures so the read path returns the
same library the mock did (stable slug ids keep deep links working).

`seed(session)` inserts rows only. Placing the actual audio into storage is done
by scripts/seed_demo.py (for LocalStorage dev) — separated because tests only need
the DB rows, not the bytes.
"""
from stemme.repositories.tables import SongRow, StemRow

SAMPLE_DURATION_SEC = 12.0
STEMS = ("vocals", "drums", "bass", "guitar", "piano", "other")

# (id, title, artist)
READY = [
    ("neon-skyline", "Neon Skyline", "Midnight Atlas"),
    ("paper-planes", "Paper Planes", "The Hollow Coast"),
    ("gravity", "Gravity", "Sara Lume"),
    ("afterglow", "Afterglow", "Kite & Compass"),
]
UNSEPARATED = [
    ("echoes-in-static", "Echoes in Static", "Volt Theory"),
    ("riverbend", "Riverbend", "Cosmo & The Tides"),
    ("slow-burn", "Slow Burn", "Marigold"),
    ("low-tide", "Low Tide", "Hours & Oceans"),
]


def source_key(song_id: str) -> str:
    return f"sources/{song_id}.wav"


def stem_key(song_id: str, stem: str) -> str:
    return f"stems/{song_id}/{stem}.wav"


def seed(session) -> int:
    """Insert demo songs (idempotent). Returns the number of new songs added."""
    added = 0
    for sid, title, artist in READY:
        if session.get(SongRow, sid):
            continue
        session.add(
            SongRow(
                id=sid,
                title=title,
                artist=artist,
                duration_sec=SAMPLE_DURATION_SEC,
                sample_rate=44100,
                fingerprint=f"seed:{sid}",
                source_key=source_key(sid),
                source="library",
                status="ready",
            )
        )
        for st in STEMS:
            session.add(
                StemRow(
                    id=f"{sid}-{st}",
                    song_id=sid,
                    stem_type=st,
                    storage_key=stem_key(sid, st),
                    format="wav",
                    sample_rate=44100,
                )
            )
        added += 1

    for sid, title, artist in UNSEPARATED:
        if session.get(SongRow, sid):
            continue
        session.add(
            SongRow(
                id=sid,
                title=title,
                artist=artist,
                duration_sec=SAMPLE_DURATION_SEC,
                sample_rate=44100,
                fingerprint=f"seed:{sid}",
                source_key=source_key(sid),
                source="library",
                status="queued",
            )
        )
        added += 1

    session.commit()
    return added
