#pragma once
#include <stdbool.h>

/* Wi-Fi set-up over the USB cable, as ESP Web Tools speaks it (https://www.improv-wifi.com/serial/). */
void improv_start(void);

/* Given by main.c */
bool wifi_online(void);
bool wifi_try(const char *ssid, const char *password);   /* blocks; true = joined, and the network is kept */
