"""Just enough Chrome DevTools Protocol to run one tab per panel in a headless Chromium."""
import asyncio
import base64
import itertools
import logging
import os
import re
import shutil
import tempfile

import aiohttp

log = logging.getLogger("telinha.browser")
CANDIDATES = ("chromium", "chromium-browser", "google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")


class Browser:
    def __init__(self, http):
        self.http, self.ws, self.proc, self.dir = http, None, None, None
        self.ids, self.waiting, self.tabs = itertools.count(1), {}, {}
        self.lock = asyncio.Lock()

    async def start(self):
        exe = os.environ.get("CHROMIUM") or next(p for p in map(shutil.which, CANDIDATES) if p)
        self.dir = tempfile.mkdtemp(prefix="telinha-")
        args = [exe, "--headless=new", "--remote-debugging-port=0", f"--user-data-dir={self.dir}", "--no-first-run", "--no-default-browser-check",
                "--disable-dev-shm-usage", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--mute-audio",
                "--disable-features=Translate,MediaRouter,OptimizationHints", "--disable-background-timer-throttling",
                "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--hide-scrollbars", "--force-color-profile=srgb"]
        if os.geteuid() == 0:
            args.append("--no-sandbox")     # Chromium refuses to run as root with it; the container is the sandbox
        args += os.environ.get("CHROMIUM_FLAGS", "").split() + ["about:blank"]
        self.proc = await asyncio.create_subprocess_exec(*args, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
        async with asyncio.timeout(60):
            while not (m := re.search(rb"ws://\S+", await self.proc.stderr.readline())):
                if self.proc.returncode is not None:
                    raise RuntimeError("Chromium did not start")
        asyncio.create_task(self._drain())
        self.ws = await self.http.ws_connect(m[0].decode(), max_msg_size=0)
        asyncio.create_task(self._read())
        log.info("browser ready")

    async def _drain(self):
        while await self.proc.stderr.readline():
            pass

    async def _read(self):
        async for m in self.ws:
            d = m.json()
            if "id" in d:
                f = self.waiting.pop(d["id"], None)
                if f and not f.done():
                    f.set_exception(RuntimeError(d["error"]["message"])) if "error" in d else f.set_result(d["result"])
            elif t := self.tabs.get(d.get("sessionId")):
                t.on_event(d["method"], d["params"])
        for f in self.waiting.values():
            if not f.done():
                f.set_exception(ConnectionError("browser gone"))
        self.waiting.clear()
        for t in list(self.tabs.values()):
            t.closed.set()
        self.tabs.clear()
        self.ws = None
        log.warning("browser closed")

    async def send(self, method, params=None, session=None):
        if not self.ws:
            raise ConnectionError("browser gone")
        i = next(self.ids)
        self.waiting[i] = f = asyncio.get_running_loop().create_future()
        await self.ws.send_json({"id": i, "method": method, "params": params or {}, **({"sessionId": session} if session else {})})
        return await f

    async def tab(self, width, height, timezone=None):
        async with self.lock:
            if not self.ws:
                await self.start()
        ctx = (await self.send("Target.createBrowserContext"))["browserContextId"]
        target = (await self.send("Target.createTarget", {"url": "about:blank", "browserContextId": ctx, "width": width, "height": height}))["targetId"]
        s = (await self.send("Target.attachToTarget", {"targetId": target, "flatten": True}))["sessionId"]
        t = self.tabs[s] = Tab(self, s, ctx)
        await t.send("Page.enable")
        await t.send("Runtime.enable")
        await t.send("Emulation.setDeviceMetricsOverride", {"width": width, "height": height, "deviceScaleFactor": 1, "mobile": True})
        await t.send("Emulation.setTouchEmulationEnabled", {"enabled": True, "maxTouchPoints": 2})
        await t.send("Emulation.setEmulatedMedia", {"features": [{"name": "prefers-color-scheme", "value": "dark"}]})
        if timezone:
            await t.send("Emulation.setTimezoneOverride", {"timezoneId": timezone})
        t.size = {"maxWidth": width, "maxHeight": height}
        return t

    async def stop(self):
        if self.proc and self.proc.returncode is None:
            self.proc.terminate()
            await self.proc.wait()
        if self.dir:
            shutil.rmtree(self.dir, ignore_errors=True)


class Tab:
    def __init__(self, browser, session, context):
        self.b, self.s, self.ctx = browser, session, context
        self.frame, self.light, self.fingers, self.frames = None, 80, 0, 0
        self.news, self.closed = asyncio.Event(), asyncio.Event()

    def send(self, method, params=None):
        return self.b.send(method, params, self.s)

    def on_event(self, method, p):
        if method == "Page.screencastFrame":
            self.frame = base64.b64decode(p["data"])
            self.frames += 1
            self.news.set()
            asyncio.create_task(self._quiet(self.send("Page.screencastFrameAck", {"sessionId": p["sessionId"]})))
        elif method == "Runtime.exceptionThrown":
            d = p["exceptionDetails"]
            log.warning("page: %s", (d.get("exception") or {}).get("description", d.get("text", ""))[:400])
        elif method == "Inspector.targetCrashed":
            self.closed.set()

    async def open(self, url):
        await self.send("Page.navigate", {"url": url})
        for n in range(50):         # refused for a moment while the new page takes over from the blank one
            try:
                return await self.send("Page.startScreencast", {"format": "jpeg", "quality": 80, "everyNthFrame": 1, **self.size})
            except RuntimeError:
                if n == 49:
                    raise
                await asyncio.sleep(0.1)

    async def _quiet(self, coro):
        try:
            await coro
        except (RuntimeError, ConnectionError):
            pass

    def set_light(self, pct):
        self.light = max(0, min(100, int(pct)))
        self.news.set()

    async def touch(self, points):
        """Every finger on the glass right now, as (x, y); empty when the last one leaves."""
        n, before = len(points), self.fingers
        if not n and not before:
            return
        self.fingers = n
        kind = "touchStart" if n > before else "touchEnd" if n < before else "touchMove"
        await self._quiet(self.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(points)]}))

    async def evaluate(self, js):
        r = await self.send("Runtime.evaluate", {"expression": js, "awaitPromise": True, "returnByValue": True})
        if "exceptionDetails" in r:
            raise RuntimeError(r["exceptionDetails"].get("exception", {}).get("description", "error"))
        return r["result"].get("value")

    async def close(self):
        self.b.tabs.pop(self.s, None)
        self.closed.set()
        await self._quiet(self.b.send("Target.disposeBrowserContext", {"browserContextId": self.ctx}))
