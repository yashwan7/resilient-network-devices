# UNO Q Linux service

Install the Python files and `relink.service` under a private service directory on UNO Q. Create a Python virtual environment with packages from `requirements.txt`, configure `RELINK_DB_PATH` on internal storage, and enable the user systemd unit with linger so it starts at boot. The unit restarts the process after a crash; it does not flash or control either ESP32.

The collector scans for the configured Field USB bridge identity, opens it at 115200 baud with DTR/RTS deasserted, and rescans when the hub is connected. Keep Field GPIO16/17 connected to NXP. Do not select a serial adapter solely by USB serial number if multiple CP210x bridges are present; configure the expected USB location/identity so the Central adapter cannot be mistaken for Field.

## Local API

The included unit listens on loopback port 8087. Configure a local SSH tunnel or trusted dashboard proxy if remote access is needed.

- `GET /health` — service and serial status.
- `GET /api/sensor_records`, `/api/link_events`, `/api/pending_packets`, `/api/recovery_checkpoints` — latest rows.
- `GET /ws` — WebSocket status and serial update notifications.
- `POST /sync/pull` — lease pending records.
- `POST /sync/ack` — idempotently acknowledge a packet key after the receiver has durably stored it.

The ESP-NOW delivery path uses Central-authenticated durable receipts relayed through Field. The generic REST synchronization endpoints are separate application interfaces. Configure the delivery key using the private key file described in the root [security guide](../../docs/SECURITY_AND_PROVISIONING.md). Never mark a delivery complete before Central has committed it and the receipt has been verified.

## Installation outline

1. Copy the service source to a private directory owned by the service user.
2. Install `requirements.txt` in a local virtual environment.
3. Set the DB path and delivery-key path in a protected environment file or user unit override.
4. Enable the user unit and linger, then confirm the process and database path before connecting the Field hub.

Keep the database, WAL/SHM files, delivery key and local serial logs out of Git.
