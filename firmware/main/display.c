/*
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * Changed for Telinha: three frame buffers, two-finger touch, backlight.
 */
/* Guition ESP32-S3-4848S040: ST7701S 480x480 over RGB, GT911 touch, backlight. Pins, timings and start-up
 * sequence are the ones in Arduino_GFX (st7701_type9) and ESPHome (mipi_rgb GUITION-4848S040). */
#include "display.h"

#include "driver/gpio.h"
#include "driver/i2c_master.h"
#include "driver/ledc.h"
#include "esp_attr.h"
#include "esp_check.h"
#include "esp_lcd_panel_ops.h"
#include "esp_lcd_panel_rgb.h"
#include "esp_log.h"
#include "esp_rom_sys.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

static const char *TAG = "display";

#define LCD_CS GPIO_NUM_39
#define LCD_SCK GPIO_NUM_48
#define LCD_SDA GPIO_NUM_47
#define LCD_BL GPIO_NUM_38

static esp_lcd_panel_handle_t s_panel;
static i2c_master_dev_handle_t s_touch;
static uint16_t *s_fb[3];
static int s_back = 1;
static volatile uint32_t s_scans;
static uint32_t s_left[3];   /* the scan in which each frame stopped being the one on show */

/* The ST7701S's settings go over a 9-bit write-only SPI: D/C, then 8 bits, taken on SCK's rising edge. */
static void st7701_send(bool data, uint8_t byte)
{
    const unsigned word = (data ? 0x100u : 0u) | byte;
    for (int bit = 8; bit >= 0; bit--) {
        gpio_set_level(LCD_SCK, 0);
        gpio_set_level(LCD_SDA, (word >> bit) & 1);
        esp_rom_delay_us(1);
        gpio_set_level(LCD_SCK, 1);
        esp_rom_delay_us(1);
    }
}

/* Command, parameter count, parameters. */
static const uint8_t ST7701_INIT[] = {
    0xFF, 5, 0x77, 0x01, 0x00, 0x00, 0x10,
    0xC0, 2, 0x3B, 0x00,
    0xC1, 2, 0x0D, 0x02,
    0xC2, 2, 0x31, 0x05,
    0xCD, 1, 0x00,
    0xB0, 16, 0x00, 0x11, 0x18, 0x0E, 0x11, 0x06, 0x07, 0x08, 0x07, 0x22, 0x04, 0x12, 0x0F, 0xAA, 0x31, 0x18,
    0xB1, 16, 0x00, 0x11, 0x19, 0x0E, 0x12, 0x07, 0x08, 0x08, 0x08, 0x22, 0x04, 0x11, 0x11, 0xA9, 0x32, 0x18,
    0xFF, 5, 0x77, 0x01, 0x00, 0x00, 0x11,
    0xB0, 1, 0x60,
    0xB1, 1, 0x32,
    0xB2, 1, 0x07,
    0xB3, 1, 0x80,
    0xB5, 1, 0x49,
    0xB7, 1, 0x85,
    0xB8, 1, 0x21,
    0xC1, 1, 0x78,
    0xC2, 1, 0x78,
    0xE0, 3, 0x00, 0x1B, 0x02,
    0xE1, 11, 0x08, 0xA0, 0x00, 0x00, 0x07, 0xA0, 0x00, 0x00, 0x00, 0x44, 0x44,
    0xE2, 12, 0x11, 0x11, 0x44, 0x44, 0xED, 0xA0, 0x00, 0x00, 0xEC, 0xA0, 0x00, 0x00,
    0xE3, 4, 0x00, 0x00, 0x11, 0x11,
    0xE4, 2, 0x44, 0x44,
    0xE5, 16, 0x0A, 0xE9, 0xD8, 0xA0, 0x0C, 0xEB, 0xD8, 0xA0, 0x0E, 0xED, 0xD8, 0xA0, 0x10, 0xEF, 0xD8, 0xA0,
    0xE6, 4, 0x00, 0x00, 0x11, 0x11,
    0xE7, 2, 0x44, 0x44,
    0xE8, 16, 0x09, 0xE8, 0xD8, 0xA0, 0x0B, 0xEA, 0xD8, 0xA0, 0x0D, 0xEC, 0xD8, 0xA0, 0x0F, 0xEE, 0xD8, 0xA0,
    0xEB, 7, 0x02, 0x00, 0xE4, 0xE4, 0x88, 0x00, 0x40,
    0xEC, 2, 0x3C, 0x00,
    0xED, 16, 0xAB, 0x89, 0x76, 0x54, 0x02, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x20, 0x45, 0x67, 0x98, 0xBA,
    0xFF, 5, 0x77, 0x01, 0x00, 0x00, 0x13,
    0xE5, 1, 0xE4,
    0xFF, 5, 0x77, 0x01, 0x00, 0x00, 0x00,
    0x20, 0,            /* not inverted */
    0x3A, 1, 0x60,      /* RGB666 */
};

