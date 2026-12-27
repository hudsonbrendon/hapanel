/* HAPanel: the server (the Home Assistant app) draws; the board shows the pictures it gets and sends the touches back.
 * It finds the server by itself and only trusts the one it was paired with. The protocol is in docs/protocol.md. */
#include <stdio.h>
#include <string.h>

#include "esp_app_desc.h"
#include "esp_event.h"
#include "esp_heap_caps.h"
#include "esp_jpeg_common.h"
#include "esp_jpeg_dec.h"
#include "esp_log.h"
#include "esp_mac.h"
#include "esp_netif.h"
#include "esp_ota_ops.h"
#include "esp_random.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "freertos/queue.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "lwip/sockets.h"
#include "nvs.h"
#include "nvs_flash.h"
#include "psa/crypto.h"

#include "display.h"
#include "improv.h"

static const char *TAG = "hapanel";
#define PORT 47800
#define MODEL 1                 /* Guition ESP32-S3-4848S040 */
#define MAX_JPEG (220 * 1024)
#define HMAC PSA_ALG_HMAC(PSA_ALG_SHA_256)
#define LOGO_MS 2500

typedef struct {
    uint8_t *data;
    int n;
    int sock;                   /* who to tell when it is on show; -1 = one of the board's own screens */
    char code[7];               /* digits to write over it */
} picture_t;

typedef struct __attribute__((packed)) {
    uint8_t type, zero[3];
    uint32_t n;
} header_t;

/* The first message: who I am and either a proof that I have the key or a commitment to my pairing key. */
typedef struct __attribute__((packed)) {
    uint8_t kind, mac[6], model, sha[32];
    char version[16];
    uint8_t nonce[16], proof[32];
} hello_t;
_Static_assert(sizeof(hello_t) == 104, "protocol");

#define FILE(name) extern const uint8_t name##_start[] asm("_binary_" #name "_start"), name##_end[] asm("_binary_" #name "_end")
FILE(logo_jpg); FILE(setup_jpg);
FILE(wifi_en_jpg); FILE(search_en_jpg); FILE(pair_en_jpg); FILE(removed_en_jpg); FILE(update_en_jpg);
FILE(wifi_pt_jpg); FILE(search_pt_jpg); FILE(pair_pt_jpg); FILE(removed_pt_jpg); FILE(update_pt_jpg);
FILE(digits_bin);
#define DIGIT_W 58
#define DIGIT_H 88
typedef enum { LOGO, SETUP, WIFI, SEARCH, PAIR, REMOVED, UPDATE, NONE } screen_t;
#define S(name) {name##_start, name##_end}
static const uint8_t *const SCREENS[2][NONE][2] = {
    {S(logo_jpg), S(setup_jpg), S(wifi_en_jpg), S(search_en_jpg), S(pair_en_jpg), S(removed_en_jpg), S(update_en_jpg)},
    {S(logo_jpg), S(setup_jpg), S(wifi_pt_jpg), S(search_pt_jpg), S(pair_pt_jpg), S(removed_pt_jpg), S(update_pt_jpg)},
};

static QueueHandle_t s_free, s_ready;
static SemaphoreHandle_t s_sending;
static EventGroupHandle_t s_wifi;
enum { ONLINE = 1, FAILED = 2 };
static volatile bool s_have_wifi, s_trying;
static volatile int s_sock = -1;
static volatile uint32_t s_frames, s_us;
static volatile int64_t s_pressed;      /* since when there is a finger on the glass; 0 = none */
static uint8_t s_lang;
static psa_key_id_t s_key;

/* ---- settings ------------------------------------------------------------ */
static bool load(const char *name, void *out, size_t size)
{
    nvs_handle_t h;
    if (nvs_open("hapanel", NVS_READONLY, &h) != ESP_OK) return false;
    size_t n = size;
    const esp_err_t e = nvs_get_blob(h, name, out, &n);
    nvs_close(h);
    return e == ESP_OK && n == size;
}

static void save(const char *name, const void *v, size_t n)
{
    nvs_handle_t h;
    if (nvs_open("hapanel", NVS_READWRITE, &h) != ESP_OK) return;
    if ((n ? nvs_set_blob(h, name, v, n) : nvs_erase_key(h, name)) == ESP_OK) nvs_commit(h);
    nvs_close(h);
}

