#!/usr/bin/env python3
"""Create independent private RELINK keys without printing their values."""
from __future__ import annotations

import argparse
import os
import secrets
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SHARED = ROOT / "relink_shared"


def write_private(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        offset = 0
        while offset < len(data):
            written = os.write(fd, data[offset:])
            if written <= 0:
                raise OSError("short write while creating private key file")
            offset += written
        os.fchmod(fd, 0o600)
        os.fsync(fd)
    except BaseException:
        try:
            os.close(fd)
        except OSError:
            pass
        try:
            path.unlink()
        except OSError:
            pass
        raise
    else:
        os.close(fd)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--delivery-key-file",
        type=Path,
        default=Path.home() / ".config" / "relink" / "delivery.key",
        help="private hex key file to provision on UNO Q through a secure channel",
    )
    args = parser.parse_args()
    delivery_file = args.delivery_key_file.expanduser()
    psk_file = SHARED / "relink_secrets.h"
    delivery_header = SHARED / "relink_delivery_secrets.h"
    paths = (psk_file, delivery_header, delivery_file)
    if len({p.resolve() for p in paths}) != len(paths):
        parser.error("output paths must be distinct")
    if any(p.exists() for p in paths):
        parser.error("an output already exists; refusing to rotate or overwrite keys")

    psk = secrets.token_hex(32)
    delivery = secrets.token_hex(32)
    payloads = (
        (psk_file, f'#pragma once\n#define RELINK_PSK_HEX "{psk}"\n'.encode("ascii")),
        (delivery_header, f'#pragma once\n#define RELINK_DELIVERY_KEY_HEX "{delivery}"\n'.encode("ascii")),
        (delivery_file, (delivery + "\n").encode("ascii")),
    )
    created: list[Path] = []
    old_umask = os.umask(0o077)
    try:
        for path, data in payloads:
            write_private(path, data)
            created.append(path)
    except BaseException:
        for path in created:
            try:
                path.unlink()
            except OSError:
                pass
        raise
    finally:
        os.umask(old_umask)

    print("Created three private RELINK key files (mode 0600); key values were not displayed.")
    print("Transfer the delivery.key file to UNO Q using a separately verified secure channel.")


if __name__ == "__main__":
    main()
