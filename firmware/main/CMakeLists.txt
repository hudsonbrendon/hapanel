file(GLOB screens "screens/*.jpg")
idf_component_register(SRCS "main.c" "display.c" "improv.c" EMBED_FILES ${screens} "screens/digits.bin"
    PRIV_REQUIRES esp_lcd esp_driver_i2c esp_driver_ledc esp_driver_gpio esp_driver_uart esp_wifi esp_netif esp_event
                  app_update esp_app_format esp_timer nvs_flash esp_rom esp_hw_support mbedtls lwip)