static psa_key_id_t hmac_key(const uint8_t raw[32])
{
    psa_key_id_t id = 0;
    psa_key_attributes_t a = PSA_KEY_ATTRIBUTES_INIT;
    psa_set_key_usage_flags(&a, PSA_KEY_USAGE_SIGN_MESSAGE | PSA_KEY_USAGE_VERIFY_MESSAGE);
    psa_set_key_algorithm(&a, HMAC);
    psa_set_key_type(&a, PSA_KEY_TYPE_HMAC);
    psa_set_key_bits(&a, 256);
    return psa_import_key(&a, raw, 32, &id) == PSA_SUCCESS ? id : 0;
}

/* ---- Wi-Fi --------------------------------------------------------------- */
static void on_event(void *arg, esp_event_base_t base, int32_t id, void *data)
{
    static int tries;
    if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
        tries = 0;
        xEventGroupSetBits(s_wifi, ONLINE);
        ESP_LOGI(TAG, "online");
    } else if (base == WIFI_EVENT && id == WIFI_EVENT_STA_START) {
        if (s_have_wifi) esp_wifi_connect();
    } else if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) {
        xEventGroupClearBits(s_wifi, ONLINE);
        ESP_LOGW(TAG, "Wi-Fi lost (%d)", ((wifi_event_sta_disconnected_t *)data)->reason);
        if (s_trying && ++tries >= 3) {
            tries = 0;
            xEventGroupSetBits(s_wifi, FAILED);
        } else if (s_trying || s_have_wifi) {
            vTaskDelay(pdMS_TO_TICKS(1000));
            esp_wifi_connect();
        }
    }
}

static void use(const char ssid[33], const char password[65])
{
    wifi_config_t w = {.sta = {.scan_method = WIFI_ALL_CHANNEL_SCAN, .sort_method = WIFI_CONNECT_AP_BY_SIGNAL}};
    memcpy(w.sta.ssid, ssid, strnlen(ssid, sizeof(w.sta.ssid)));
    memcpy(w.sta.password, password, strnlen(password, sizeof(w.sta.password)));
    esp_wifi_set_config(WIFI_IF_STA, &w);
}

static void start_wifi(void)
{
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    esp_netif_set_hostname(esp_netif_create_default_wifi_sta(), "hapanel");
    const wifi_init_config_t init = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&init));
    ESP_ERROR_CHECK(esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, on_event, NULL));
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, on_event, NULL));
    ESP_ERROR_CHECK(esp_wifi_set_storage(WIFI_STORAGE_RAM));
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    char ssid[33], password[65];
    if (load("ssid", ssid, sizeof(ssid)) && load("password", password, sizeof(password))) {
        use(ssid, password);
        s_have_wifi = true;
    }
    ESP_ERROR_CHECK(esp_wifi_start());
    ESP_ERROR_CHECK(esp_wifi_set_ps(WIFI_PS_NONE));     /* mains powered: a quick answer is worth more */
}

bool wifi_online(void)
{
    return xEventGroupGetBits(s_wifi) & ONLINE;
}

bool wifi_try(const char *ssid, const char *password)
{
    char s[33] = "", p[65] = "";
    strlcpy(s, ssid, sizeof(s));
    strlcpy(p, password, sizeof(p));
    s_have_wifi = false;
    esp_wifi_disconnect();
    vTaskDelay(pdMS_TO_TICKS(1200));
    xEventGroupClearBits(s_wifi, ONLINE | FAILED);
    s_trying = true;
    use(s, p);
    esp_wifi_connect();
    const bool ok = xEventGroupWaitBits(s_wifi, ONLINE | FAILED, false, false, pdMS_TO_TICKS(25000)) & ONLINE;
    s_trying = false;
    char old[33], old_password[65];
    if (ok) {
        save("ssid", s, sizeof(s));
        save("password", p, sizeof(p));
        s_have_wifi = true;
    } else if (load("ssid", old, sizeof(old)) && load("password", old_password, sizeof(old_password))) {
        use(old, old_password);     /* a wrong password does not lose the network that worked */
        s_have_wifi = true;
        esp_wifi_connect();
    }
    return ok;
}

/* ---- the board's own screens ---------------------------------------------- */
static void show(screen_t which, const char *code)
{
    static screen_t now = NONE;
    static char now_code[7];
    if (which == now && !strcmp(now_code, code ? code : "")) return;
    now = which;
    strlcpy(now_code, code ? code : "", sizeof(now_code));
    if (which == NONE) return;      /* the server's pictures took over */
    const uint8_t *const *f = SCREENS[s_lang][which];
    picture_t im;
    xQueueReceive(s_free, &im, portMAX_DELAY);
    memcpy(im.data, f[0], im.n = f[1] - f[0]);
    im.sock = -1;
    strcpy(im.code, now_code);
    xQueueSend(s_ready, &im, portMAX_DELAY);
    display_light(70);
}

