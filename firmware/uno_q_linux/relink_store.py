#!/usr/bin/env python3
"""Durable local SQLite store for RELINK on the Arduino UNO Q Linux side."""

from __future__ import annotations

import argparse
from contextlib import contextmanager
import hashlib
import json
import math
import os
from pathlib import Path
import sqlite3
import sys
import time


SCHEMA_VERSION = 1
APPLICATION_ID = 0x524C4E4B  # "RLNK"
DEFAULT_PATH = Path.home() / ".local/share/relink/relink.sqlite3"
FEATURES = (
    "rssi_dbm",
    "rssi_std_db",
    "per",
    "retry_rate",
    "rtt_ms",
    "jitter_ms",
)

DDL = (
    """CREATE TABLE IF NOT EXISTS sensor_records (
        record_id TEXT PRIMARY KEY,
        source_node TEXT NOT NULL CHECK(length(trim(source_node)) > 0),
        sequence INTEGER NOT NULL CHECK(sequence BETWEEN 0 AND 4294967295),
        window_start_ms INTEGER NOT NULL CHECK(window_start_ms >= 0),
        window_end_ms INTEGER NOT NULL CHECK(window_end_ms >= window_start_ms),
        captured_at_unix_ns INTEGER NOT NULL CHECK(captured_at_unix_ns > 0),
        rssi_dbm REAL CHECK(rssi_dbm IS NULL OR rssi_dbm BETWEEN -128.0 AND 0.0),
        rssi_std_db REAL CHECK(rssi_std_db IS NULL OR rssi_std_db >= 0.0),
        per REAL CHECK(per IS NULL OR per BETWEEN 0.0 AND 1.0),
        retry_rate REAL CHECK(retry_rate IS NULL OR retry_rate BETWEEN 0.0 AND 1.0),
        rtt_ms REAL CHECK(rtt_ms IS NULL OR rtt_ms >= 0.0),
        jitter_ms REAL CHECK(jitter_ms IS NULL OR jitter_ms >= 0.0),
        missing_mask INTEGER NOT NULL CHECK(missing_mask BETWEEN 0 AND 63),
        input_complete INTEGER NOT NULL CHECK(input_complete IN (0, 1)),
        prediction_class TEXT CHECK(prediction_class IS NULL OR prediction_class IN ('HEALTHY','DEGRADING','CRITICAL')),
        healthy_score REAL CHECK(healthy_score IS NULL OR healthy_score BETWEEN 0.0 AND 1.0),
        degrading_score REAL CHECK(degrading_score IS NULL OR degrading_score BETWEEN 0.0 AND 1.0),
        critical_score REAL CHECK(critical_score IS NULL OR critical_score BETWEEN 0.0 AND 1.0),
        inference_us INTEGER CHECK(inference_us IS NULL OR inference_us >= 0),
        UNIQUE(source_node, sequence),
        CHECK (((missing_mask & 1) != 0) = (rssi_dbm IS NULL)),
        CHECK (((missing_mask & 2) != 0) = (rssi_std_db IS NULL)),
        CHECK (((missing_mask & 4) != 0) = (per IS NULL)),
        CHECK (((missing_mask & 8) != 0) = (retry_rate IS NULL)),
        CHECK (((missing_mask & 16) != 0) = (rtt_ms IS NULL)),
        CHECK (((missing_mask & 32) != 0) = (jitter_ms IS NULL)),
        CHECK ((input_complete = 1 AND missing_mask = 0)
            OR (input_complete = 0 AND missing_mask != 0)),
        CHECK ((prediction_class IS NULL AND healthy_score IS NULL
                AND degrading_score IS NULL AND critical_score IS NULL AND inference_us IS NULL)
            OR (prediction_class IS NOT NULL AND healthy_score IS NOT NULL
                AND degrading_score IS NOT NULL AND critical_score IS NOT NULL AND inference_us IS NOT NULL))
    )""",
    "CREATE INDEX IF NOT EXISTS sensor_records_by_node_time ON sensor_records(source_node, captured_at_unix_ns DESC)",
    """CREATE TABLE IF NOT EXISTS pending_packets (
        packet_key TEXT PRIMARY KEY CHECK(length(trim(packet_key)) > 0),
        source_node TEXT NOT NULL CHECK(length(trim(source_node)) > 0),
        sequence INTEGER NOT NULL CHECK(sequence BETWEEN 0 AND 4294967295),
        packet_type TEXT NOT NULL CHECK(length(trim(packet_type)) > 0),
        payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
        created_at_unix_ns INTEGER NOT NULL CHECK(created_at_unix_ns > 0),
        attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count >= 0),
        max_attempts INTEGER NOT NULL DEFAULT 1 CHECK(max_attempts BETWEEN 0 AND 32),
        next_attempt_unix_ns INTEGER,
        state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','acked','failed')),
        acknowledged_at_unix_ns INTEGER,
        last_error TEXT,
        CHECK(attempt_count <= max_attempts),
        CHECK((state = 'acked') = (acknowledged_at_unix_ns IS NOT NULL)),
        UNIQUE(source_node, packet_type, sequence)
    )""",
    "CREATE INDEX IF NOT EXISTS pending_packets_ready ON pending_packets(state, next_attempt_unix_ns, created_at_unix_ns)",
    """CREATE TABLE IF NOT EXISTS link_events (
        event_id INTEGER PRIMARY KEY,
        occurred_at_unix_ns INTEGER NOT NULL CHECK(occurred_at_unix_ns > 0),
        source_node TEXT,
        event_type TEXT NOT NULL CHECK(length(trim(event_type)) > 0),
        severity TEXT NOT NULL DEFAULT 'info' CHECK(severity IN ('debug','info','warning','error','critical')),
        details_json TEXT NOT NULL CHECK(json_valid(details_json)),
        sensor_record_id TEXT REFERENCES sensor_records(record_id) ON DELETE RESTRICT
    )""",
    "CREATE INDEX IF NOT EXISTS link_events_by_time ON link_events(occurred_at_unix_ns DESC)",
    "CREATE INDEX IF NOT EXISTS link_events_by_node_time ON link_events(source_node, occurred_at_unix_ns DESC)",
    """CREATE TABLE IF NOT EXISTS recovery_checkpoints (
        checkpoint_key TEXT PRIMARY KEY CHECK(length(trim(checkpoint_key)) > 0),
        created_at_unix_ns INTEGER NOT NULL CHECK(created_at_unix_ns > 0),
        source_node TEXT,
        last_sequence INTEGER CHECK(last_sequence IS NULL OR last_sequence BETWEEN 0 AND 4294967295),
        state_json TEXT NOT NULL CHECK(json_valid(state_json)),
        state_sha256 TEXT NOT NULL CHECK(length(state_sha256) = 64)
    )""",
)


