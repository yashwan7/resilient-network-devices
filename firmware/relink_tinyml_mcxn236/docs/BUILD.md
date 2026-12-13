# Build and host validation

Run commands from `firmware/relink_tinyml_mcxn236`. This CMake project builds the RELINK V2 model and protocol firmware; it does not train the model.

## Dependencies

- MCUXpresso SDK for MCXN236 (the source was built with NXP MCUXpresso SDK 26.06 LTS).
- Arm GNU Toolchain, CMake and Ninja.
- The pinned eIQ TensorFlow Lite Micro dependency. `tools/fetch_eiq.sh` fetches the pinned revision and verifies its archive digest.
- Python dependencies used by model/vector tooling: NumPy, pandas, TensorFlow Lite, pySerial and the SDK image tool when signing.

Set `MCUX_SDK_ROOT` to the MCXN236 SDK. Fetch eIQ, verify the model and run the host suite:

```sh
./tools/fetch_eiq.sh
python3 tools/verify_model.py
python3 tools/audit_features.py
./tests/run.sh
./build.sh
```

`build.sh` accepts CMake definitions such as `-DSDK=/path/to/SDK_MCXN236` and `-DTFLM=/path/to/pinned/eIQ`. The host test compiles the feature-preprocessing and protocol code with AddressSanitizer and UndefinedBehaviorSanitizer. `tools/check_mux.py` audits the FC2 UART mux and requires the matching MCUXpresso Config Tools pin database.

The flash build uses Cortex-M33 Thumb, hard-float, C++17 and link-time optimization. The static TFLM interpreter uses a 32 KiB arena and reserves 16 KiB of stack. Generated build outputs are ignored by Git; they are not programming artifacts.
