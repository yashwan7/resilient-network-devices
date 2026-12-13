"""Prepare a compact signed single-slot image for this development board. No device I/O."""
from pathlib import Path
import hashlib
import os
import struct
import subprocess
import sys
from cryptography.hazmat.primitives.serialization import load_pem_public_key, Encoding, PublicFormat
from verify_model import ROOT, require, verify_bytes

sdk = Path(os.environ.get("MCUX_SDK_ROOT", Path.home()/"mcuxpresso/SDK_MCXN236"))
boot = sdk/"middleware/mcuboot_opensource"
tool = boot/"scripts/imgtool.py"
keys = boot/"boot/nxp_mcux_sdk/keys"
pub = keys/"sign-ecdsa-p256-pub.pem"
dev = keys/"sign-ecdsa-p256-priv.pem"
key_digest = "737072a311c92944a82b2db78e4a5fd487d86122c1ca19560a8e21b3d7491653"
raw = ROOT/"build/mcuboot.raw.bin"
signed = ROOT/"artifacts/relink-v2.signed.bin"
candidate = ROOT/"build/candidate.bin"
slot_image = ROOT/"build/candidate-slot.bin"


def imgtool(*args):
    subprocess.run([sys.executable, tool, *args], check=True)


def verify(path):
    key = load_pem_public_key(pub.read_bytes()).public_bytes(Encoding.DER, PublicFormat.SubjectPublicKeyInfo)
    require(hashlib.sha256(key).hexdigest() == key_digest, "unexpected development key")
    data = path.read_bytes()
    magic, load, header, protected, n, flags = struct.unpack_from("<IIHHII", data)
    require((magic, load, header, protected, n, flags) == (0x96f3b83d,0,0x400,0,raw.stat().st_size,0),
            "wrong MCUboot header or flags")
    require(data[header:header+n] == raw.read_bytes() and data.count(verify_bytes())==1, "payload mismatch")
    tlv, size = struct.unpack_from("<HH", data, header+n)
    end = header+n+size
    require(tlv == 0x6907 and end <= len(data) <= 0x18000 and len(data)%512 == 0 and
            data[end:] == b"\xff"*(len(data)-end), "signature block or application boundary")
    require(bytes.fromhex(key_digest) in data[header+n:end], "unexpected signing key hash")
    imgtool("verify","-k",pub,path)
    print("body",n,"signed through TLVs",end,"page aligned",len(data),"SHA256",hashlib.sha256(data).hexdigest())


if __name__ == "__main__":
    if sys.argv[1:] == ["--verify"]:
        verify(candidate)
        verify(slot_image)
    elif len(sys.argv) == 1:
        imgtool("sign","--key",dev,"--header-size","0x400","--align","16","--slot-size","0x100000",
                "--max-sectors","128","--version","2.0.0","--pad-header",raw,candidate)
        data = candidate.read_bytes()
        candidate.write_bytes(data + b"\xff"*(-len(data)%512))
        verify(candidate)
        data = candidate.read_bytes()
        require(len(data) <= 0x18000, "signed application exceeds the single application slot")
        slot_image.write_bytes(data + b"\xff"*(0x18000-len(data)))
        verify(slot_image)
        print("New candidate only. Archived hardware image unchanged.",candidate)
        print("Slot-bounded programming image",slot_image)
    else:
        raise SystemExit("usage: sign_image.py [--verify]")
