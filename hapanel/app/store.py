"""Panels and their settings, in one JSON file."""
import json
import os
import secrets
from pathlib import Path

DEFAULT_SCREENS = [{"type": "home"}, {"type": "climate"}, {"type": "energy"}, {"type": "security"}, {"type": "scenes"}]
DEFAULT_DISPLAY = {"day": 90, "night": 40, "night_from": 22, "night_to": 7, "idle": 5, "idle_light": 25, "back": 90, "clock": False, "turn": 0}
TYPES = {"home", "climate", "energy", "security", "scenes", "media", "entities", "dashboard"}


def clean_screens(screens):
    """Only what the panel understands, whatever the browser sent."""
    out = []
    for s in screens[:8]:
        if s.get("type") not in TYPES:
            raise ValueError("unknown screen type")
        c = {"type": s["type"]}
        for k, n in (("name", 24), ("icon", 60), ("path", 300)):
            if isinstance(s.get(k), str) and s[k].strip():
                c[k] = s[k].strip()[:n]
        if isinstance(s.get("entities"), list):
            c["entities"] = [e for e in s["entities"] if isinstance(e, str) and "." in e][:200]
        if isinstance(s.get("zoom"), (int, float)):
            c["zoom"] = max(50, min(200, int(s["zoom"])))
        if c["type"] == "dashboard":
            c["path"] = "/" + c.get("path", "").lstrip("/")
        out.append(c)
    if not out:
        raise ValueError("at least one screen")
    return out


def clean_display(d):
    limits = {"day": (1, 100), "night": (1, 100), "night_from": (0, 23), "night_to": (0, 23), "idle": (0, 240), "idle_light": (0, 100), "back": (0, 3600)}
    return {**{k: max(a, min(b, int(d.get(k, DEFAULT_DISPLAY[k])))) for k, (a, b) in limits.items()}, "clock": bool(d.get("clock")), "turn": d.get("turn") if d.get("turn") in (90, 180, 270) else 0}


class Store:
    def __init__(self, path):
        self.path = Path(path)
        self.d = json.loads(self.path.read_text()) if self.path.exists() else {}
        self.d.setdefault("devices", {})
        self.d.setdefault("dashboard_token", "")
        self.d.setdefault("preview", {"name": "Preview", "screens": DEFAULT_SCREENS, "display": DEFAULT_DISPLAY})

    def save(self):
        t = self.path.with_suffix(".new")
        fd = os.open(t, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump(self.d, f, indent=1)
        t.replace(self.path)

    def device(self, i):
        return self.d["preview"] if i == "preview" else self.d["devices"].get(i)

    def add(self, i, key):
        old = self.d["devices"].get(i)
        base = old or {"name": f"HAPanel {i[-4:].upper()}", "screens": self.d["preview"]["screens"], "display": self.d["preview"]["display"]}
        self.d["devices"][i] = {**base, "key": key.hex()}
        self.save()


def secret():
    return secrets.token_urlsafe(24)
