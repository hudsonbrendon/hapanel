# How the board and the app talk

Everything is on port **47800**. The board starts every conversation. Numbers are little-endian unless noted.

**Finding the app.** The board broadcasts the UDP packet `HPN?`; the app answers `HPN!`. That answer proves nothing: trust comes from the key.

**Opening.** The board connects over TCP. The app sends `HPN1` and 16 random bytes (`ns`). The board answers with 104 bytes:

| Bytes | What |
| --- | --- |
| 1 | `K` (I have a key) or `P` (I want to pair) |
| 6 | MAC address |
| 1 | board model (1 = Guition ESP32-S3-4848S040) |
| 32 | SHA-256 of the running firmware (`app_elf_sha256`) |
| 16 | firmware version, zero padded |
| 16 | 16 random bytes (`nb`); zeros when pairing |
| 32 | `K`: HMAC-SHA256(key, "b" + ns + nb). `P`: SHA-256(board's public key + nb) |

After that, the app sends messages with an 8-byte header (type, three zeros, 32-bit length), and the board sends messages of exactly 10 bytes.

**App to board**

| Type | Body |
| --- | --- |
| `G` | one byte, language of the board's own screens: 0 English, 1 Portuguese |
| `S` | HMAC(key, "s" + ns + nb): the app has the key too. The board obeys nothing before this |
| `U` | empty: this board is not paired here |
| `J` | a 480×480 baseline JPEG |
| `L` | one byte, backlight from 0 to 100 |
| `V` | empty, sent every 2 seconds when there is nothing else |
| `F` | HMAC(key, image) and a firmware image. The board restarts into it and goes back by itself if it never reaches the first picture |
| `P` | pairing: the app's public key (65 bytes, uncompressed P-256) and `ns` |
| `Y` | pairing accepted: HMAC(key, "ok") |

**Board to app**

| Type | Body |
| --- | --- |
| `A` | nine zeros: a picture is on show. The app keeps two on the way at most |
| `T` | number of fingers (one byte) and x, y of two of them, 16 bits each |

**Pairing.** The board commits to its public key and `nb` before it sees the app's key, then reveals them (81 bytes). Both sides compute

- `key` = SHA-256("key" + ECDH secret + ns + nb)
- code = first 4 bytes, big-endian, of SHA-256("code" + app's key + board's key + ns + nb), modulo 1 000 000

and show the code. Somebody in the middle would need both codes to match with one guess in a million. The key is only kept after a person presses “Yes, add it”.

The conversation is authenticated, not encrypted: someone already inside your network who can capture its traffic can see the pictures going to the board. Put the board on a network you trust.