static void write_code(uint16_t *px, const char *code)
{
    const int gap = 26, left = (SIDE - 6 * DIGIT_W - gap) / 2, top = 206;
    for (int i = 0; i < 6; i++) {
        const uint8_t *g = digits_bin_start + (code[i] - '0') * DIGIT_W * DIGIT_H;
        const int x0 = left + i * DIGIT_W + (i > 2 ? gap : 0);
        for (int y = 0; y < DIGIT_H; y++) {
            for (int x = 0; x < DIGIT_W; x++, g++) {
                if (!*g) continue;
                uint16_t *p = px + (top + y) * SIDE + x0 + x;
                const int a = *g, r = (*p >> 11) * 8, gr = ((*p >> 5) & 63) * 4, b = (*p & 31) * 8;
                *p = ((r + (255 - r) * a / 255) >> 3) << 11 | ((gr + (255 - gr) * a / 255) >> 2) << 5 | (b + (255 - b) * a / 255) >> 3;
            }
        }
    }
}

/* ---- talking to the server ------------------------------------------------ */
static bool take(int s, void *p, int n)
{
    for (int i = 0; i < n;) {
        const int r = recv(s, (char *)p + i, n - i, 0);
        if (r <= 0) return false;
        i += r;
    }
    return true;
}

/* Every message after the first has 10 bytes: 'T' (touch) or 'A' (picture on show) and the fingers. */
static void tell(int s, char type, const touch_t *d)
{
    uint8_t m[1 + sizeof(touch_t)] = {type};
    if (d) memcpy(m + 1, d, sizeof(*d));
    xSemaphoreTake(s_sending, portMAX_DELAY);
    if (s >= 0 && s == s_sock) send(s, m, sizeof(m), 0);
    xSemaphoreGive(s_sending);
}

/* Asks the network who is a server. One that said it does not know this board is only used if no other answers. */
static bool find(struct sockaddr_in *who, uint32_t avoid)
{
    const int u = socket(AF_INET, SOCK_DGRAM, 0);
    if (u < 0) return false;
    const int yes = 1;
    const struct timeval t = {.tv_usec = 600000};
    setsockopt(u, SOL_SOCKET, SO_BROADCAST, &yes, sizeof(yes));
    setsockopt(u, SOL_SOCKET, SO_RCVTIMEO, &t, sizeof(t));
    struct sockaddr_in all = {.sin_family = AF_INET, .sin_port = htons(PORT), .sin_addr.s_addr = INADDR_BROADCAST}, from;
    sendto(u, "HPN?", 4, 0, (struct sockaddr *)&all, sizeof(all));
    bool found = false;
    for (int i = 0; i < 8; i++) {
        char r[8];
        socklen_t n = sizeof(from);
        const int l = recvfrom(u, r, sizeof(r), 0, (struct sockaddr *)&from, &n);
        if (l < 0) break;
        if (l != 4 || memcmp(r, "HPN!", 4)) continue;
        *who = from;
        found = true;
        if (from.sin_addr.s_addr != avoid) break;
    }
    close(u);
    who->sin_port = htons(PORT);
    return found;
}

/* New firmware: 32 bytes of signature and the image. It only takes over if the signature is right. */
static void update(int s, int n)
{
    static uint8_t buf[4096], sign[32];
    const esp_partition_t *p = esp_ota_get_next_update_partition(NULL);
    esp_ota_handle_t h;
    psa_mac_operation_t op = PSA_MAC_OPERATION_INIT;
    if (n < 100000 || !take(s, sign, 32) || psa_mac_verify_setup(&op, s_key, HMAC) != PSA_SUCCESS) return;
    if (esp_ota_begin(p, OTA_WITH_SEQUENTIAL_WRITES, &h) != ESP_OK) {
        psa_mac_abort(&op);
        return;
    }
    ESP_LOGI(TAG, "new firmware: %d bytes", n - 32);
    show(UPDATE, NULL);
    for (int left = n - 32; left > 0;) {
        const int r = recv(s, buf, left < (int)sizeof(buf) ? left : (int)sizeof(buf), 0);
        if (r <= 0 || psa_mac_update(&op, buf, r) != PSA_SUCCESS || esp_ota_write(h, buf, r) != ESP_OK) {
            ESP_LOGE(TAG, "new firmware: stopped with %d to go", left);
            psa_mac_abort(&op);
            esp_ota_abort(h);
            return;
        }
        left -= r;
    }
    if (psa_mac_verify_finish(&op, sign, 32) != PSA_SUCCESS) {
        ESP_LOGE(TAG, "new firmware: wrong signature");
        esp_ota_abort(h);
        return;
    }
    if (esp_ota_end(h) == ESP_OK && esp_ota_set_boot_partition(p) == ESP_OK) esp_restart();
}

