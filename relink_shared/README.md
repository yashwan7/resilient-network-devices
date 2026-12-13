# Shared ESP32 authentication helpers

These headers contain only authentication logic. The two included secret headers are intentionally absent:

- `relink_secrets.h` defines `RELINK_PSK_HEX`.
- `relink_delivery_secrets.h` defines `RELINK_DELIVERY_KEY_HEX`.

Generate them locally with [the provisioning tool](../tools/provision_relink_keys.py). Never commit the generated files or key-bearing firmware binaries.
