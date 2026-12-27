"""The boards' side: discovery (UDP), pairing, pictures out and touches in (TCP). The protocol is in docs/protocol.md."""
import asyncio
import hashlib
import hmac
import logging
import secrets
import socket
import struct
import time
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

log = logging.getLogger("telinha.boards")
PORT = 47800
HELLO = 104
IN_FLIGHT = 2       # pictures on their way before waiting for the board
MODELS = {1: "guition-4848s040"}
LANGS = {"pt": 1}


def packet(kind, body=b""):
    return struct.pack("<c3xI", kind, len(body)) + body


def mac(key, *parts):
    return hmac.new(key, b"".join(parts), hashlib.sha256).digest()


def fingers(m):
    """10 bytes from the board: 'T', how many fingers, x and y of two."""
    _, n, *xy = struct.unpack("<cB4H", m)
    return [(xy[i * 2], xy[i * 2 + 1]) for i in range(min(n, 2))]


def pairing(private, theirs, ours, ns, nb):
    """(six-digit code both sides show, key)."""
    shared = private.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), theirs))
    n = int.from_bytes(hashlib.sha256(b"code" + ours + theirs + ns + nb).digest()[:4], "big") % 1_000_000
    return f"{n:06d}", hashlib.sha256(b"key" + shared + ns + nb).digest()


def newer_firmware(folder, model, running):
    """The bundled firmware for this board, unless it is the one already running."""
    f = Path(folder) / f"{MODELS.get(model, '')}.bin"
    if not f.exists():
        return None
    b = f.read_bytes()
    # ESP image: 24 + 8 bytes of headers, then esp_app_desc_t with the program's sha256 at +144
    return None if b[32:36] != bytes.fromhex("3254cdab") or b[176:208] == running else b


class Beacon(asyncio.DatagramProtocol):
    def connection_made(self, t):
        self.t = t

    def datagram_received(self, d, addr):
        if d == b"TLN?":
            self.t.sendto(b"TLN!", addr)


class Boards:
    def __init__(self, store, open_tab, firmware, language):
        self.store, self.open_tab, self.firmware, self.language = store, open_tab, firmware, language
        self.online, self.pending, self.port = {}, {}, PORT

    async def start(self, host="0.0.0.0", port=PORT):
        await asyncio.get_running_loop().create_datagram_endpoint(Beacon, local_addr=(host, port))
        self.server = await asyncio.start_server(self.serve, host, port)

    async def serve(self, r, w):
        ip = w.get_extra_info("peername")[0]
        try:
            w.get_extra_info("socket").setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            ns = secrets.token_bytes(16)
            w.write(b"TLN1" + ns)
            hello = await asyncio.wait_for(r.readexactly(HELLO), 8)
            kind, i, model, sha, version, nb, proof = struct.unpack("<c6sB32s16s16s32s", hello)
            i, version = i.hex(), version.rstrip(b"\0").decode("ascii", "replace")
            w.write(packet(b"G", bytes([LANGS.get(self.language()[:2], 0)])))
            if kind == b"P":
                await self.pair(r, w, i, ip, ns, proof)
            elif kind == b"K":
                d = self.store.d["devices"].get(i)
                if not d or not hmac.compare_digest(proof, mac(bytes.fromhex(d["key"]), b"b", ns, nb)):
                    log.warning("%s (%s) is not paired here", i, ip)
                    w.write(packet(b"U"))
                    await w.drain()
                    return
                key = bytes.fromhex(d["key"])
                w.write(packet(b"S", mac(key, b"s", ns, nb)))
                if not await self.update(r, w, d, key, model, sha):
                    await self.run(r, w, i, ip, version)
        except (OSError, asyncio.IncompleteReadError, asyncio.TimeoutError, ValueError):
            pass
        finally:
            w.close()

    async def pair(self, r, w, i, ip, ns, commit):
        private = ec.generate_private_key(ec.SECP256R1())
        ours = private.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
        w.write(packet(b"P", ours + ns))
        reply = await asyncio.wait_for(r.readexactly(81), 15)
        if not hmac.compare_digest(hashlib.sha256(reply).digest(), commit):
            return
        code, key = pairing(private, reply[:65], ours, ns, reply[65:])
        me = self.pending[i] = {"code": code, "ip": ip, "yes": asyncio.Event(), "since": time.time()}
        log.info("%s wants to pair, code %s", i, code)
        gone = asyncio.create_task(r.read(1))
        yes = asyncio.create_task(me["yes"].wait())
        try:
            while not gone.done() and not yes.done():
                w.write(packet(b"V"))
                await w.drain()
                await asyncio.wait({gone, yes}, timeout=2, return_when=asyncio.FIRST_COMPLETED)
            if yes.done() and not gone.done():
                self.store.add(i, key)
                w.write(packet(b"Y", mac(key, b"ok")))
                await w.drain()
                await asyncio.wait({gone}, timeout=5)
                log.info("%s paired", i)
        finally:
            yes.cancel()
            gone.cancel()
            if self.pending.get(i) is me:
                del self.pending[i]

    async def update(self, r, w, d, key, model, sha):
        new = newer_firmware(self.firmware, model, sha)
        if not new:
            return False
        s = hashlib.sha256(new).hexdigest()
        if d.get("tried") == s:         # it went back to the old one on its own: do not insist
            return False
        d["tried"] = s
        self.store.save()
        log.info("updating the board")
        w.write(packet(b"F", mac(key, new) + new))
        await w.drain()
        await asyncio.wait_for(r.read(1), 120)
        return True

    async def run(self, r, w, i, ip, version):
        me = asyncio.current_task()
        if old := self.online.get(i):
            old["task"].cancel()
        self.online[i] = info = {"task": me, "ip": ip, "version": version, "since": time.time(), "tab": None}
        log.info("%s online (%s, firmware %s)", i, ip, version)
        tab = sender = watcher = None
        try:
            tab = info["tab"] = await self.open_tab(i)
            room = asyncio.Semaphore(IN_FLIGHT)
            sender = asyncio.create_task(self.pictures(w, tab, room))
            watcher = asyncio.create_task(tab.closed.wait())
            watcher.add_done_callback(lambda t: t.cancelled() or w.close())     # browser gone: the board comes back in a second
            while True:
                m = await r.readexactly(10)
                if m[:1] == b"A":
                    room.release()
                elif m[:1] == b"T":
                    await tab.touch(fingers(m))
        finally:
            for t in (sender, watcher):
                if t:
                    t.cancel()
            if self.online.get(i) is info:
                del self.online[i]
                log.info("%s offline", i)
            if tab:
                await tab.close()

    async def pictures(self, w, tab, room):
        light = None
        while True:
            try:
                await asyncio.wait_for(tab.news.wait(), 2)
            except asyncio.TimeoutError:
                w.write(packet(b"V"))
            tab.news.clear()
            if tab.light != light:
                light = tab.light
                w.write(packet(b"L", bytes([light])))
            if tab.frame:
                await room.acquire()        # always the newest picture by the time there is room
                f, tab.frame = tab.frame, None
                w.write(packet(b"J", f))
            await w.drain()

    def drop(self, i):
        if o := self.online.get(i):
            o["task"].cancel()
