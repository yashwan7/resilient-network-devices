# RELINK V2 on FRDM-MCXN236

This firmware runs the RELINK V2 INT8 model on the FRDM-MCXN236. It accepts six measured RF features, performs preprocessing and inference, and reports class, scores and inference timing. The model is advisory; heartbeat/outage detection and packet recovery remain independent.

The application uses the existing MCUboot layout and signed-image path. It keeps USB debug on LPUART4 and uses LPUART2 on P4_3/P4_2 for the Field ESP32 link. See [UART protocol and wiring](docs/UART_PROTOCOL.md).

- [Build and host validation](docs/BUILD.md)
- [Safe flashing notes](docs/FLASH.md)
- [Validation summary](docs/VALIDATION.md)

The model data and test vectors are source files. Local SDK dependencies, generated binaries, board dumps, captures and raw recovery backups are not included.
