"""Read the exact official Godot 4.8 release template, verifying SHA-256 even from cache."""

import hashlib
import struct
import subprocess
import zlib

from tools.project import DEPENDENCIES, TEMPLATES

URL = DEPENDENCIES["godot"]["templates_url"]
ENTRIES = {
    "windows_release_x86_64.exe": (
        1313683665,
        37350836,
        "582330ed96d4981bc408e6db5cf2c46033c5e46c43254f229a6ab1ee1711f9eb",
    ),
    "linux_release.x86_64": (
        818517690,
        30271306,
        "b82e14a8372e07ac58abf333459175bbe2c156e2c66258390dcc7adb4900a535",
    ),
    "android_release.apk": (
        120123576,
        102062471,
        "6318a9e7dc145a42da13f5223402efc3012dac2bafab33844ffcf4b876e34e48",
    ),
    "web_nothreads_release.zip": (
        1123487494,
        9688851,
        "db4f4b1b66353f7e33e0f190dc2e608e50970a1995e8ad9628e8d2852e57105a",
    ),
}


def template(name):
    path = TEMPLATES / name
    start, size, sha = ENTRIES[name]
    if not path.exists():
        path.parent.mkdir(exist_ok=True, parents=True)
        data = subprocess.check_output(
            [
                "curl.exe",
                "-fsSL",
                "--retry",
                "2",
                "--max-filesize",
                str(size + 600),
                "-r",
                f"{start}-{start + size + 511}",
                URL,
            ]
        )
        if data[:4] != b"PK\x03\x04":
            raise ValueError("Unexpected template archive")
        offset = 30 + sum(struct.unpack_from("<HH", data, 26))
        body = zlib.decompress(data[offset : offset + size], -15)
        if hashlib.sha256(body).hexdigest() != sha:
            raise ValueError("Unexpected template " + name)
        path.write_bytes(body)
    if hashlib.sha256(path.read_bytes()).hexdigest() != sha:
        raise ValueError("Unexpected cached template " + name)
    return path
