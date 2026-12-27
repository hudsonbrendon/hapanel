# Telinha

*[Em português mais abaixo](#em-português)*

## Starting

1. Start the app and turn on **Show in sidebar**. Open Telinha: the picture on the left is live, click it as if it were the panel.
2. Open the [install page](https://hudsonbrendon.github.io/telinha/) in Chrome or Edge on a computer, plug the board in with a USB-C data cable, press **Install on the board** and give it your Wi-Fi.
3. The board shows six digits. If Telinha shows the same ones, press **Yes, add it**.

The first panel starts with the screens you set up under *Try it*.

## Screens

Each screen is a button at the bottom of the panel; with only one screen, the buttons disappear. Up to seven fit well.

| Screen | What it shows |
| --- | --- |
| **Home** | Your areas. Tap one to see what is in it. |
| **Climate** | Air conditioners, heaters, and the temperature of each area. |
| **Energy** | Today's use and the last 24 hours, from the Energy dashboard, and what is using the most power now. |
| **Security** | Locks, doors, windows, gates, alarm and cameras. |
| **Scenes** | Scenes and scripts. |
| **Media** | TVs and speakers. |
| **Devices** | Only what you choose, in your order. |
| **Dashboard** | One of your dashboards. |

*Automatic* shows everything Home Assistant has of that kind; *Only what I choose* lets you pick. Something is missing or in the wrong room? It is decided in Home Assistant: give the device an **area**, and it moves; mark an entity as hidden there, and it disappears here.

On the panel, a tap turns things on and off. The small sliders icon opens brightness, colour, temperature or volume. Locks, gates and garage doors must be held.

## Dashboards

The first time, press **Allow dashboards**: the panel signs in as you, with a key that you can cancel in your profile, under *Security*, where it is called *Telinha*. It sees what you see. For a dashboard made for the panel, create one in Home Assistant with a single column. If things look too big or too small, use *Size of things*.

## When something does not work

- **The install page does not list the board.** Use another cable: many only charge. On older Windows and macOS, install the CH340 driver.
- **“Looking for Home Assistant”.** The app must be running, and the board must be in the same network as Home Assistant: a guest network or a separate VLAN keeps them apart. The board joins 2.4 GHz networks only.
- **Changing the Wi-Fi.** Open the install page again, connect the board and choose *Change Wi-Fi*. Nothing else is lost.
- **“This panel was removed”.** It was paired with another Home Assistant, or removed here. Hold a finger on the screen for five seconds to pair again.
- **It is slow.** The pictures are drawn by the machine that runs Home Assistant. Dashboards with many animated cards or cameras cost the most.
- **The alarm only shows its state.** Alarms that ask for a code cannot be controlled from the panel yet.

---

## Em português

1. Inicie o app e ligue **Mostrar na barra lateral**. Abra o Telinha: a imagem da esquerda é ao vivo, clique nela como se fosse a tela.
2. Abra a [página de instalação](https://hudsonbrendon.github.io/telinha/) no Chrome ou no Edge, num computador, ligue a placa com um cabo USB-C de dados, aperte **Instalar na placa** e informe o seu Wi-Fi.
3. A placa mostra seis números. Se o Telinha mostrar os mesmos, aperte **Sim, adicionar**.

**Telas.** Cada tela vira um botão embaixo. *Automática* mostra tudo daquele tipo que o Home Assistant tem; *Só o que eu escolher* deixa você escolher. Falta alguma coisa ou está no cômodo errado? Isso se resolve no Home Assistant: coloque o aparelho numa **área** e ele muda de lugar; oculte a entidade e ela some daqui.

**Dashboards.** Na primeira vez, aperte **Permitir dashboards**: a tela entra como você, com uma chave que pode ser cancelada no seu perfil, em *Segurança*, com o nome *Telinha*.

**Quando algo não funciona**

- **A página não acha a placa.** Troque o cabo: muitos só carregam. Em Windows e macOS antigos, instale o driver CH340.
- **“Procurando o Home Assistant”.** O app precisa estar ligado e a placa na mesma rede que o Home Assistant (rede de convidados não serve). Ela só entra em Wi-Fi de 2,4 GHz.
- **Trocar o Wi-Fi.** Abra a página de instalação de novo, conecte a placa e escolha *Change Wi-Fi*.
- **“Esta tela foi removida”.** Segure o dedo na tela por cinco segundos pra parear de novo.