static void st7701_command(uint8_t command, const uint8_t *data, int count)
{
    gpio_set_level(LCD_CS, 0);
    st7701_send(false, command);
    for (int i = 0; i < count; i++) st7701_send(true, data[i]);
    gpio_set_level(LCD_CS, 1);
}

static esp_err_t st7701_start(void)
{
    gpio_set_level(LCD_CS, 1);
    const gpio_config_t pins = {
        .pin_bit_mask = BIT64(LCD_CS) | BIT64(LCD_SCK) | BIT64(LCD_SDA),
        .mode = GPIO_MODE_OUTPUT,
    };
    ESP_RETURN_ON_ERROR(gpio_config(&pins), TAG, "panel SPI pins");
    st7701_command(0x01, NULL, 0);   /* no reset line: a restart of the chip leaves the panel as it was */
    vTaskDelay(pdMS_TO_TICKS(120));
    for (size_t i = 0; i < sizeof(ST7701_INIT); i += 2 + ST7701_INIT[i + 1]) {
        st7701_command(ST7701_INIT[i], &ST7701_INIT[i + 2], ST7701_INIT[i + 1]);
    }
    st7701_command(0x11, NULL, 0);   /* sleep out */
    vTaskDelay(pdMS_TO_TICKS(120));
    st7701_command(0x29, NULL, 0);   /* display on */
    return ESP_OK;
}

static IRAM_ATTR bool on_vsync(esp_lcd_panel_handle_t p, const esp_lcd_rgb_panel_event_data_t *e, void *c)
{
    s_scans++;
    return false;
}

static esp_err_t start_panel(void)
{
    static const gpio_num_t data_pins[] = {
        GPIO_NUM_4, GPIO_NUM_5, GPIO_NUM_6, GPIO_NUM_7, GPIO_NUM_15,                 /* blue */
        GPIO_NUM_8, GPIO_NUM_20, GPIO_NUM_3, GPIO_NUM_46, GPIO_NUM_9, GPIO_NUM_10,   /* green */
        GPIO_NUM_11, GPIO_NUM_12, GPIO_NUM_13, GPIO_NUM_14, GPIO_NUM_0,              /* red */
    };
    esp_lcd_rgb_panel_config_t cfg = {
        .clk_src = LCD_CLK_SRC_DEFAULT,
        .timings = {
            .pclk_hz = 12 * 1000 * 1000,
            .h_res = SIDE,
            .v_res = SIDE,
            .hsync_pulse_width = 8,
            .hsync_back_porch = 50,
            .hsync_front_porch = 10,
            .vsync_pulse_width = 8,
            .vsync_back_porch = 20,
            .vsync_front_porch = 10,
        },
        .data_width = 16,
        .in_color_format = LCD_COLOR_FMT_RGB565,
        .out_color_format = LCD_COLOR_FMT_RGB565,
        .num_fbs = 3,
        .bounce_buffer_size_px = SIDE * 10,
        .dma_burst_size = 64,
        .hsync_gpio_num = GPIO_NUM_16,
        .vsync_gpio_num = GPIO_NUM_17,
        .de_gpio_num = GPIO_NUM_18,
        .pclk_gpio_num = GPIO_NUM_21,
        .disp_gpio_num = GPIO_NUM_NC,
        .flags.fb_in_psram = 1,
    };
    for (int i = 0; i < 16; i++) cfg.data_gpio_nums[i] = data_pins[i];
    ESP_RETURN_ON_ERROR(st7701_start(), TAG, "st7701");
    ESP_RETURN_ON_ERROR(esp_lcd_new_rgb_panel(&cfg, &s_panel), TAG, "panel");
    /* At the normal drive strength this screen shows coloured specks. */
    for (int i = 0; i < 16; i++) gpio_set_drive_capability(data_pins[i], GPIO_DRIVE_CAP_0);
    const esp_lcd_rgb_panel_event_callbacks_t cb = {.on_vsync = on_vsync};
    ESP_RETURN_ON_ERROR(esp_lcd_rgb_panel_register_event_callbacks(s_panel, &cb, NULL), TAG, "vsync");
    ESP_RETURN_ON_ERROR(esp_lcd_panel_reset(s_panel), TAG, "reset");
    ESP_RETURN_ON_ERROR(esp_lcd_panel_init(s_panel), TAG, "init");
    return esp_lcd_rgb_panel_get_frame_buffer(s_panel, 3, (void **)&s_fb[0], (void **)&s_fb[1], (void **)&s_fb[2]);
}