static bool say_hello(int s, uint8_t kind, const uint8_t nonce[16], const uint8_t proof[32])
{
    hello_t h = {.kind = kind, .model = MODEL};
    esp_read_mac(h.mac, ESP_MAC_WIFI_STA);
    memcpy(h.sha, esp_app_get_description()->app_elf_sha256, 32);
    strlcpy(h.version, esp_app_get_description()->version, sizeof(h.version));
    if (nonce) memcpy(h.nonce, nonce, 16);
    memcpy(h.proof, proof, 32);
    return send(s, &h, sizeof(h), 0) == sizeof(h);
}

static void language(int s)
{
    uint8_t l;
    if (!take(s, &l, 1) || l > 1 || l == s_lang) return;
    s_lang = l;
    save("lang", &s_lang, 1);
}

/* The two sides agree on a key and both show the same six digits: whoever is in front of the board compares them.
 * The board commits to its half before seeing the server's, so nobody in the middle can pick matching digits. */
static void pair(int s, const uint8_t ns[16])
{
    uint8_t mine[65 + 16], theirs[65 + 16], hash[32], shared[32], key[32], buf[4 + 65 * 2 + 32], sign[32];
    size_t n;
    psa_key_id_t id = 0;
    psa_key_attributes_t a = PSA_KEY_ATTRIBUTES_INIT;
    psa_set_key_usage_flags(&a, PSA_KEY_USAGE_DERIVE);
    psa_set_key_algorithm(&a, PSA_ALG_ECDH);
    psa_set_key_type(&a, PSA_KEY_TYPE_ECC_KEY_PAIR(PSA_ECC_FAMILY_SECP_R1));
    psa_set_key_bits(&a, 256);
    if (psa_generate_key(&a, &id) != PSA_SUCCESS || psa_export_public_key(id, mine, 65, &n) != PSA_SUCCESS || n != 65) goto end;
    esp_fill_random(mine + 65, 16);
    if (psa_hash_compute(PSA_ALG_SHA_256, mine, sizeof(mine), hash, 32, &n) != PSA_SUCCESS || !say_hello(s, 'P', NULL, hash)) goto end;
    bool agreed = false;
    header_t c;
    while (take(s, &c, sizeof(c))) {
        if (c.type == 'G' && c.n == 1) {
            language(s);
        } else if (c.type == 'P' && c.n == sizeof(theirs) && !agreed) {
            if (!take(s, theirs, sizeof(theirs)) || memcmp(theirs + 65, ns, 16) || send(s, mine, sizeof(mine), 0) != sizeof(mine) ||
                psa_raw_key_agreement(PSA_ALG_ECDH, id, theirs, 65, shared, 32, &n) != PSA_SUCCESS) goto end;
            memcpy(buf, "code", 4);
            memcpy(buf + 4, theirs, 65);
            memcpy(buf + 69, mine, 65);
            memcpy(buf + 134, theirs + 65, 16);
            memcpy(buf + 150, mine + 65, 16);
            psa_hash_compute(PSA_ALG_SHA_256, buf, 166, hash, 32, &n);
            char code[7];
            const uint32_t v = (uint32_t)hash[0] << 24 | hash[1] << 16 | hash[2] << 8 | hash[3];
            snprintf(code, sizeof(code), "%06lu", (unsigned long)(v % 1000000));
            memcpy(buf, "key", 3);
            memcpy(buf + 3, shared, 32);
            memcpy(buf + 35, theirs + 65, 16);
            memcpy(buf + 51, mine + 65, 16);
            psa_hash_compute(PSA_ALG_SHA_256, buf, 67, key, 32, &n);
            agreed = true;
            ESP_LOGI(TAG, "pairing code %s", code);
            show(PAIR, code);
        } else if (c.type == 'Y' && c.n == 32 && agreed) {
            const psa_key_id_t k = hmac_key(key);
            if (take(s, sign, 32) && psa_mac_verify(k, HMAC, (const uint8_t *)"ok", 2, sign, 32) == PSA_SUCCESS) {
                save("key", key, 32);
                s_key = k;
                ESP_LOGI(TAG, "paired");
            } else {
                psa_destroy_key(k);
            }
            break;
        } else if (c.type != 'V' || c.n) {
            break;
        }
    }
end:
    psa_destroy_key(id);
    memset(shared, 0, sizeof(shared));
    memset(key, 0, sizeof(key));
}

