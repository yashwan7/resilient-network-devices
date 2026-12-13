"""Check only the silicon mux and SDK connector labels. No pin writes."""
from pathlib import Path
import re
from verify_model import require

board = Path.home()/"mcuxpresso/SDK_MCXN236/boards/frdmmcxn236"
pins = (Path.home()/".nxp/mcu_data_25.06/processors/MCXN236/ksdk2_0/MCXN236VDF/signal_configuration.xml").read_text()
sdk = (board/"el2go_examples/el2go_import_blob/el2go_import_blob_ns/pin_mux.c").read_text()
debug = (board/"demo_apps/hello_world/pin_mux.c").read_text()
active = set(re.findall(r"PORT_SetPinConfig\(PORT(\d+), (\d+)U",debug))
ports = {}
for role, pad, fc, signal, connector in [
    ("VCOM","1_8",4,0,"J9[12]"), ("VCOM","1_9",4,1,"J9[11]"),
    ("ESP32 UART","4_3",2,3,"J5[3]"), ("ESP32 UART","4_2",2,2,"J5[4]")]:
    port,bit = pad.split("_")
    require(((port,bit) in active) == (role == "VCOM"), "active pin collision")
    require(ports.setdefault(fc,role)==role, "Flexcomm collision")
    pin = pins.split('<pin name="PIO'+pad+'/')[1].split("</pin>")[0]
    part = pin.split(f'signal="LPFLEXCOMM_P{signal}" peripheral="LP_FLEXCOMM{fc}"')[1]
    pattern = f'assign register="PORT{port}_PCR{bit}" bit_field="MUX" bit_field_mask="0xF00" bit_field_value="0x2"'
    require(pattern in part[:1200], "ALT2")
    require(f"FC{fc}_P{signal}" in pin.split('"')[0], "pad signal")
    require(any("PIO"+pad+"/" in line and connector in line for line in sdk.splitlines()),connector)
    print(role, "P"+pad, "ALT2", f"FC{fc}_P{signal}",connector)
print("LPUART2 Field route is P4_3 RX and P4_2 TX on J5. USB VCOM remains on LPUART4.")