def database_path(value: str | None) -> Path:
    selected = Path(value or os.environ.get("RELINK_DB_PATH", DEFAULT_PATH)).expanduser()
    return selected.resolve()


def connect(path: Path) -> sqlite3.Connection:
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    try:
        path.parent.chmod(0o700)
    except OSError:
        pass
    conn = sqlite3.connect(path, timeout=10.0, isolation_level=None)
    try:
        path.chmod(0o600)
    except OSError:
        pass
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout=10000")
    conn.execute("PRAGMA foreign_keys=ON")
    mode = conn.execute("PRAGMA journal_mode=WAL").fetchone()[0]
    if str(mode).lower() != "wal":
        conn.close()
        raise RuntimeError(f"SQLite refused WAL mode (reported {mode!r})")
    conn.execute("PRAGMA synchronous=FULL")
    conn.execute("PRAGMA wal_autocheckpoint=1000")
    return conn


@contextmanager
def transaction(conn: sqlite3.Connection):
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
        conn.execute("COMMIT")
    except BaseException:
        conn.execute("ROLLBACK")
        raise


def canonical_json(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def initialize(conn: sqlite3.Connection) -> None:
    app_id = conn.execute("PRAGMA application_id").fetchone()[0]
    version = conn.execute("PRAGMA user_version").fetchone()[0]
    if app_id not in (0, APPLICATION_ID):
        raise RuntimeError(f"Database belongs to another application (application_id={app_id})")
    if version > SCHEMA_VERSION:
        raise RuntimeError(f"Database schema {version} is newer than this program supports")
    with transaction(conn):
        for statement in DDL:
            conn.execute(statement)
        conn.execute(f"PRAGMA application_id={APPLICATION_ID}")
        conn.execute(f"PRAGMA user_version={SCHEMA_VERSION}")
    actual = {
        row[0]
        for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    }
    expected = {"sensor_records", "pending_packets", "link_events", "recovery_checkpoints"}
    if actual != expected:
        raise RuntimeError(f"Unexpected RELINK tables: expected {sorted(expected)}, found {sorted(actual)}")


def add_event(conn: sqlite3.Connection, event_type: str, details: dict, severity: str = "info") -> int:
    encoded = canonical_json(details)
    with transaction(conn):
        cur = conn.execute(
            "INSERT INTO link_events(occurred_at_unix_ns,event_type,severity,details_json) VALUES(?,?,?,?)",
            (time.time_ns(), event_type, severity, encoded),
        )
        return int(cur.lastrowid)


def enqueue_packet(conn: sqlite3.Connection, *, packet_key: str, source_node: str, sequence: int,
                   packet_type: str, payload: dict, max_attempts: int = 1) -> None:
    """Commit an outbound packet before attempting transmission."""
    if type(max_attempts) is not int or not 0 <= max_attempts <= 32:
        raise ValueError("max_attempts must be an integer from 0 through 32")
    with transaction(conn):
        conn.execute(
            """INSERT INTO pending_packets(
                packet_key,source_node,sequence,packet_type,payload_json,created_at_unix_ns,
                max_attempts,next_attempt_unix_ns
            ) VALUES(?,?,?,?,?,?,?,?)""",
            (packet_key, source_node, sequence, packet_type, canonical_json(payload), time.time_ns(),
             max_attempts, time.time_ns()),
        )


def save_checkpoint(conn: sqlite3.Connection, *, checkpoint_key: str, state: dict,
                    source_node: str | None = None, last_sequence: int | None = None) -> None:
    """Atomically save restart state plus its canonical JSON digest."""
    encoded = canonical_json(state)
    digest = hashlib.sha256(encoded.encode("utf-8")).hexdigest()
    with transaction(conn):
        conn.execute(
            """INSERT INTO recovery_checkpoints(
                checkpoint_key,created_at_unix_ns,source_node,last_sequence,state_json,state_sha256
            ) VALUES(?,?,?,?,?,?) ON CONFLICT(checkpoint_key) DO UPDATE SET
                created_at_unix_ns=excluded.created_at_unix_ns,
                source_node=excluded.source_node,
                last_sequence=excluded.last_sequence,
                state_json=excluded.state_json,
                state_sha256=excluded.state_sha256""",
            (checkpoint_key, time.time_ns(), source_node, last_sequence, encoded, digest),
        )


def verify_settings(conn: sqlite3.Connection) -> dict:
    journal = str(conn.execute("PRAGMA journal_mode").fetchone()[0]).lower()
    synchronous = int(conn.execute("PRAGMA synchronous").fetchone()[0])
    foreign_keys = int(conn.execute("PRAGMA foreign_keys").fetchone()[0])
    app_id = int(conn.execute("PRAGMA application_id").fetchone()[0])
    version = int(conn.execute("PRAGMA user_version").fetchone()[0])
    if journal != "wal" or synchronous != 2 or foreign_keys != 1:
        raise RuntimeError(f"Durability settings invalid: WAL={journal}, synchronous={synchronous}, foreign_keys={foreign_keys}")
    if app_id != APPLICATION_ID or version != SCHEMA_VERSION:
        raise RuntimeError(f"Database identity/version mismatch: {app_id:#x}/{version}")
    return {"journal_mode": journal, "synchronous": "FULL", "foreign_keys": True, "schema_version": version}


def validate_record(values: dict) -> tuple:
    missing_mask = values.get("missing_mask")
    if type(missing_mask) is not int or not 0 <= missing_mask <= 0x3F:
        raise ValueError("missing_mask must be an integer from 0 to 63")
    metrics = []
    for index, name in enumerate(FEATURES):
        value = values.get(name)
        marked_missing = bool(missing_mask & (1 << index))
        if marked_missing != (value is None):
            raise ValueError(f"{name} must be null exactly when missing_mask bit {index} is set")
        if value is not None:
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
                raise ValueError(f"{name} must be a finite number or None; missing measurements stay NULL")
            value = float(value)
        metrics.append(value)
    complete = missing_mask == 0
    return tuple(metrics), complete


def record_sensor(conn: sqlite3.Connection, *, record_id: str, source_node: str, sequence: int,
                  window_start_ms: int, window_end_ms: int, captured_at_unix_ns: int,
                  missing_mask: int, prediction: dict | None = None, **features) -> None:
    metrics, complete = validate_record({**features, "missing_mask": missing_mask})
    prediction = prediction or {}
    klass = prediction.get("prediction_class")
    scores = tuple(prediction.get(name) for name in ("healthy_score", "degrading_score", "critical_score"))
    inference_us = prediction.get("inference_us")
    pred = (klass, *scores, inference_us)
    if klass is None and any(v is not None for v in (*scores, inference_us)):
        raise ValueError("prediction fields must all be absent when there is no inference")
    if klass is not None:
        if klass not in {"HEALTHY", "DEGRADING", "CRITICAL"}:
            raise ValueError("unknown prediction class")
        if any(isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not 0 <= v <= 1 for v in scores):
            raise ValueError("prediction scores must be finite values in [0, 1]")
        if type(inference_us) is not int or inference_us < 0:
            raise ValueError("inference_us must be a nonnegative integer")
    with transaction(conn):
        conn.execute(
            """INSERT INTO sensor_records(
                record_id,source_node,sequence,window_start_ms,window_end_ms,captured_at_unix_ns,
                rssi_dbm,rssi_std_db,per,retry_rate,rtt_ms,jitter_ms,missing_mask,input_complete,
                prediction_class,healthy_score,degrading_score,critical_score,inference_us
            ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (record_id, source_node, sequence, window_start_ms, window_end_ms, captured_at_unix_ns,
             *metrics, missing_mask, int(complete), *pred),
        )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", help=f"database path (default: {DEFAULT_PATH})")
    parser.add_argument("command", choices=("init", "verify-restart", "status"))
    args = parser.parse_args()
    path = database_path(args.database)
    conn = connect(path)
    try:
        initialize(conn)
        settings = verify_settings(conn)
        if args.command == "init":
            event_id = add_event(conn, "storage_process_start", {"pid": os.getpid(), **settings})
            print(f"initialized database={path} startup_event={event_id} wal=on synchronous=FULL")
            return 0
        if args.command == "verify-restart":
            prior = conn.execute(
                "SELECT event_id,occurred_at_unix_ns,details_json FROM link_events "
                "WHERE event_type='storage_process_start' ORDER BY event_id LIMIT 1"
            ).fetchone()
            if prior is None:
                raise RuntimeError("no previously committed startup event found")
            details = json.loads(prior["details_json"])
            if not isinstance(details, dict) or "pid" not in details:
                raise RuntimeError("previous startup event is malformed")
            if int(details["pid"]) == os.getpid():
                raise RuntimeError("restart check must run in a new Python process")
            event_id = add_event(conn, "storage_restart_verified", {
                "verified_prior_event": int(prior["event_id"]),
                "prior_pid": int(details["pid"]),
                "current_pid": os.getpid(),
                **settings,
            })
            print(
                f"restart verification passed database={path} prior_event={prior['event_id']} "
                f"prior_pid={details['pid']} current_pid={os.getpid()} verification_event={event_id} "
                "wal=on synchronous=FULL"
            )
            return 0
        counts = {
            name: int(conn.execute(f"SELECT count(*) FROM {name}").fetchone()[0])
            for name in ("sensor_records", "pending_packets", "link_events", "recovery_checkpoints")
        }
        print(json.dumps({"database": str(path), **settings, "tables": counts}, sort_keys=True))
        return 0
    finally:
        conn.close()


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, sqlite3.Error, RuntimeError, ValueError) as exc:
        print(f"relink_store: {exc}", file=sys.stderr)
        raise SystemExit(1)