/* False = this server does not know the board. */
static bool work(int s, const uint8_t ns[16])
{
    uint8_t m[33], nb[16], proof[32];
    size_t n;
    esp_fill_random(nb, sizeof(nb));
    m[0] = 'b';
    memcpy(m + 1, ns, 16);
    memcpy(m + 17, nb, 16);
    if (psa_mac_compute(s_key, HMAC, m, sizeof(m), proof, 32, &n) != PSA_SUCCESS || !say_hello(s, 'K', nb, proof)) return true;
    m[0] = 's';
    bool trusted = false, first = true;
    header_t c;
    while (take(s, &c, sizeof(c))) {
        if (c.type == 'G' && c.n == 1) {
            language(s);
        } else if (c.type == 'U' && !trusted) {
            return false;
        } else if (c.type == 'S' && c.n == 32 && !trusted) {
            if (!take(s, proof, 32) || psa_mac_verify(s_key, HMAC, m, sizeof(m), proof, 32) != PSA_SUCCESS) return false;
            trusted = true;
            s_sock = s;
        } else if (!trusted) {
            return true;
        } else if (c.type == 'J' && c.n && c.n <= MAX_JPEG) {
            picture_t im;
            xQueueReceive(s_free, &im, portMAX_DELAY);
            im.n = c.n;
            im.sock = s;
            im.code[0] = 0;
            const bool ok = take(s, im.data, c.n);
            xQueueSend(ok ? s_ready : s_free, &im, portMAX_DELAY);
            if (!ok) return true;
            if (first) {
                first = false;
                show(NONE, NULL);
                ESP_LOGI(TAG, "server connected");
                esp_ota_mark_app_valid_cancel_rollback();       /* network, key and screen: this firmware is good */
            }
        } else if (c.type == 'L' && c.n == 1) {
            uint8_t light;
            if (!take(s, &light, 1)) return true;
            display_light(light > 100 ? 100 : light);
        } else if (c.type == 'F') {
            update(s, c.n);
            return true;
        } else if (c.type != 'V' || c.n) {      /* 'V' = still alive */
            return true;
        }
    }
    return true;
}

static void network(void *arg)
{
    int64_t seen = esp_timer_get_time() + 11000000;     /* starting up: Wi-Fi can take 7 s, let the logo stay up to 15 */
    uint32_t avoid = 0;
    int strangers = 0;
    vTaskDelay(pdMS_TO_TICKS(LOGO_MS));
    for (;; vTaskDelay(pdMS_TO_TICKS(500))) {
        /* Removed from the server, or moved to another one: five seconds of finger forget the old key. */
        if (strangers > 1 && s_pressed && esp_timer_get_time() - s_pressed > 5000000) {
            save("key", NULL, 0);
            psa_destroy_key(s_key);
            s_key = 0;
            strangers = 0;
        }
        if (!wifi_online()) {
            if (!s_have_wifi) show(SETUP, NULL);
            else if (esp_timer_get_time() - seen > 4000000) show(WIFI, NULL);
            continue;
        }
        struct sockaddr_in who;
        if (!find(&who, avoid)) {
            if (esp_timer_get_time() - seen > 4000000) show(SEARCH, NULL);
            continue;
        }
        const int s = socket(AF_INET, SOCK_STREAM, 0), yes = 1;
        const struct timeval t = {.tv_sec = 8};
        setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &t, sizeof(t));
        setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, &t, sizeof(t));
        setsockopt(s, IPPROTO_TCP, TCP_NODELAY, &yes, sizeof(yes));
        uint8_t hi[20];
        if (connect(s, (struct sockaddr *)&who, sizeof(who)) == 0 && take(s, hi, sizeof(hi)) && !memcmp(hi, "HPN1", 4)) {
            const uint32_t before = s_frames;
            if (!s_key) {
                pair(s, hi + 4);
            } else if (work(s, hi + 4)) {
                strangers = 0;
            } else {
                avoid = who.sin_addr.s_addr;
                if (++strangers > 1) show(REMOVED, NULL);
            }
            if (s_frames != before) seen = esp_timer_get_time();
        }
        xSemaphoreTake(s_sending, portMAX_DELAY);
        s_sock = -1;
        close(s);
        xSemaphoreGive(s_sending);
    }
}

