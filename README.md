# resilient-network-devices

Resilient device network protocol: a gas meter and its central station detect a lost link within minutes, rejoin with verified identity, and recover every missed record, with no duplicates and none lost.

## RELINK municipal edge gateway

This repository also contains the RELINK wireless recovery prototype: an Arduino UNO Q Linux gateway with persistent storage, an NXP MCXN236 inference node, a Field ESP32 measurement/bridge node, and an independent Central ESP32 + OLED wireless node.

### Data path

- **Field ESP32** measures the ESP-NOW heartbeat link at the existing 500 ms cadence, calculates six RF features from actual communication, and forwards feature and outage frames to the NXP over UART2. USB serial carries records and NXP responses to the UNO Q service. Field sequence reservations persist in NVS.
- **Central ESP32** remains an independent ESP-NOW node on channel 6. It authenticates Field, ACKs heartbeat frames, stores synchronized packets before returning authenticated durable-delivery receipts, and renders actual link state and measurements on the SSD1306 OLED.
- **FRDM-MCXN236** runs the RELINK V2 inference model using LPUART2 at 115200 baud, 8-N-1. Outage status uses a separate frame; unavailable features stay NA and are not replaced with made-up values.
- **Arduino UNO Q Linux service** stores measurements, predictions, events, checkpoints and pending synchronization records in SQLite. It verifies relayed Central receipts before marking queued records delivered.

The Central board is not connected to UNO Q by USB; Field relays delivery receipts over its USB serial connection.

### Source layout

- `relink_field/` — Field sketch and persistent NVS sequence allocator.
- `relink_shared/` — shared ESP-NOW and delivery HMAC helpers.
- `firmware/relink_central/` — Central ESP32 firmware, OLED and durable packet spool.
- `firmware/relink_tinyml_mcxn236/` — NXP model/inference firmware, UART protocol, build and host-validation tools.
- `firmware/uno_q_linux/` — UNO Q SQLite store, serial/API service and receipt verification.
- `relink-dashboard/` — React + TypeScript + Vite live network command center ([`relient-network.vercel.app`](https://relient-network.vercel.app)).

Build notes: [NXP build](firmware/relink_tinyml_mcxn236/docs/BUILD.md), [NXP UART protocol and wiring](firmware/relink_tinyml_mcxn236/docs/UART_PROTOCOL.md), [UNO Q deployment](firmware/uno_q_linux/SERVICE.md).

### Credentials and generated files

No key material, firmware dumps, Field NVS snapshots, production SQLite database, or machine-local capture logs are included. Read [security and provisioning](docs/SECURITY_AND_PROVISIONING.md) before compiling ESP32 firmware. The ESP-NOW key and delivery-receipt key are independent 256-bit secrets. A compiled ESP32 image contains the configured keys and must be handled as sensitive.
