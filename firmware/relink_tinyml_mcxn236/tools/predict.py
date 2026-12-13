"""Send one PRED request and display only the response from the connected board."""
import argparse
import json
import math
import time
import serial

p = argparse.ArgumentParser()
p.add_argument("--port", required=True, help="MCU-Link VCOM device path")
p.add_argument("raw", type=float, nargs=6, metavar="VALUE",
               help="rssi_dbm rssi_std_db per retry_rate rtt_ms jitter_ms")
a = p.parse_args()
if not all(map(math.isfinite,a.raw)):
    p.error("all features must be finite")
cmd = "PRED," + ",".join(format(x, ".9g") for x in a.raw)
if len(cmd) > 127:
    p.error("frame too long")
with serial.Serial(a.port,115200,timeout=1,exclusive=True) as s:
    s.reset_input_buffer()
    s.write((cmd+"\n").encode())
    stop = time.monotonic()+4
    while time.monotonic() < stop:
        line = s.read_until(b"\n",1400)
        if not line.startswith(b"{"):
            continue
        d = json.loads(line)
        if d.get("error") == "rf_stale":
            continue
        if d.get("error"):
            raise SystemExit(d["error"])
        if d.get("mode") == "serial_test" and d.get("valid"):
            print(json.dumps(d,indent=2))
            break
    else:
        raise SystemExit("No prediction from the board")
