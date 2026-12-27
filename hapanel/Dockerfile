FROM ghcr.io/home-assistant/base:3.23

# Everything is drawn by the CPU, so the graphics drivers that come along with Chromium are left out.
RUN apk add --no-cache chromium font-inter python3 py3-aiohttp py3-cryptography \
    && rm -rf /usr/lib/libLLVM* /usr/lib/llvm* /usr/lib/libgallium* /usr/lib/dri /usr/lib/chromium/ui_test.pak /usr/lib/chromium/MEIPreload \
        /usr/share/icons /usr/share/mime /usr/share/misc/magic.mgc \
    && find /usr/lib/chromium/locales -type f ! -name 'en-US*' -delete \
    && find /usr/share/fonts/inter -name '*Italic*' -delete
COPY app /app

ENV PYTHONUNBUFFERED=1 CHROMIUM_FLAGS="--disable-gpu"
# No s6 here: one program, and Docker's own init looks after what Chromium leaves behind.
HEALTHCHECK --interval=60s --timeout=5s --start-period=60s CMD ["bash", "-c", "</dev/tcp/127.0.0.1/47800"]
ENTRYPOINT []
CMD ["python3", "/app/main.py"]

LABEL \
    org.opencontainers.image.title="HAPanel" \
    org.opencontainers.image.description="Turns a cheap ESP32 touch screen into a panel for your home" \
    org.opencontainers.image.source="https://github.com/hudsonbrendon/hapanel" \
    org.opencontainers.image.licenses="Apache-2.0"
