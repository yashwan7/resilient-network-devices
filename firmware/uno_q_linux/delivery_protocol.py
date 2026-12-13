"""Receipt verification for Central's relayed durable delivery ACKs."""
from __future__ import annotations

import hashlib
import hmac
import json
import os
from pathlib import Path

KEY_PATH = Path(os.environ.get(
    "RELINK_DELIVERY_KEY_FILE",
    str(Path.home() / ".config/relink/delivery.key"),
)).expanduser()


def load_key(path: Path = KEY_PATH) -> bytes:
    raw = path.read_text(encoding="ascii").strip()
    key = bytes.fromhex(raw)
    if len(key) != 32:
        raise ValueError("delivery key must be 256 bits")
    return key


def wire_fields(payload: dict) -> tuple[int, str]:
    mask = int(payload["missing_mask"])
    features = payload["features"]
    parts = []
    for name in ("rssi_dbm", "rssi_std_db", "per", "retry_rate", "rtt_ms", "jitter_ms"):
        value = features.get(name)
        parts.append("NA" if value is None else f"{float(value):.5f}")
    csv = ",".join(parts)
    return mask, csv


def record_digest(packet_key: str, sequence: int, mask: int, csv: str) -> str:
    body = f"{packet_key}|{sequence}|{mask}|{csv}".encode("ascii")
    return hashlib.sha256(body).hexdigest()[:32]


def queue_line(packet_key: str, sequence: int, payload_json: str) -> tuple[str, str]:
    payload = json.loads(payload_json)
    mask, csv = wire_fields(payload)
    digest = record_digest(packet_key, sequence, mask, csv)
    return f"QUEUE|{packet_key}|{sequence}|{mask}|{csv}|{digest}\n", digest


def parse_central_ack(line: str, key: bytes) -> tuple[str, int, str]:
    fields = line.rstrip("\r\n").split("|")
    if len(fields) != 5 or fields[0] != "CENTRAL_ACK":
        raise ValueError("invalid Central receipt frame")
    _, packet_key, seq_text, digest, given = fields
    if len(packet_key) != 32 or len(digest) != 32 or len(given) != 32:
        raise ValueError("invalid Central receipt field size")
    seq = int(seq_text)
    if not 0 <= seq <= 0xFFFFFFFF:
        raise ValueError("invalid sequence")
    message = f"DR|{packet_key}|{seq}|{digest}".encode("ascii")
    expected = hmac.new(key, message, hashlib.sha256).hexdigest()[:32]
    if not hmac.compare_digest(expected, given.lower()):
        raise ValueError("Central receipt HMAC invalid")
    return packet_key, seq, digest
