"""HAPanel: draws touch panels for ESP32 boards from Home Assistant.

Two web servers: one on 127.0.0.1 that only the headless browser uses (the panel page, and Home Assistant itself behind the same
address so dashboards can live inside the page), and the settings page, which Supervisor's ingress opens for the user.
"""
import asyncio
import base64
import hmac
import json
import logging
import os
import signal
from pathlib import Path

import aiohttp
from aiohttp import WSMsgType, web

import boards
import cdp
import ha
import store

HERE = Path(__file__).parent
INGRESS = "172.30.32.2"
log = logging.getLogger("hapanel")
HOP = {"connection", "keep-alive", "transfer-encoding", "upgrade", "content-encoding", "content-length", "x-frame-options", "content-security-policy"}


async def relay(a, b):
    async for m in a:
        if m.type == WSMsgType.TEXT:
            await b.send_str(m.data)
        elif m.type == WSMsgType.BINARY:
            await b.send_bytes(m.data)
    await b.close()


async def both_ways(a, b):
    t = {asyncio.create_task(relay(a, b)), asyncio.create_task(relay(b, a))}
    try:
        await asyncio.wait(t, return_when=asyncio.FIRST_COMPLETED)
    finally:
        for x in t:
            x.cancel()
        await b.close()
        await a.close()


