# Security and key provisioning

The ESP32 firmware uses two independent 256-bit secrets:

1. **ESP-NOW PSK** — authenticates the Field/Central nonce handshake, session traffic, heartbeats and ACKs.
2. **Delivery key** — authenticates Central's durable packet receipts. UNO Q verifies these after Field relays the receipt.

Never reuse one key for both purposes. Do not commit keys, paste them into logs, or publish ESP32 binaries built with real keys.

## Generate private files

From the repository root, run:

```sh
python3 tools/provision_relink_keys.py
```

The script uses the operating system CSPRNG and creates:

- `relink_shared/relink_secrets.h`
- `relink_shared/relink_delivery_secrets.h`
- `~/.config/relink/delivery.key` (override with `--delivery-key-file` if needed)

Files are created with mode 0600 and the script refuses to overwrite existing files. It never prints key values. The two ESP32 headers are ignored by Git. If keys already exist in a private build workspace, do not run the generator there.

The delivery key file contains 64 hexadecimal characters and a newline. Install that file on UNO Q through a separately verified secure channel, set `RELINK_DELIVERY_KEY_FILE` to its path for the service, and keep its mode at 0600. Do not put the key into a command line or service log.

## Build and deployment handling

Both ESP32 sketches need access to the private shared headers at compile time. The resulting binaries contain the secrets, so keep build output private and do not attach it to public issues or commits. Provision the same ESP-NOW PSK to Field and Central, and the same delivery key to Field, Central, and UNO Q. Keep the delivery key separate from the ESP-NOW PSK.

Key rotation requires coordinated provisioning across the affected nodes and service. The generation utility only creates local files; it does not upload keys, change device firmware, or modify UNO Q.
