# Safe flashing notes

This project preserves the existing MCUboot security configuration and application layout. The repository contains source and reproducible build instructions; it intentionally does not contain a signed release binary, raw board dump, private recovery image or local probe configuration.

Before any programming operation, independently identify the FRDM-MCXN236 and its probe, confirm the image is signed by a key trusted by the installed bootloader, and make a verified backup of only the regions needed for the planned update. Preserve MCUboot, configuration and unrelated flash regions. Never use a full-chip erase as a recovery shortcut.

Build the application using [BUILD.md](BUILD.md), verify its signature and slot bounds, and review the exact programmer offsets and erase sectors for the installed MCUboot layout. Read back and compare the written application and verify a normal boot before accepting the update. If the installed bootloader or signing trust is uncertain, stop and resolve that first. These notes are not a command to flash a connected board.
