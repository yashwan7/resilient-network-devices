"""Generate deterministic, behavior-stratified fixtures from held-out synthetic sessions."""
import json
import numpy as np
import pandas as pd
from verify_model import FEATURES, LABELS, ROOT, TRAIN, OUT, load, require


def floats(v):
    return "{" + ",".join(float(x).hex() + "f" for x in v) + "}"


def ints(v):
    return "{" + ",".join(str(int(x)) for x in v) + "}"


def main():
    it, x, y, sc = load()
    data = pd.read_csv(TRAIN / "datasets/features_SYNTHETIC.csv")
    train = data[FEATURES].values.astype(np.float32)[np.flatnonzero(data.split == "train")]
    mean, std = [np.array(sc[k], np.float32) for k in ("mean", "std")]
    np.testing.assert_array_equal(mean, train.mean(axis=0))
    np.testing.assert_array_equal(std, train.std(axis=0))
    df = data[data.split == "test"].reset_index(drop=True)
    raw = df[FEATURES].values.astype(np.float32)
    norm = (raw - mean) / std
    scale, zp = x["quantization"]
    q = np.clip(np.round(norm / scale + zp), -128, 127).astype(np.int8)
    out = np.empty((len(q), 3), np.int8)
    for j, row in enumerate(q):
        it.set_tensor(x["index"], row.reshape(1, -1))
        it.invoke()
        out[j] = it.get_tensor(y["index"])[0]
    score = (out.astype(np.float32) - y["quantization"][1]) * y["quantization"][0]
    pred = out.argmax(axis=1)
    label = df.label.values
    cm = np.bincount(label * 3 + pred, minlength=9).reshape(3, 3)
    print("Held-out confusion matrix", cm.tolist(), "rows", len(df))
    metrics = json.loads((OUT / "metrics.json").read_text())
    require(cm.tolist() == metrics["confusion_matrix_int8"], "Python predictions differ from training")
    top = np.sort(out.astype(np.int16), axis=1)
    margin = top[:, -1] - top[:, -2]
    chosen = {}
    seen = set()

    def take(tag, mask, priority, count=4):
        for i in np.argsort(priority, kind="stable"):
            key = q[i].tobytes()
            if mask[i] and key not in seen:
                chosen[i] = tag
                seen.add(key)
                count -= 1
                if not count:
                    return
        require(False, "too few rows for " + tag)

    for c, name in enumerate(LABELS):
        take("correct_" + name, (pred == c) & (label == c), -margin)
        take("incorrect_" + name, (pred == c) & (label != c), -margin, 2)
    take("near_tie", margin > 0, margin)
    take("weak_non_failing", (label == 0) & (pred == 0), raw[:, 0])
    take("high_loss", pred != 0, -raw[:, 2])
    take("high_latency", pred != 0, -raw[:, 4])
    take("near_int8_limit", margin > 0, np.minimum(127-q.astype(int).max(axis=1), q.astype(int).min(1)+128))
    if np.any(margin == 0):
        take("tie", margin == 0, margin, 1)

    sample = np.array([-72, 3.5, .2, .3, 18, 7], np.float32)
    q0 = np.clip(np.round((sample - mean) / std / scale + zp), -128, 127).astype(np.int8)
    it.set_tensor(x["index"], q0.reshape(1,-1))
    it.invoke()
    example = dict(raw=sample.tolist(), input=q0.tolist(), output=it.get_tensor(y["index"])[0].tolist())
    (ROOT / "tests/interactive.json").write_text(json.dumps(example, indent=2)+"\n")

    vectors = []
    lines = ['#pragma once', '#include "relink_preprocessing.h"',
             'struct Golden { RelinkFeatures raw; float norm[6]; int8_t input[6], output[3];'
             ' float scores[3]; uint8_t prediction, label; };',
             'inline constexpr Golden kGolden[] = {']
    for i, tag in chosen.items():
        vectors.append(dict(reason=tag, session=df.session_id[i], sequence=int(df.sequence_number[i]),
                            raw=raw[i].tolist(), normalized=norm[i].tolist(), input=q[i].tolist(),
                            output=out[i].tolist(), scores=score[i].tolist(),
                            prediction=int(pred[i]), label=int(label[i]), label_name=df.label_name[i]))
        lines.append("  {" + ",".join([floats(raw[i]), floats(norm[i]), ints(q[i]), ints(out[i]),
                                       floats(score[i]), str(pred[i]), str(label[i])]) + "},")
    lines += ["};", "inline constexpr unsigned kCount = sizeof(kGolden)/sizeof(Golden);"]
    (ROOT / "source/relink_test_vectors.h").write_text("\n".join(lines) + "\n")
    (ROOT / "tests/golden.json").write_text(json.dumps(vectors, indent=2, allow_nan=False) + "\n")
    print(len(vectors), "unique vectors,", sum(v["prediction"] != v["label"] for v in vectors),
          "disagree with dataset labels")


if __name__ == "__main__":
    main()