class App:
    async def start(self):
        self.http = aiohttp.ClientSession(auto_decompress=False)
        self.ha = ha.HomeAssistant(self.http)
        self.store = store.Store(Path(os.environ.get("DATA", "/data")) / "hapanel.json")
        self.browser = cdp.Browser(self.http)
        self.secret, self.pages, self.info = store.secret(), {}, {}
        self.boards = boards.Boards(self.store, self.open_tab, os.environ.get("FIRMWARE", HERE / "firmware"), lambda: self.info.get("language", "en"))
        self.runners = []
        inner = web.Application()
        inner.router.add_get("/__hapanel/{secret}/ws/{device}", self.page_ws)
        inner.router.add_get("/__hapanel/{secret}/{file:.*}", self.page_file)
        inner.router.add_route("*", "/{path:.*}", self.proxy)
        self.inner_port = await self.listen(inner, "127.0.0.1", 0)
        ui = web.Application(middlewares=[self.guard], client_max_size=2 ** 20)
        ui.router.add_get("/", lambda r: web.FileResponse(HERE / "ui/index.html"))
        ui.router.add_static("/static", HERE / "ui")
        ui.router.add_static("/icons", HERE / "icons")
        ui.router.add_get("/api/state", self.api_state)
        ui.router.add_get("/api/house", self.api_house)
        ui.router.add_post("/api/pair/{device}", self.api_pair)
        ui.router.add_put("/api/device/{device}", self.api_save)
        ui.router.add_delete("/api/device/{device}", self.api_delete)
        ui.router.add_put("/api/token", self.api_token)
        ui.router.add_get("/api/preview/{device}", self.api_preview)
        self.ui_port = await self.listen(ui, "0.0.0.0", await self.ha.ingress_port() if self.ha.supervised else int(os.environ.get("UI_PORT", 8099)))
        await self.boards.start(port=int(os.environ.get("BOARD_PORT", boards.PORT)))
        log.info("ready: settings on port %d, boards on port %d", self.ui_port, int(os.environ.get("BOARD_PORT", boards.PORT)))

    async def listen(self, app, host, port):
        r = web.AppRunner(app, access_log=None, shutdown_timeout=1)
        await r.setup()
        s = web.TCPSite(r, host, port)
        await s.start()
        self.runners.append(r)
        return s._server.sockets[0].getsockname()[1]

    async def stop(self):
        for i in list(self.boards.online):
            self.boards.drop(i)
        for r in self.runners:
            await r.cleanup()
        await self.browser.stop()
        await self.http.close()

    # ---- for the headless browser ----
    async def refresh_info(self):
        c, = await self.ha.ask({"type": "get_config"})
        self.info = {"language": (c or {}).get("language", "en"), "timezone": (c or {}).get("time_zone"), "name": (c or {}).get("location_name", "Home")}

    async def open_tab(self, device, real=None):
        await self.refresh_info()
        real = real or device
        t = await self.browser.tab(480, 480, self.info["timezone"])
        self.pages[device] = {"tab": t, "device": real, "ws": None}
        turn = self.store.device(real)["display"].get("turn") if device == real else 0      # the preview is always upright
        page = f"turned.html#{device}/{turn}" if turn else f"index.html#{device}"
        await t.open(f"http://127.0.0.1:{self.inner_port}/__hapanel/{self.secret}/{page}")
        return t

    def known(self, r):
        if not hmac.compare_digest(r.match_info["secret"], self.secret):
            raise web.HTTPNotFound()

    async def page_file(self, r):
        self.known(r)
        f = r.match_info["file"]
        root = HERE / "icons" if f.startswith("icons/") else HERE / "panel"
        p = (root / f.removeprefix("icons/")).resolve()
        if root.resolve() not in p.parents or not p.is_file():
            raise web.HTTPNotFound()
        return web.FileResponse(p, headers={"Cache-Control": "no-cache"})

    def page_config(self, device):
        d = self.store.device(device)
        return {"type": "hapanel", "screens": d["screens"], "display": d["display"], "language": self.info["language"], "home": self.info["name"],
                "dashboard_token": self.store.d["dashboard_token"]}

    async def page_ws(self, r):
        """The panel page's line to Home Assistant, already signed in; its own messages start with hapanel."""
        self.known(r)
        page = self.pages.get(r.match_info["device"])
        if not page:
            raise web.HTTPNotFound()
        ws = web.WebSocketResponse(max_msg_size=0, heartbeat=30)
        await ws.prepare(r)
        try:
            up = await self.ha.connect()
        except (aiohttp.ClientError, OSError, PermissionError) as e:
            log.warning("Home Assistant: %s", e)
            await ws.close()
            return ws
        await ws.send_json(self.page_config(page["device"]))
        page["ws"] = ws
        back = asyncio.create_task(relay(up, ws))
        try:
            async for m in ws:
                if m.type != WSMsgType.TEXT:
                    continue
                if m.data.startswith('{"hapanel"'):
                    d = json.loads(m.data)
                    if d["hapanel"] == "light":
                        page["tab"].set_light(d["value"])
                    elif d["hapanel"] == "house":
                        await ws.send_json({"type": "hapanel_house", **ha.house(*await self.ha.ask(*ha.HOUSE))})
                else:
                    await up.send_str(m.data)
        finally:
            back.cancel()
            await up.close()
        return ws

    async def proxy(self, r):
        """Home Assistant's own pages. They sign in by themselves; nothing here is added to the request."""
        url = await self.ha.core_url() + r.raw_path
        headers = {k: v for k, v in r.headers.items() if k.lower() not in HOP | {"host", "origin", "referer", "sec-websocket-key", "sec-websocket-version", "sec-websocket-extensions"}}
        try:
            if r.headers.get("Upgrade", "").lower() == "websocket":
                up = await self.http.ws_connect(url, max_msg_size=0, ssl=False)
                ws = web.WebSocketResponse(max_msg_size=0)
                await ws.prepare(r)
                await both_ways(ws, up)
                return ws
            async with self.http.request(r.method, url, headers=headers, data=await r.read() or None, allow_redirects=False, ssl=False) as up:
                out = web.StreamResponse(status=up.status)
                for k, v in up.headers.items():
                    if k.lower() not in HOP - {"content-encoding"}:
                        out.headers.add(k, v)
                await out.prepare(r)
                async for c in up.content.iter_chunked(65536):
                    await out.write(c)
                await out.write_eof()
                return out
        except (aiohttp.ClientError, OSError) as e:
            if isinstance(e, ConnectionResetError):
                raise
            raise web.HTTPBadGateway(text="Home Assistant is not answering") from e

    # ---- settings page ----
    @web.middleware
    async def guard(self, r, handler):
        if self.ha.supervised:
            if r.remote != INGRESS:         # only through Home Assistant, which has already checked who it is
                raise web.HTTPForbidden()
        else:
            want = "Basic " + base64.b64encode(f"hapanel:{os.environ['UI_PASSWORD']}".encode()).decode()
            if not hmac.compare_digest(r.headers.get("Authorization", "").encode(), want.encode()):
                raise web.HTTPUnauthorized(headers={"WWW-Authenticate": 'Basic realm="HAPanel"'})
            if r.method != "GET" or "Upgrade" in r.headers:
                o = r.headers.get("Origin", "")
                if o.split("//")[-1] != r.host:         # another site using the browser's saved password
                    raise web.HTTPForbidden()
        return await handler(r)

    async def api_state(self, r):
        d = self.store.d
        on = self.boards.online
        return web.json_response({
            "devices": [{"id": i, "name": x["name"], "screens": x["screens"], "display": x["display"], "online": i in on,
                         "ip": on[i]["ip"] if i in on else None, "version": on[i]["version"] if i in on else None} for i, x in d["devices"].items()],
            "preview": {k: d["preview"][k] for k in ("screens", "display")},
            "pending": [{"id": i, "code": p["code"], "ip": p["ip"]} for i, p in self.boards.pending.items()],
            "dashboards_ok": bool(d["dashboard_token"]), "supervised": self.ha.supervised})

    async def api_house(self, r):
        *h, boards_, c = await self.ha.ask(*ha.HOUSE, {"type": "lovelace/dashboards/list"}, {"type": "get_config"})
        paths = [{"path": "/lovelace", "name": "Overview"}]
        for b in boards_ or []:
            paths.append({"path": "/" + b["url_path"], "name": b["title"]})
        views = await self.ha.ask(*[{"type": "lovelace/config", "url_path": None if p["path"] == "/lovelace" else p["path"][1:]} for p in paths])
        out = []
        for p, v in zip(paths, views):
            out.append(p)
            vs = (v or {}).get("views") or []
            if len(vs) > 1:
                out += [{"path": f"{p['path']}/{x.get('path') or n}", "name": f"{p['name']} › {x.get('title') or n + 1}"} for n, x in enumerate(vs)]
        self.info["language"] = (c or {}).get("language", "en")
        return web.json_response({**ha.house(*h), "dashboards": out, "language": self.info["language"]})

    async def api_pair(self, r):
        p = self.boards.pending.get(r.match_info["device"])
        if not p or (await r.json()).get("code") != p["code"]:
            raise web.HTTPNotFound()
        p["yes"].set()
        return web.json_response({})

    async def api_save(self, r):
        i = r.match_info["device"]
        d, new = self.store.device(i), await r.json()
        if d is None:
            raise web.HTTPNotFound()
        turn = d["display"].get("turn", 0)
        try:
            if "name" in new:
                d["name"] = str(new["name"]).strip()[:40] or d["name"]
            if "screens" in new:
                d["screens"] = store.clean_screens(new["screens"])
            if "display" in new:
                d["display"] = store.clean_display(new["display"])
        except (ValueError, TypeError, AttributeError) as e:
            raise web.HTTPBadRequest(text=str(e)) from e
        self.store.save()
        if i != "preview" and d["display"].get("turn", 0) != turn:
            self.boards.drop(i)         # it comes back in a second, turned
        await self.push(i)
        return web.json_response({})

    async def push(self, only=None):
        for p in list(self.pages.values()):
            if p["ws"] and not p["ws"].closed and only in (None, p["device"]) and self.store.device(p["device"]):
                await p["ws"].send_json(self.page_config(p["device"]))

    async def api_delete(self, r):
        i = r.match_info["device"]
        if self.store.d["devices"].pop(i, None):
            self.store.save()
            self.boards.drop(i)
        return web.json_response({})

    async def api_token(self, r):
        """The token dashboards sign in with. It is checked here and never sent back."""
        t = str((await r.json()).get("token", "")).strip()
        if t:
            async with self.http.get(await self.ha.core_url() + "/api/", headers={"Authorization": f"Bearer {t}"}, ssl=False) as a:
                if a.status != 200:
                    raise web.HTTPBadRequest(text="Home Assistant refused this token")
        self.store.d["dashboard_token"] = t
        self.store.save()
        await self.push()
        return web.json_response({})

    async def api_preview(self, r):
        """The same tab a board would get, drawn in the settings page."""
        i = r.match_info["device"]
        if self.store.device(i) is None:
            raise web.HTTPNotFound()
        ws = web.WebSocketResponse(heartbeat=20)
        await ws.prepare(r)
        name = "preview-" + os.urandom(6).hex()
        tab = await self.open_tab(name, i)

        async def pictures():
            while not ws.closed:
                await tab.news.wait()
                tab.news.clear()
                if tab.frame:
                    f, tab.frame = tab.frame, None
                    await ws.send_bytes(f)
        t = asyncio.create_task(pictures())
        try:
            async for m in ws:
                if m.type == WSMsgType.TEXT:
                    p = json.loads(m.data)
                    await tab.touch([(max(0, min(479, int(x))), max(0, min(479, int(y)))) for x, y in p[:2]])
        finally:
            t.cancel()
            self.pages.pop(name, None)
            await tab.close()
        return ws


async def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    if "SUPERVISOR_TOKEN" not in os.environ and not all(os.environ.get(k) for k in ("HA_URL", "HA_TOKEN", "UI_PASSWORD")):
        raise SystemExit("Set HA_URL, HA_TOKEN and UI_PASSWORD (or install HAPanel as a Home Assistant app).")
    app, end = App(), asyncio.Event()
    for s in (signal.SIGTERM, signal.SIGINT):
        asyncio.get_running_loop().add_signal_handler(s, end.set)
    await app.start()
    await end.wait()
    await app.stop()


if __name__ == "__main__":
    asyncio.run(main())
