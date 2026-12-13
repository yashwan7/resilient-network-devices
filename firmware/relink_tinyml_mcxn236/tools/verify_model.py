"""Fail closed before copying, generating reference data or building."""
import hashlib
import json
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TRAIN = Path(os.environ.get("RELINK_TRAIN", Path.home() / "relink/tinyml"))
OUT = TRAIN / "out_v2"
SHA = "446c53c3f9431b90c37b0b9d5d83705aaf09ec29be93a29907a94222b6a1ca04"
LABELS = ["HEALTHY", "DEGRADING", "CRITICAL"]
FEATURES = ["rssi_dbm", "rssi_std_db", "per", "retry_rate", "rtt_ms", "jitter_ms"]


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def verify_bytes():
    b = (OUT / "model_int8.tflite").read_bytes()
    require(len(b) == 4600 and hashlib.sha256(b).hexdigest() == SHA, "unexpected model SHA/size")
    for d in [OUT, TRAIN / "out_v2_backup"]:
        require((d / "model_int8.tflite").read_bytes() == b, "backup mismatch")
        src = (d / "model_data.cc").read_text()
        data = bytes.fromhex("".join(re.findall(r"0x([a-fA-F0-9]{2})", src)))
        require(b == data and "g_model_len = 4600;" in src, str(d) + " array mismatch")
    src = (ROOT / "source/relink_model_data.cc").read_bytes()
    require(src == b'#include "relink_model_data.h"\n' + (OUT / "model_data.cc").read_bytes(),
            "firmware array source differs")
    return b


def load():
    import numpy as np
    import tensorflow as tf
    from tensorflow.lite.python import schema_py_generated as fb
    b = verify_bytes()
    m = fb.Model.GetRootAsModel(b, 0)
    require(m.Version() == 3 and m.SubgraphsLength() == 1, "schema or graph count")
    g = m.Subgraphs(0)
    codes = [m.OperatorCodes(g.Operators(i).OpcodeIndex()) for i in range(g.OperatorsLength())]
    ops = [(c.BuiltinCode(), c.Version()) for c in codes]
    require(ops == [(fb.BuiltinOperator.FULLY_CONNECTED, 4)] * 3 +
            [(fb.BuiltinOperator.SOFTMAX, 2)], "unexpected operators")
    it = tf.lite.Interpreter(model_content=b)
    it.allocate_tensors()
    x, = it.get_input_details()
    y, = it.get_output_details()
    for t, n in ((x, 6), (y, 3)):
        require(t["dtype"] == np.int8 and t["shape"].tolist() == [1, n], "tensor type/shape")
    scaler = json.loads((OUT / "scaler.json").read_text())
    require(scaler["features"] == FEATURES and json.loads((OUT / "labels.json").read_text()) == LABELS,
            "labels or feature order")
    require(x["quantization"] == (scaler["input_scale"], scaler["input_zero_point"])
            == (0.04130634292960167, -36), "input quantization")
    require(y["quantization"] == (1 / 256, -128), "output quantization")
    print("Verified", SHA, len(b), "bytes, schema", m.Version(), "operators", ops,
          "input", x["quantization"], "output", y["quantization"], "TensorFlow", tf.__version__)
    return it, x, y, scaler


if __name__ == "__main__":
    load()
