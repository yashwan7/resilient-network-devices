"""Reconstruct the observed feature windows from the rounded packet trace."""
import numpy as np
import pandas as pd
from verify_model import TRAIN, FEATURES, require

p = pd.read_csv(TRAIN / 'datasets/packet_trace_SYNTHETIC.csv')
f = pd.read_csv(TRAIN / 'datasets/features_SYNTHETIC.csv')
keys = ['session_id', 'sequence_number']
require((p.groupby("session_id").timestamp_ms.diff().dropna() == 500).all(), "probe interval")
require(((p.packet_success == 0) == p.ack_rssi_dbm.isna()).all() and
        ((p.packet_success == 0) == p.ack_rtt_ms.isna()).all(), "unexpected ACK missingness")
r = p.groupby("session_id", sort=False).rolling(10, min_periods=1)
calc = pd.DataFrame({
    'rssi_dbm': r.ack_rssi_dbm.mean(), 'rssi_std_db': r.ack_rssi_dbm.std(ddof=0),
    'per': 1 - r.packet_success.mean(), 'retry_rate': r.retransmissions.mean(),
    'rtt_ms': r.ack_rtt_ms.mean(), 'jitter_ms': r.ack_rtt_ms.std(ddof=0)
}).droplevel(0)
mapped = p[keys].join(calc).set_index(keys).loc[f.set_index(keys).index]
errors = np.abs(f[FEATURES].values - mapped.values)
print("Rows", len(f), "max absolute errors (trace rounded to four places)", dict(zip(FEATURES, errors.max(0))))
require(np.all(errors < 0.00006), "feature reconstruction mismatch")
print("Single ACK windows", (f.per == .9).sum(), "zero ACK windows", (f.per == 1).sum())
