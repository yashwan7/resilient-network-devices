# Field restart recovery

Field sequence reservations are stored in NVS using `SequenceAllocator.h`; sequence values continue above the reserved high-water range after a Field reboot. The UNO Q collector stores its accepted sequence/session checkpoint in SQLite and does not clear that checkpoint on service restart. Authenticated ESP-NOW reauthentication is expected to run automatically after link loss.

The NXP input parser keeps its own sequence baseline while NXP remains powered. The Field's persistent sequence allocator prevents a Field-only reboot from reusing old sequence numbers and avoids requiring an NXP reset.

`tests/verify_field_restart.py` from the development workspace toggles Field reset and restarts the service. It is intentionally not included in this public source release because it operates attached hardware and assumes a specific USB bridge and production database. Perform a physical restart test only after checking the target adapter, live traffic and database backup. The source release makes no new claim that a restart or backlog-recovery test passed.
