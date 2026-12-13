# Serial commands and integration

## Current bench interface

MCU-Link VCOM uses LPUART4 at 115200 baud, 8 data bits, no parity, one stop bit and no flow control. On this Mac the device is `<MCU-Link VCOM device>`. Use one serial client at a time. The bootloader writes diagnostics first. The application sends an INFO object and `RELINK_READY`. Check `tflm_init` or the reported error before issuing predictions.

Send one ASCII line at a time. Wait for each response or summary before sending another. CR, LF and CRLF are accepted. The limit is 127 bytes before the terminator. An interrupt timestamps each byte in a 256-entry ring, with 255 usable entries. Oversize, nonprintable, timed-out and overrun frames are discarded through the next terminator. Send an empty line after a partial-frame timeout to resynchronize. RX frame assembly is limited to 250 ms. The SDK blocking transmit loop has a finite retry count. A debug session such as SELFTEST may hold the console while it streams its results.

| Request | Reply |
| --- | --- |
| `INFO` | Image type, tensor metadata, CPU clock, DWT, arena and RF state |
| `PRED,-72,3.5,0.2,0.3,18,7` | One `serial_test` JSON prediction |
| `SELFTEST` | 39 `synthetic_validation` results followed by `selftest` counts |
| `BENCH` | Raw cycles and statistics for five stages, followed by `bench` counts |
| `RF,1042,-72,3.5,0.2,0.3,18,7` | An `rf_test` JSON prediction and, when eligible, a warning preview |
| `OUTAGE,1043,1,1,51` | `outage_status` JSON with actual PER/retry rate and unavailable-field mask; no inference |

The raw array always has the following order. The on-device model sees normalized and quantized values exactly once.

| Index | Field | Definition reconstructed from the supplied traces |
| --- | --- | --- |
| 0 | `rssi_dbm` | Mean ACK RSSI in dBm over successful probes |
| 1 | `rssi_std_db` | Population standard deviation of these RSSI values in dB |
| 2 | `per` | Failed logical probes after retries divided by ten |
| 3 | `retry_rate` | Sum of retransmissions divided by ten. The trace permits a single retry per probe |
| 4 | `rtt_ms` | Mean ACK round-trip time in milliseconds over successes |
| 5 | `jitter_ms` | Population standard deviation of those round-trip times in milliseconds |

The five-second causal window contains the current probe and nine prior probes at 500 ms intervals. A single ACK yields zero spread. No usable ACK means unavailable input. Send no RF frame in that case. Never fill missing RSSI or RTT with zero. No generator was found in the supplied directory. [The audit](../tools/audit_features.py) verifies the definitions against all 107,371 exported rows, including 1,645 one-ACK windows. It does not establish why every excluded window was omitted. The training script drops missing feature rows.

Exactly six finite decimal values are required for PRED and RF. PER and retry rate must be fractions within [0,1]. Spread, RTT and jitter must be nonnegative. The response includes `raw`, `input` and `output`, three numeric scores, `state`, `cycles` and `inference_us`. Invalid commands or runtime errors produce `valid=false` and an error field. Prediction failure suppresses warning generation.

`OUTAGE,sequence,per,retry_rate,missing_mask` is the no-imputation path. It carries only measured PER/retry rate and a six-bit mask (bit 0 RSSI, bit 1 RSSI spread, bit 2 PER, bit 3 retry rate, bit 4 RTT, bit 5 jitter). The mask must be nonzero; the current Field ESP32 sends `51` when no ACK exists in the window. The board returns `MEASUREMENT_UNAVAILABLE`, reports `LINK_OUTAGE` when PER is 1, and does not run the model. Rows with any missing feature use this status message, never an RF prediction.

## ESP32 input and UNO Q event preview

RF frames use a decimal unsigned 32-bit sequence number. The first valid sequence establishes the baseline. Forward deltas from 1 through 2³¹−1 are accepted modulo 2³². Duplicates and older frames cannot refresh the feed. A sender restart with a reset counter needs coordinated resynchronization. A stale feed retains its sequence baseline.

After 1,500 ms without accepted RF or OUTAGE input the board reports `rf_stale` once and marks INFO stale. The board issues no prediction on a timer. Only fresh, valid RF requests can produce warnings. Arrival time is local. This initial format cannot detect an old measurement delivered with a fresh sequence. For live integration, timestamp observations at the sender, bound buffering, agree on a session identifier for restarts and reject expired measurements. CRC is absent in the test format. An optional versioned transport may append a CRC-16/CCITT-FALSE over the ASCII payload and verify it before passing a frame to `Parse`.

`WarningPolicy` in `source/relink_uart.h` uses provisional defaults. The sum of DEGRADING and CRITICAL scores raises a warning at 0.70, rearms at or below 0.45, and observes a 5 s cooldown. This score is uncalibrated. The VCOM preview in the recorded VCOM warning output contains `LINK_WARNING`, source, model, mode, sequence, predicted state, score, invocation time and uptime. PRED, BENCH and SELFTEST cannot trigger an event. The NXP emits warning events over UART; the UNO Q Linux service stores them and snapshots the recovery queue. The NXP itself does not access SQLite.

## Field UART wiring and pin use

Both UARTs use 115200 baud, 8-N-1. The NXP app keeps USB debug on LPUART4 (P1_8 RX / P1_9 TX). The Field ESP32 uses `Serial2` on GPIO16 RX / GPIO17 TX and keeps USB `Serial` for diagnostics.

| Signal | Field ESP32 | FRDM-MCXN236 |
| --- | --- | --- |
| Field TX to NXP RX | GPIO17 | J5 pin 3, P4_3 / FC2_UART_RXD |
| Field RX from NXP TX | GPIO16 | J5 pin 4, P4_2 / FC2_UART_TXD |
| Ground | GND | J5 pin 8, GND |

J5 pin 7 is P5V0 and is not connected. FC2/LPUART2 is separate from the app's LPUART4 VCOM. P4_2/P4_3 also appear on Arduino header J1 pins 4/2 and on optional MCU-Link VCOM paths through R55/R56 (DNP by default). The same FC2 block supports the onboard accelerometer I²C bus, which cannot be used concurrently while FC2 is UART. The current RELINK app does not use the sensor. P4_0/P4_1 on J8 are the I²C signal pair and are not used for this UART.

The local mux audit checks FC2 ALT2 pad assignments and connector labels against the MCXN236VDF database and SDK table. NXP lists the full SPF-90828 Rev C schematic behind account access; the published UM12041 connector diagram and pin table were used. Installed resistor population and external continuity are not read back by firmware.