static esp_err_t start_touch(void)
{
    const i2c_master_bus_config_t bus = {
        .i2c_port = I2C_NUM_0,
        .sda_io_num = GPIO_NUM_19,
        .scl_io_num = GPIO_NUM_45,
        .clk_source = I2C_CLK_SRC_DEFAULT,
        .glitch_ignore_cnt = 7,
        .flags.enable_internal_pullup = true,
    };
    i2c_master_bus_handle_t h;
    ESP_RETURN_ON_ERROR(i2c_new_master_bus(&bus, &h), TAG, "i2c");
    const uint16_t addr = i2c_master_probe(h, 0x5D, 100) == ESP_OK ? 0x5D : 0x14;   /* without a reset line it can be either */
    const i2c_device_config_t dev = {.device_address = addr, .scl_speed_hz = 400000};
    return i2c_master_bus_add_device(h, &dev, &s_touch);
}

esp_err_t display_start(void)
{
    const ledc_timer_config_t t = {.speed_mode = LEDC_LOW_SPEED_MODE, .duty_resolution = LEDC_TIMER_10_BIT,
                                   .timer_num = LEDC_TIMER_0, .freq_hz = 5000, .clk_cfg = LEDC_AUTO_CLK};
    ESP_RETURN_ON_ERROR(ledc_timer_config(&t), TAG, "light");
    const ledc_channel_config_t c = {.gpio_num = LCD_BL, .speed_mode = LEDC_LOW_SPEED_MODE, .channel = LEDC_CHANNEL_0,
                                     .timer_sel = LEDC_TIMER_0, .duty = 0};
    ESP_RETURN_ON_ERROR(ledc_channel_config(&c), TAG, "light");
    if (start_touch() != ESP_OK) ESP_LOGE(TAG, "no touch");   /* it can still show things */
    return start_panel();
}

void display_light(int pct)
{
    ledc_set_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, pct * 1023 / 100);
    ledc_update_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0);
}

uint16_t *display_frame(void)
{
    /* A frame that left the screen is only free after the scan in progress ends, and one more. */
    for (int i = 0; i < 30 && s_scans - s_left[s_back] < 2; i++) vTaskDelay(pdMS_TO_TICKS(2));
    return s_fb[s_back];
}

void display_show(void)
{
    esp_lcd_panel_draw_bitmap(s_panel, 0, 0, SIDE, SIDE, s_fb[s_back]);
    s_left[(s_back + 2) % 3] = s_scans;
    s_back = (s_back + 1) % 3;
}

bool display_touch(touch_t *d)
{
    static const uint8_t reg[] = {0x81, 0x4E}, done[] = {0x81, 0x4E, 0};
    uint8_t r[1 + 2 * 8];
    if (!s_touch || i2c_master_transmit_receive(s_touch, reg, 2, r, sizeof(r), 20) != ESP_OK || !(r[0] & 0x80)) return false;
    i2c_master_transmit(s_touch, done, 3, 20);
    d->n = (r[0] & 0x0F) > 2 ? 2 : r[0] & 0x0F;
    for (int i = 0; i < 2; i++) {
        const uint8_t *p = r + 1 + i * 8;   /* id, x, y, size */
        const uint16_t x = p[1] | p[2] << 8, y = p[3] | p[4] << 8;
        d->p[i][0] = i < d->n ? (x < SIDE ? x : SIDE - 1) : 0;
        d->p[i][1] = i < d->n ? (y < SIDE ? y : SIDE - 1) : 0;
    }
    return true;
}
