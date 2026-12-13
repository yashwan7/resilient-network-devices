# RELINK — Resilient Network Command Center

Frontend dashboard for **RELINK** (Team Izanagi), a hardware-based resilient wireless communication framework combining:

- **Field ESP32**: Wireless communication gateway (`00:4B:12:EF:0B:00`, 500 ms probe interval, UART2 @ 115200 baud)
- **Central ESP32**: Independent remote peer (`30:76:F5:05:18:F0`, OLED + HMAC-SHA256 ACK relay)
- **NXP FRDM-MCXN236**: INT8 TensorFlow Lite Micro link-state inference (`6 → 32 → 16 → 3`, 803 parameters, 4,600 B model, 1,316 B arena)
- **Arduino UNO Q**: Persistent SQLite WAL store, `CENTRAL_RF` recovery queue, aiohttp REST API & WebSocket service (`firmware/uno_q_linux/service.py`)

## Startup Commands

```bash
cd /Users/yashwanth/Documents/TRIARCH/relink-dashboard
npm install
npm run dev
```

To build for production:

```bash
npm run build
```

All dependencies are local in `node_modules` and no external CDNs or internet access are required at runtime.

## Backend Connection Configuration

The UNO Q service listens on `127.0.0.1:8087` on the UNO Q board (`firmware/uno_q_linux/service.py`).

### Option 1: Vite Proxy (Recommended — avoids CORS)

Set `VITE_BACKEND_TARGET` before starting `npm run dev` (defaults to `http://10.205.44.18:8087`):

```bash
# Via UNO Q Wi-Fi / LAN forward
VITE_BACKEND_TARGET=http://10.205.44.18:8087 npm run dev

# Or via USB ADB port forward (after: adb forward tcp:18807 tcp:8087)
VITE_BACKEND_TARGET=http://127.0.0.1:18807 npm run dev
```

Vite proxies `/health`, `/api/*`, and `/ws` (WebSocket) directly to the target.

### Option 2: Runtime Configuration in UI

Click **Backend** in the top bar to switch between:
- **Local Vite Proxy** (`/health`, `/api/*`, `/ws`)
- **Direct HTTP / WS URL** (e.g. `http://10.205.44.18:8087` or `http://127.0.0.1:18807`)

## Backend API Endpoints Used

- `GET /health` — Service, serial bridge status (`connected` / `waiting_for_field` / `disconnected`), device path, SQLite path
- `GET /api/sensor_records` — Latest 100 RF + NXP prediction rows
- `GET /api/pending_packets` — Latest 100 durable queue rows (`CENTRAL_RF` separated from `RF`/`OUTAGE`/`NXP`)
- `GET /api/link_events` — Latest 100 persisted link & security events
- `GET /api/recovery_checkpoints` — Collector & warning checkpoints
- `GET /ws` — Live WebSocket status and serial line updates (auto-reconnects with bounded exponential backoff + REST polling fallback)
