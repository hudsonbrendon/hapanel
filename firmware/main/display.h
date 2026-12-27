#pragma once
#include <stdbool.h>
#include <stdint.h>
#include "esp_err.h"

#define SIDE 480
#define PIXELS (SIDE * SIDE)

esp_err_t display_start(void);
void display_light(int pct);
uint16_t *display_frame(void);   /* where to draw the next frame */
void display_show(void);        /* show what was drawn */

typedef struct __attribute__((packed)) {
    uint8_t n;
    uint16_t p[2][2];          /* x, y of up to two fingers */
} touch_t;
bool display_touch(touch_t *d);   /* false = nothing new since the last reading */
