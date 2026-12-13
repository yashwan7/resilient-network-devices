"""Check target ELF segments, vectors, linked model and static memory limits."""
from pathlib import Path
import re
import struct
import subprocess
from verify_model import ROOT, verify_bytes, require

def check(image):
    model = verify_bytes()
    base = 0x20000000 if image == "sram" else 0x400
    prefix = ROOT / "build" / image
    binary = prefix.with_suffix(".raw.bin").read_bytes()
    elf = prefix.with_suffix(".elf")
    headers = subprocess.check_output(["arm-none-eabi-readelf", "-lW", elf], text=True)
    symbols = subprocess.check_output(["arm-none-eabi-nm", "-n", elf], text=True)
    sym = {r[2]: int(r[0],16) for s in symbols.splitlines() if len(r := s.split()) == 3}
    def memory(a, n):
        return 0x20000000 <= a <= a+n <= 0x20034000
    count = 0
    for line in headers.splitlines():
        row = line.split()
        if row and row[0] == "LOAD":
            count += 1
            va, pa, size, mem = [int(x,16) for x in row[2:6]]
            if image == "sram":
                require(memory(va,mem) and va == pa, line)
            else:
                require(not size or 0x400 <= pa <= pa+size <= 0x80000, line)
                require(memory(va,mem) or 0x400 <= va <= va+mem <= 0x80000, line)
    require(count and sym["g_pfnVectors"] == base, "vector base")
    sp, reset = struct.unpack_from("<II", binary)
    require(sp == sym["_vStackTop"] == 0x20038000 and reset == sym["ResetISR"]+1, "boot vectors")
    require(sym["end"] <= sym["_vStackBase"] == 0x20034000, "static RAM or stack")
    require(binary.count(model) == 1 and binary.index(model)+base == sym["g_model"]
            and sym["g_model"]%16 == 0, "linked model")
    require("arm_nn_vec_mat_mult_t_per_ch_s8" in sym and "arm_softmax_s8" in sym, "CMSIS-NN")
    print(image, "model", hex(sym["g_model"]), "file bytes", len(binary),
          "RAM through BSS", sym["end"] - 0x20000000, "stack", sp - sym["_vStackBase"])
    print(headers)
    return binary


if __name__ == "__main__":
    for kind in ("sram", "mcuboot"):
        check(kind)
