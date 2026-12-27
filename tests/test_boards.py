#!/usr/bin/env python3
"""A pretend board against the real server code: pairing, wrong keys, pictures, touches and updates. Run it directly."""
import asyncio
import hashlib
import hmac
import os
import struct
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "hapanel/app"))
import boards  # noqa: E402
import ha  # noqa: E402
import store  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import ec  # noqa: E402
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat  # noqa: E402

PORT = 47899
MAC, SHA = bytes.fromhex("aabbccddeeff"), bytes(32)


class Tab:
    def __init__(self):
        self.frame, self.light, self.news, self.closed, self.touches, self.shut = b"picture-1", 80, asyncio.Event(), asyncio.Event(), [], False
        self.news.set()

    async def touch(self, p):
        self.touches.append(p)

    async def close(self):
        self.shut = True


class Board:
    async def start(self):
        self.r, self.w = await asyncio.open_connection("127.0.0.1", PORT)
        hi = await self.r.readexactly(20)
        assert hi[:4] == b"HPN1"
        self.ns = hi[4:]
        return self

    def hello(self, kind, nonce, proof):
        self.w.write(struct.pack("<c6sB32s16s16s32s", kind, MAC, 1, SHA, b"1.0.0", nonce, proof))

    async def get(self):
        kind, n = struct.unpack("<c3xI", await asyncio.wait_for(self.r.readexactly(8), 5))
        return kind, await self.r.readexactly(n)

    async def until(self, wanted):
        while True:
            kind, body = await self.get()
            if kind == wanted:
                return body

    async def work(self, key):
        nb = os.urandom(16)
        self.hello(b"K", nb, hmac.new(key, b"b" + self.ns + nb, hashlib.sha256).digest())
        return nb


async def until(f):
    async with asyncio.timeout(3):
        while not f():
            await asyncio.sleep(0.01)


async def main(tmp):
    st, tabs = store.Store(Path(tmp) / "t.json"), []

    async def open_tab(i):
        tabs.append(Tab())
        return tabs[-1]
    b = boards.Boards(st, open_tab, tmp, lambda: "pt-BR")
    await b.start("127.0.0.1", PORT)

    # pairing: same code on both sides, and nothing is kept until somebody says yes
    async def ask(cheat=False):
        x = await Board().start()
        private = ec.generate_private_key(ec.SECP256R1())
        half = private.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint) + os.urandom(16)
        x.hello(b"P", bytes(16), hashlib.sha256(half + b"x" * cheat).digest())
        assert (await x.get()) == (b"G", b"\x01")
        server = await x.until(b"P")
        assert server[65:] == x.ns
        x.w.write(half)
        return x, *boards.pairing(private, server[:65], half[:65], x.ns, half[65:])
    x, *_ = await ask(cheat=True)
    assert await x.r.read() == b"" and not b.pending, "accepted a board that changed its half"
    x, _, _ = await ask()
    await until(lambda: b.pending)
    x.w.close()
    await until(lambda: not b.pending)
    assert not st.d["devices"]
    x, _, _ = await ask()
    await until(lambda: b.pending)
    p = b.pending[MAC.hex()]
    p["yes"].set()
    sign = await x.until(b"Y")
    key = bytes.fromhex(st.d["devices"][MAC.hex()]["key"])
    assert sign == hmac.new(key, b"ok", hashlib.sha256).digest()
    x.w.close()

    # both ends of the arithmetic agree
    one, two = ec.generate_private_key(ec.SECP256R1()), ec.generate_private_key(ec.SECP256R1())
    p1, p2 = (k.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint) for k in (one, two))
    code, k1 = boards.pairing(one, p2, p1, b"s" * 16, b"b" * 16)
    shared = two.exchange(ec.ECDH(), one.public_key())
    assert k1 == hashlib.sha256(b"key" + shared + b"s" * 16 + b"b" * 16).digest() and len(code) == 6

    # a wrong key gets nothing but "I do not know you"
    x = await Board().start()
    await x.work(bytes(32))
    assert [await x.get(), await x.get()] == [(b"G", b"\x01"), (b"U", b"")] and await x.r.read() == b"" and not tabs

    # the right key gets proof that the server has it too, then light and pictures
    x = await Board().start()
    nb = await x.work(key)
    assert await x.until(b"S") == hmac.new(key, b"s" + x.ns + nb, hashlib.sha256).digest()
    assert await x.until(b"L") == bytes([80]) and await x.until(b"J") == b"picture-1"
    x.w.write(struct.pack("<cB4H", b"T", 2, 10, 20, 30, 40) + struct.pack("<cB4H", b"T", 0, 0, 0, 0, 0))
    await until(lambda: len(tabs[0].touches) == 2)
    assert tabs[0].touches == [[(10, 20), (30, 40)], []]
    # it never gets ahead of the board: two on the way, then the newest once one is shown
    for n in range(2, 6):
        tabs[0].frame = f"picture-{n}".encode()
        tabs[0].news.set()
        await asyncio.sleep(0.02)
    assert await x.until(b"J") == b"picture-2"
    x.w.write(b"A" + bytes(9))
    assert await x.until(b"J") == b"picture-5"

    # the same board coming back takes the place of the old connection
    y = await Board().start()
    await y.work(key)
    await y.until(b"J")
    await until(lambda: tabs[0].shut)
    assert list(b.online) == [MAC.hex()]
    y.w.close()
    await until(lambda: not b.online)

    # an update goes out signed, once: a board that went back to the old firmware is left alone
    image = bytes(32) + bytes.fromhex("3254cdab") + bytes(140) + b"n" * 32 + bytes(500)
    (Path(tmp) / "guition-4848s040.bin").write_bytes(image)
    x = await Board().start()
    await x.work(key)
    f = await x.until(b"F")
    assert f == hmac.new(key, image, hashlib.sha256).digest() + image
    x.w.close()
    x = await Board().start()
    await x.work(key)
    await x.until(b"J")
    x.w.close()

    # what the settings page sends is checked
    assert store.clean_screens([{"type": "dashboard", "path": "a/b", "zoom": 999, "junk": 1}]) == [{"type": "dashboard", "path": "/a/b", "zoom": 200}]
    for bad in ([], [{"type": "nope"}]):
        try:
            store.clean_screens(bad)
        except ValueError:
            continue
        raise AssertionError(bad)
    turns = {90: 90, 270: 270, 45: 0, "90": 0, None: 0}
    assert {t: store.clean_display({"turn": t})["turn"] for t in turns} == turns
    h = ha.house([{"area_id": "k", "name": "Kitchen"}], [{"entity_id": "light.a", "device_id": "d"}, {"entity_id": "sensor.b", "entity_category": "diagnostic"}, {"entity_id": "light.c", "hidden_by": "user"}],
                 [{"id": "d", "area_id": "k"}], [{"entity_id": e, "attributes": {}, "state": "on"} for e in ("light.a", "sensor.b", "light.c", "zone.home")])
    assert [(e["id"], e["area"]) for e in h["entities"]] == [("light.a", "k")]
    print("ok")


with tempfile.TemporaryDirectory() as d:
    asyncio.run(asyncio.wait_for(main(d), 40))
