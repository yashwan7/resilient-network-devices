# RELINK SQLite store and collector on Arduino UNO Q

The UNO Q Linux-side Python service collects Field serial frames and stores RF features, NXP predictions, outage/recovery events, checkpoints and synchronization queue entries in SQLite. The default production database path is `/home/arduino/.local/share/relink/relink.sqlite3`; it resides on UNO Q internal storage. Configure `RELINK_DB_PATH` to use another location.

The store creates four tables: `sensor_records`, `pending_packets`, `link_events`, and `recovery_checkpoints`. It uses WAL mode, `synchronous=FULL`, foreign keys, transactional writes and persistent duplicate keys. Missing feature values are SQL NULL with a missing mask; they are never imputed. Outage messages carry the measured PER/retry values and NA for unavailable features.

## Service and API

`service.py` collects from the Field USB serial adapter, verifies source-tagged NXP prediction JSON, records actual measurements, manages pending packets and validates Central delivery receipts relayed through Field. The local aiohttp API and WebSocket expose records, events, queue and service status. The service unit restarts after a process failure.

See [SERVICE.md](SERVICE.md) for installation and API routes. [delivery_protocol.py](delivery_protocol.py) defines the receipt format. The production SQLite database and any WAL files are runtime state and must not be committed.

## Storage checks

`relink_store.py` provides schema initialization, status and restart-persistence checks. `test_service.py` uses a temporary, explicitly simulated database and never writes to production data.
