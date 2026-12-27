#include "improv.h"

#include <stdio.h>
#include <string.h>

#include "driver/uart.h"
#include "driver/uart_vfs.h"
#include "esp_app_desc.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

/* Where the installer sends people when the Wi-Fi is done: the Telinha page in their own Home Assistant. */
#define NEXT "https://my.home-assistant.io/redirect/supervisor_addon/?addon=6e84aad1_telinha&repository_url=https%3A%2F%2Fgithub.com%2Fhudsonbrendon%2Ftelinha"

enum { STATE = 1, ERROR = 2, COMMAND = 3, RESULT = 4 };
enum { AUTHORIZED = 2, PROVISIONING = 3, PROVISIONED = 4 };
enum { BAD_PACKET = 1, UNKNOWN_COMMAND = 2, CANNOT_CONNECT = 3 };

static void packet(uint8_t type, const uint8_t *data, uint8_t n)
{
    uint8_t p[11 + 255 + 1] = "\nIMPROV\x01", sum = 0;
    int l = 8;
    p[l++] = type;
    p[l++] = n;
    if (n) memcpy(p + l, data, n);
    l += n;
    for (int i = 1; i < l; i++) sum += p[i];
    p[l++] = sum;
    p[l++] = '\n';
    flockfile(stdout);      /* never in the middle of a log line */
    fwrite(p, 1, l, stdout);
    fflush(stdout);
    funlockfile(stdout);
}

static void byte_packet(uint8_t type, uint8_t v)
{
    packet(type, &v, 1);
}

static void result(uint8_t command, const char *const *text, int count)
{
    uint8_t d[255] = {command};
    int l = 2;
    for (int i = 0; i < count; i++) {
        const int n = strnlen(text[i], sizeof(d) - l - 1);
        d[l++] = n;
        memcpy(d + l, text[i], n);
        l += n;
    }
    d[1] = l - 2;
    packet(RESULT, d, l);
}

static void done(uint8_t command)
{
    const char *next[] = {NEXT};
    result(command, next, 1);
}

static void networks(void)
{
    static wifi_ap_record_t ap[20];
    uint16_t n = 0;
    /* A connection attempt in progress refuses the scan for a moment. */
    for (int i = 0; i < 20 && esp_wifi_scan_start(NULL, true) != ESP_OK; i++) vTaskDelay(pdMS_TO_TICKS(250));
    n = sizeof(ap) / sizeof(ap[0]);
    if (esp_wifi_scan_get_ap_records(&n, ap) != ESP_OK) n = 0;
    for (int i = 0; i < n; i++) {
        bool seen = !ap[i].ssid[0];
        for (int j = 0; j < i; j++) seen |= !strcmp((char *)ap[i].ssid, (char *)ap[j].ssid);
        if (seen) continue;
        char rssi[8];
        snprintf(rssi, sizeof(rssi), "%d", ap[i].rssi);
        const char *t[] = {(char *)ap[i].ssid, rssi, ap[i].authmode == WIFI_AUTH_OPEN ? "NO" : "YES"};
        result(4, t, 3);
    }
    result(4, NULL, 0);
}

static void command(const uint8_t *d, int n)
{
    if (n < 2 || d[1] != n - 2) {
        byte_packet(ERROR, BAD_PACKET);
        return;
    }
    byte_packet(ERROR, 0);
    if (d[0] == 1) {
        char ssid[33] = "", password[65] = "";
        const int a = n > 2 ? d[2] : 255, b = 3 + a < n ? d[3 + a] : 255;
        if (!a || a > 32 || b > 64 || 4 + a + b != n) {
            byte_packet(ERROR, BAD_PACKET);
            return;
        }
        memcpy(ssid, d + 3, a);
        memcpy(password, d + 4 + a, b);
        byte_packet(STATE, PROVISIONING);
        if (wifi_try(ssid, password)) {
            byte_packet(STATE, PROVISIONED);
            done(1);
        } else {
            byte_packet(STATE, AUTHORIZED);
            byte_packet(ERROR, CANNOT_CONNECT);
        }
        memset(password, 0, sizeof(password));
    } else if (d[0] == 2) {
        byte_packet(STATE, wifi_online() ? PROVISIONED : AUTHORIZED);
        if (wifi_online()) done(2);
    } else if (d[0] == 3) {
        const char *t[] = {"Telinha", esp_app_get_description()->version, "ESP32-S3", "Telinha"};
        result(3, t, 4);
    } else if (d[0] == 4) {
        networks();
    } else {
        byte_packet(ERROR, UNKNOWN_COMMAND);
    }
}

static void listen(void *arg)
{
    static const char head[] = "IMPROV\x01";
    uint8_t p[9 + 255 + 1];
    int l = 0;
    for (;;) {
        uint8_t c;
        if (uart_read_bytes(UART_NUM_0, &c, 1, l ? pdMS_TO_TICKS(500) : portMAX_DELAY) != 1) {
            l = 0;
            continue;
        }
        if (l < 7 && c != head[l]) l = 0;
        if (l < 7 && c != head[l]) continue;
        p[l++] = c;
        if (l < 9 || l < 10 + p[8]) continue;
        uint8_t sum = 0;
        for (int i = 0; i < l - 1; i++) sum += p[i];
        if (p[7] == COMMAND) sum == c ? command(p + 9, p[8]) : byte_packet(ERROR, BAD_PACKET);
        l = 0;
    }
}

void improv_start(void)
{
    ESP_ERROR_CHECK(uart_driver_install(UART_NUM_0, 1024, 0, 0, NULL, 0));
    uart_vfs_dev_use_driver(UART_NUM_0);
    uart_vfs_dev_port_set_tx_line_endings(UART_NUM_0, ESP_LINE_ENDINGS_LF);     /* packets are binary */
    xTaskCreate(listen, "improv", 6144, NULL, 3, NULL);
}
