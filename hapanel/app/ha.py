"""Where Home Assistant is and how to talk to it, as an app under Supervisor or on its own (HA_URL + HA_TOKEN)."""
import os

import aiohttp


class HomeAssistant:
    def __init__(self, http):
        self.http = http
        self.supervised = "SUPERVISOR_TOKEN" in os.environ
        if self.supervised:
            self.token, self.ws_url, self.url = os.environ["SUPERVISOR_TOKEN"], "http://supervisor/core/websocket", None
        else:
            self.url = os.environ["HA_URL"].rstrip("/")
            self.token, self.ws_url = os.environ["HA_TOKEN"], self.url + "/api/websocket"

    async def core_url(self):
        """The address of the web interface itself: Supervisor's proxy only carries the API."""
        if not self.url:
            d = await self.supervisor("core/info")
            self.url = f"http{'s' if d['ssl'] else ''}://127.0.0.1:{d['port']}"
        return self.url

    async def supervisor(self, path):
        async with self.http.get(f"http://supervisor/{path}", headers={"Authorization": f"Bearer {self.token}"}) as r:
            return (await r.json())["data"]

    async def ingress_port(self):
        return (await self.supervisor("addons/self/info"))["ingress_port"]

    async def connect(self):
        """An authenticated WebSocket; the greeting is already done."""
        ws = await self.http.ws_connect(self.ws_url, max_msg_size=0, heartbeat=30, ssl=False)
        try:
            await ws.receive_json()
            await ws.send_json({"type": "auth", "access_token": self.token})
            if (await ws.receive_json())["type"] != "auth_ok":
                raise PermissionError("Home Assistant refused the token")
        except BaseException:
            await ws.close()
            raise
        return ws

    async def ask(self, *messages):
        """One answer per message; None where Home Assistant said no."""
        ws, out = await self.connect(), {}
        try:
            for i, m in enumerate(messages, 1):
                await ws.send_json({"id": i, **m})
            while len(out) < len(messages):
                m = await ws.receive()
                if m.type != aiohttp.WSMsgType.TEXT:
                    raise ConnectionError("Home Assistant closed the connection")
                d = m.json()
                if d.get("type") == "result":
                    out[d["id"]] = d.get("result") if d["success"] else None
        finally:
            await ws.close()
        return [out[i] for i in range(1, len(messages) + 1)]


DOMAINS = ("light", "switch", "climate", "media_player", "cover", "lock", "fan", "vacuum", "sensor", "binary_sensor", "scene", "script",
           "camera", "input_boolean", "humidifier", "valve", "alarm_control_panel", "weather", "button", "input_button", "person", "water_heater", "lawn_mower", "siren")


def house(areas, entities, devices, states):
    """Rooms and the entities worth showing, from the registries: no settings, diagnostics or hidden ones."""
    devices, registry = {d["id"]: d for d in devices or []}, {e["entity_id"]: e for e in entities or []}
    out = []
    for s in states or []:
        i, a = s["entity_id"], s["attributes"]
        e = registry.get(i, {})
        if i.split(".")[0] not in DOMAINS or e.get("hidden_by") or e.get("entity_category") or a.get("hidden"):
            continue
        d = devices.get(e.get("device_id"), {})
        out.append({"id": i, "name": a.get("friendly_name", i), "area": e.get("area_id") or d.get("area_id"), "class": a.get("device_class"),
                    "unit": a.get("unit_of_measurement"), "icon": a.get("icon")})
    out.sort(key=lambda x: x["name"].casefold())
    return {"areas": [{"id": a["area_id"], "name": a["name"], "icon": a.get("icon"), "temp": a.get("temperature_entity_id"),
                       "hum": a.get("humidity_entity_id")} for a in areas or []], "entities": out}


HOUSE = ({"type": "config/area_registry/list"}, {"type": "config/entity_registry/list"}, {"type": "config/device_registry/list"}, {"type": "get_states"})
