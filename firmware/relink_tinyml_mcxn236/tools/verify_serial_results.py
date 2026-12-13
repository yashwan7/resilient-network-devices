"""One line at a time on the MCU-Link VCOM. Save actual RX and check against Python."""
import argparse
import json
import math
import statistics
import struct
import time
from pathlib import Path

import serial
from verify_model import ROOT, LABELS, require

def f32(x):
    return struct.unpack('<f', struct.pack('<f', x))[0]


def compare(d, v, hz):
    require(d["valid"] is True and d["source"] == "nxp_mcxn236" and d["model"] == "relink_v2", d)
    require(list(map(f32, d["raw"])) == list(map(f32, v["raw"])), ("raw", d))
    require(d["input"] == v["input"], ("input", d))
    out = d["output"]
    require(len(out) == 3 and all(type(a) is int and -128 <= a < 128 for a in out), "output vector")
    best = out.index(max(out))
    require(d["state"] == LABELS[best] and v["output"][best] == max(v["output"]), ("class", d))
    for a, name in zip(out, LABELS):
        require(f32(d[name.lower()+"_score"]) == (a+128)/256, ("score", d))
    require(d["cycles"] > 0 and d["inference_us"] == (d["cycles"]*1000000+hz//2)//hz, ("timer", d))
    delta = max(abs(a-b) for a,b in zip(out,v["output"]))
    require(delta <= 1, ("numeric mismatch", d, v))
    return delta


def verify_bench(samples, stages, hz):
    require(set(samples) == set(stages) == {"normalize","quantize","invoke","decode","total"}, "stages")
    for key, cycles in samples.items():
        require(len(cycles) == 100 and min(cycles) > 0, "sample count")
        us = [v*1e6/hz for v in cycles]
        ref = dict(min_us=min(us), mean_us=statistics.mean(us), median_us=statistics.median(us),
                   p95_us=sorted(us)[94], max_us=max(us), per_second=1e6/statistics.mean(us))
        for n, v in ref.items():
            require(math.isclose(stages[key][n], v, rel_tol=2e-6), (key,n,v,stages[key]))
    for i,t in enumerate(samples["total"]):
        require(t == sum(s[i] for k,s in samples.items() if k != "total"), "cycle sum")


def run(args, s, log):
    def send(cmd):
        s.write((cmd + "\n").encode("ascii"))

    def read():
        line = s.read_until(b'\n', 1400)
        log.write(line)
        log.flush()
        require(line.endswith(b'\n'), ("timeout or invalid length", line))
        return json.loads(line)

    vs = json.loads((ROOT / "tests/golden.json").read_text())
    send("INFO")
    info = read()
    for k, value in dict(target="FRDM-MCXN236", image=args.image, type="INT8", bytes=4600,
                         schema=3, input_shape=[1,6], output_shape=[1,3], input_zero=-36,
                         output_scale=1/256, output_zero=-128, timer="DWT", tflm_init="SUCCESS",
                         arena=32768).items():
        require(info[k] == value, (k, info))
    hz = info["clock_hz"]
    require(f32(info["input_scale"]) == 0.04130634292960167 and hz > 0 and 0 < info["used"] <= 32768, info)
    send("SELFTEST")
    changed = []
    classes = 0
    for i,v in enumerate(vs):
        d = read()
        require(d["index"] == i and d["mode"] == "synthetic_validation", d)
        delta = compare(d, v, hz)
        require(delta == d["max_delta"], d)
        classes += d["state"] == LABELS[v["prediction"]]
        if delta:
            changed.append(dict(index=i, python=v["output"], board=d["output"]))
    require(read() == dict(mode="selftest", count=len(vs), failed=0, different_outputs=len(changed)), "SELFTEST")
    send("BENCH")
    samples, stages = {}, {}
    for _ in range(5):
        d = read()
        samples[d["samples"]] = d["cycles"]
        d = read()
        stages[d["stage"]] = d
    require(read() == dict(mode="bench", warmup=10, count=100), "BENCH")
    verify_bench(samples,stages,hz)
    example = json.loads((ROOT / "tests/interactive.json").read_text())
    send("PRED,-72.0,3.5,0.2,0.3,18.0,7.0")
    pred = read()
    require(pred["mode"] == "serial_test", pred)
    compare(pred, example, hz)
    for v in vs:
        send("PRED," + ",".join(format(x,".9g") for x in v["raw"]))
        compare(read(), v, hz)
    bad = ["PRED,1,2,3", "PRED,1,2,0,0,5,6,7", "PRED,NaN,1,0,0,5,6",
           "PRED,1,2,0,0,5,inf","PRED,-80,1,1.1,0,1,1","PRED,-80,1,0,-1,2,3",
           "PRED,-80,1,,0,2,3", "RF,4294967296,-60,1,0,0,2,3","A"*160]
    for cmd in bad:
        send(cmd)
        d = read()
        require(d.get("valid") is False and d["error"] in
                ("invalid_features","invalid_frame","discarded_frame"), (cmd,d))
    s.write(b'PRED,1,2')
    require(read().get("error") == "frame_timeout", "partial frame")
    send(",0,0,3,4")
    require(read().get("error") == "discarded_frame", "discard")
    # RF tests are run on a fresh boot to cover initial warning and duplicate suppression.
    warning = None
    if args.rf:
        require(info['rf'] == 'unavailable', "reset board for a fresh RF sequence baseline")
        v = next(v for v in vs if v["scores"][2] >= .8)
        req = "RF,1042," + ",".join(format(x,".9g") for x in v["raw"])
        send(req)
        response = read()
        require(response["mode"] == "rf_test" and response["feature_sequence"] == 1042, response)
        compare(response,v,hz)
        warning = read()
        require(warning["event"] == "LINK_WARNING" and warning["feature_sequence"] == 1042
                and warning["predicted_state"] == response["state"]
                and warning["inference_us"] == response["inference_us"]
                and f32(warning["failure_risk_score"]) ==
                f32(response["degrading_score"])+f32(response["critical_score"]), warning)
        send(req)
        require(read().get("error") == "duplicate_or_old", "RF duplicate")
        send(req.replace("1042,", "1043,"))
        compare(read(), v, hz)
        require(read().get("error") == "rf_stale", "repeated warning or missing stale notice")
        send("INFO")
        require(read()["rf"] == "stale", "stale state")
    return dict(info=info, count=len(vs), exact_argmax=classes, differences=changed, benchmark=stages,
                interactive=pred, interactive_vectors=len(vs), malformed_rejected=len(bad),
                frame_timeout=True, warning_preview=warning, passed=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("port")
    parser.add_argument("--image", choices=("sram", "mcuboot"), required=True)
    parser.add_argument("--rf", action="store_true")
    parser.add_argument("--prefix", type=Path, required=True)
    a = parser.parse_args()
    with serial.Serial(a.port,115200,timeout=4,exclusive=True) as s, a.prefix.with_suffix(".log").open("wb") as log:
        s.reset_input_buffer()
        result = run(a, s, log)
    a.prefix.with_suffix(".json").write_text(json.dumps(result, indent=2)+"\n")
    print(json.dumps(result, indent=2))
