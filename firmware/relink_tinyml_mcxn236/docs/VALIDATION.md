# Validation summary

Recorded validation for this firmware included host-side preprocessing/protocol tests, golden-vector comparison, model audit, and FRDM-MCXN236 serial inference checks. Local logs, board identifiers and flash backups are intentionally excluded from this source repository.

Reported checks:

- The feature audit covered 107,371 exported rows, including 1,645 one-ACK windows.
- The held-out model pipeline reproduced its 16,065-row confusion matrix. All 39 normalized vectors and signed inputs matched the C++ implementation; 255 adjacent INT8 halfway cases passed.
- On the board, all 39 TensorFlow Lite BUILTIN_REF output vectors matched. Across comparison with the Python output, 38 of 39 full vectors (116 of 117 bytes) matched exactly; the single one-step score difference did not change its predicted class.
- A repeated-reset serial run reported mean inference invocation time of 750.353 µs, p95 760.583 µs and maximum 762.667 µs. This was not a physical power-cycle test.

These checks validate model execution and the UART bench protocol. They do not claim end-to-end RF, ESP-NOW recovery or UNO Q delivery performance. Run the host suite with `./tests/run.sh`; run hardware checks only with the correct connected board and a verified image.
