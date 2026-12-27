<p align="center"><img src="docs/icon.png" width="96" alt=""></p>
<h1 align="center">HAPanel</h1>
<p align="center">Transforma uma tela barata de 4 polegadas com ESP32 num painel do Home Assistant.<br>Sem YAML e sem programar: instale o app, grave a placa pelo navegador, escolha as telas com o mouse.</p>
<p align="center"><b><a href="https://hudsonbrendon.github.io/hapanel/">Página de instalação</a></b> · <a href="README.md">English</a></p>

| | | |
| --- | --- | --- |
| ![Cômodos](docs/images/home.jpg) | ![Um cômodo](docs/images/room.jpg) | ![Controle da luz](docs/images/light.jpg) |
| ![Clima](docs/images/climate.jpg) | ![Energia](docs/images/energy.jpg) | ![Seu próprio dashboard](docs/images/dashboard.jpg) |

![A página de configuração, dentro do Home Assistant](docs/images/settings.jpg)

## O que faz

- **Já vem pronto.** A primeira tela é montada com as áreas do seu Home Assistant. Clima, energia, portas, cenas e mídia também se preenchem sozinhas.
- **Mostra os seus dashboards**, qualquer um, inclusive com cards personalizados, sem barra lateral nem cabeçalho.
- **Configura com o mouse**, numa página dentro do Home Assistant, com uma prévia ao vivo em que dá pra clicar.
- **Dá pra experimentar antes de comprar.** A prévia é a tela de verdade.
- **Várias telas pela casa**, cada uma com a sua configuração.
- Escurece à noite, descansa quando ninguém usa (com um relógio grande, se quiser) e acorda com um toque que não aciona nada sem querer.
- Fechaduras, portões e garagens só abrem **segurando** o botão.
- Tudo fica na sua rede, e a placa se atualiza sozinha.

## O que precisa

| | |
| --- | --- |
| **A placa** | [Guition ESP32-S3-4848S040](https://www.aliexpress.com/w/wholesale-ESP32%252DS3%252D4848S040.html): 4 polegadas, 480×480, toque capacitivo, 16 MB de flash, 8 MB de PSRAM. As versões com relé funcionam como tela; os relés não são usados. |
| **Cabo** | USB-C de dados, pra instalar. Depois, só energia (5 V). |
| **Home Assistant** | Home Assistant OS (ou Supervised) numa máquina de 64 bits: Raspberry Pi 4/5, Home Assistant Green ou Yellow, ou um PC. Reserve uns 300 MB de memória, e um pouco mais por tela. |
| **Wi-Fi** | 2,4 GHz, na mesma rede do Home Assistant. |

## Instalar

1. **O app.** [![Adicionar o repositório ao Home Assistant](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fhudsonbrendon%2Fhapanel) Depois instale o **HAPanel**, inicie e ligue *Mostrar na barra lateral*.
2. **A placa.** Abra a [página de instalação](https://hudsonbrendon.github.io/hapanel/) no Chrome ou no Edge, ligue a placa, aperte *Instalar na placa* e informe o seu Wi-Fi.
3. **O código.** A placa acha o Home Assistant e mostra seis números. Abra o HAPanel na barra lateral e aperte *Sim, adicionar* se forem os mesmos.

A [documentação do app](hapanel/DOCS.md#em-português) explica as telas, os dashboards e o que fazer quando algo não funciona. Pra usar com Home Assistant Container, segurança, funcionamento e créditos, veja o [README em inglês](README.md).

O logo do Home Assistant que a placa mostra é da [Open Home Foundation](https://github.com/home-assistant/assets), usado sob [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Projeto independente, sem vínculo com o Home Assistant, a Open Home Foundation ou a Guition.