/* ---- screen and touch ------------------------------------------------------ */
static bool decode(const picture_t *im, uint16_t *out)
{
    jpeg_dec_config_t cfg = {.output_type = JPEG_PIXEL_FORMAT_RGB565_LE};
    jpeg_dec_handle_t h;
    if (jpeg_dec_open(&cfg, &h) != JPEG_ERR_OK) return false;
    jpeg_dec_io_t io = {.inbuf = im->data, .inbuf_len = im->n, .outbuf = (uint8_t *)out};
    jpeg_dec_header_info_t inf;
    const bool ok = jpeg_dec_parse_header(h, &io, &inf) == JPEG_ERR_OK && inf.width == SIDE && inf.height == SIDE &&
                    jpeg_dec_process(h, &io) == JPEG_ERR_OK;
    jpeg_dec_close(h);
    return ok;
}

static void draw(void *arg)
{
    picture_t im;
    for (;;) {
        xQueueReceive(s_ready, &im, portMAX_DELAY);
        uint16_t *px = display_frame();
        const int64_t t0 = esp_timer_get_time();
        if (decode(&im, px)) {
            if (im.code[0]) write_code(px, im.code);
            display_show();
            if (im.sock >= 0) s_frames++;
            s_us = esp_timer_get_time() - t0;
        } else {
            ESP_LOGW(TAG, "bad picture (%d bytes)", im.n);
        }
        xQueueSend(s_free, &im, portMAX_DELAY);
        if (im.sock >= 0) tell(im.sock, 'A', NULL);
    }
}

static void touch(void *arg)
{
    touch_t d, before = {0};
    for (;; vTaskDelay(pdMS_TO_TICKS(12))) {
        if (!display_touch(&d) || !memcmp(&d, &before, sizeof(d))) continue;
        if (!d.n) s_pressed = 0;
        else if (!before.n) s_pressed = esp_timer_get_time();
        before = d;
        tell(s_sock, 'T', &d);
    }
}

void app_main(void)
{
    esp_err_t e = nvs_flash_init();
    if (e == ESP_ERR_NVS_NO_FREE_PAGES || e == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        e = nvs_flash_init();
    }
    ESP_ERROR_CHECK(e);
    psa_crypto_init();
    s_sending = xSemaphoreCreateMutex();
    s_wifi = xEventGroupCreate();
    s_free = xQueueCreate(2, sizeof(picture_t));
    s_ready = xQueueCreate(2, sizeof(picture_t));
    for (int i = 0; i < 2; i++) {
        const picture_t im = {.data = jpeg_calloc_align(MAX_JPEG, 16)};
        ESP_ERROR_CHECK(im.data ? ESP_OK : ESP_ERR_NO_MEM);
        xQueueSend(s_free, &im, 0);
    }
    if (!load("lang", &s_lang, 1) || s_lang > 1) s_lang = 0;
    uint8_t key[32];
    if (load("key", key, sizeof(key))) s_key = hmac_key(key);
    ESP_LOGI(TAG, "version %s in %s", esp_app_get_description()->version, esp_ota_get_running_partition()->label);
    ESP_ERROR_CHECK(display_start());
    xTaskCreatePinnedToCore(draw, "draw", 8192, NULL, 5, NULL, 1);
    show(LOGO, NULL);
    start_wifi();
    improv_start();
    xTaskCreatePinnedToCore(touch, "touch", 4096, NULL, 6, NULL, 0);
    xTaskCreatePinnedToCore(network, "network", 8192, NULL, 4, NULL, 0);
    for (uint32_t q = 0;; q = s_frames) {
        vTaskDelay(pdMS_TO_TICKS(10000));
        if (s_frames != q) ESP_LOGI(TAG, "%lu pictures in 10 s, %lu us each, free %u K + %u K", (unsigned long)(s_frames - q),
                 (unsigned long)s_us, (unsigned)(heap_caps_get_free_size(MALLOC_CAP_INTERNAL) / 1024),
                 (unsigned)(heap_caps_get_free_size(MALLOC_CAP_SPIRAM) / 1024));
    }
}
