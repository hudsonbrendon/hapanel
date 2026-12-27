<p align="center"><img src="docs/icon.png" width="96" alt=""></p>
<h1 align="center">HAPanel</h1>
<p align="center">Turns a cheap 4-inch ESP32 touch screen into a panel for Home Assistant.<br>No YAML, no code: install the app, flash the board from the browser, choose the screens with the mouse.</p>
<p align="center">
<a href="https://github.com/hudsonbrendon/hapanel/actions/workflows/build.yaml"><img src="https://github.com/hudsonbrendon/hapanel/actions/workflows/build.yaml/badge.svg" alt="Build"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="Apache-2.0"></a>
</p>
<p align="center"><b><a href="https://hudsonbrendon.github.io/hapanel/">Install page</a></b> · <a href="README.pt-BR.md">Português</a></p>

| | | |
| --- | --- | --- |
| ![Rooms](docs/images/home.jpg) | ![One room](docs/images/room.jpg) | ![Light control](docs/images/light.jpg) |
| ![Climate](docs/images/climate.jpg) | ![Energy](docs/images/energy.jpg) | ![Your own dashboard](docs/images/dashboard.jpg) |

![The settings page, inside Home Assistant](docs/images/settings.jpg)

## What it does

- **Works out of the box.** The first screen is built from your Home Assistant areas. Climate, energy, security, scenes and media fill themselves in too.
- **Shows your own dashboards**, any of them, custom cards included, without the sidebar and header.
- **Set up with the mouse.** Choose, reorder, rename and pick icons on a page inside Home Assistant, with a live preview you can click. Changes reach the panel at once.
- **You can try it before buying anything.** The preview is the real thing.
- **Several panels**, each with its own screens.
- Dims at night, rests when nobody is around (with a big clock, if you like) and wakes with a touch that does not press anything by accident.
- The picture turns 90°, 180° or 270°, to suit where the cable comes out.
- Locks, gates and garage doors need to be **held** to open.
- Everything stays in your network. The board updates itself.

## What you need

| | |
| --- | --- |
| **The board** | [Guition ESP32-S3-4848S040](https://www.aliexpress.com/w/wholesale-ESP32%252DS3%252D4848S040.html): 4 inches, 480×480, capacitive touch, 16 MB flash, 8 MB PSRAM. Versions with relays work as a screen; the relays are not used. |
| **Cable** | USB-C that carries data, for the installation. After that, only power (5 V). |
| **Home Assistant** | Home Assistant OS (or Supervised) on a 64-bit machine: Raspberry Pi 4/5, Home Assistant Green or Yellow, or a PC. Plan for about 300 MB of memory, plus some for each panel. |
| **Wi-Fi** | 2.4 GHz, in the same network as Home Assistant. |

## Installing

1. **The app.** [![Add the repository to Home Assistant](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fhudsonbrendon%2Fhapanel) Then install **HAPanel**, start it and turn on *Show in sidebar*.
2. **The board.** Open the [install page](https://hudsonbrendon.github.io/hapanel/) in Chrome or Edge, plug the board in, press *Install on the board* and give it your Wi-Fi.
3. **The code.** The board finds Home Assistant and shows six digits. Open HAPanel in the sidebar and press *Yes, add it* if they match.

To stand it on a desk, print [the stand](docs/case): one piece, no supports, 1 h 45 min and 47 g of PLA.

The [app's documentation](hapanel/DOCS.md) explains the screens, dashboards and what to do when something does not work.

### Without the app store (Home Assistant Container)

```yaml
services:
  hapanel:
    image: ghcr.io/hudsonbrendon/hapanel:latest
    network_mode: host          # the board finds it with a broadcast
    init: true
    restart: unless-stopped
    environment:
      HA_URL: http://127.0.0.1:8123
      HA_TOKEN: a long-lived access token   # profile → Security
      UI_PASSWORD: choose one               # the user is "hapanel"
      UI_PORT: "8099"
    volumes:
      - ./hapanel:/data
```

The settings are at `http://your-server:8099`.

## How it works

The board does not draw: an ESP32 is too small for that. The app runs a browser with no window, sends the board only the pictures that change, and brings the touches back. That is why any dashboard works, and why a screen this cheap moves at around 20 pictures per second. The [protocol](docs/protocol.md) is short enough to read.

Other ways to use this same board: [ESPHome](https://esphome.io) with LVGL, if you want to write your own screens and have them run without a server, and [Remote WebView](https://github.com/strange-v/RemoteWebViewServer), which streams a page to several boards through ESPHome. HAPanel exists for people who want to choose with the mouse.

## Security

- A board only obeys the app it was paired with, and the other way round. The pairing code guards against someone in the middle.
- The pictures travel through your network signed in, but **not encrypted**.
- The settings page is only reachable through Home Assistant, by administrators.
- Dashboards need a key to your account. It is created with one click, stays in the app's private folder and can be cancelled in your profile. Cards on those dashboards can use it, as they can in any browser where you are signed in.
- Whoever touches the panel controls the house. There is no PIN.

## Building it yourself

```sh
cd firmware && idf.py build flash        # ESP-IDF 6.0
python3 tests/test_boards.py             # needs aiohttp and cryptography
docker build hapanel
```

`firmware/screens.py` draws the screens the board shows by itself.

## Credits and licence

Code under the [Apache License 2.0](LICENSE); see [NOTICE](NOTICE) for what comes from others. The Home Assistant logo that the board shows belongs to the [Open Home Foundation](https://github.com/home-assistant/assets) and is used under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). This is an independent project, not made or endorsed by Home Assistant, the Open Home Foundation or Guition.
