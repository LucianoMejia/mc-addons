<div align="center">

# mc-addons

**Addons de supervivencia para Minecraft Bedrock: tumbas, mochilas, mobs en cubeta y visión nocturna.**

[![Versión](https://img.shields.io/github/v/release/LucianoMejia/mc-addons?label=versi%C3%B3n&color=3c8527)](https://github.com/LucianoMejia/mc-addons/releases/latest)
[![Descargas](https://img.shields.io/github/downloads/LucianoMejia/mc-addons/total?label=descargas&color=3c8527)](https://github.com/LucianoMejia/mc-addons/releases)
![Minecraft Bedrock 1.26.70+](https://img.shields.io/badge/Minecraft%20Bedrock-1.26.70%2B-3c8527)

[**Descargar la última versión**](https://github.com/LucianoMejia/mc-addons/releases/latest)

<img src="mochilas-grandes/vista-previa-puesta.png" alt="Mochila en la espalda y en la mano" width="720">

</div>

No usan experimentos ni necesitan activar los trucos.

| Addon | Qué hace |
| --- | --- |
| [Mochilas grandes](#mochilas-grandes) | 54 espacios, 17 colores, se abren en la mano y se ven en la espalda |
| [Muerte y tumbas](#muerte-y-tumbas) | Tus cosas quedan en una tumba con llave donde moriste |
| [Mobs en cubeta](#mobs-en-cubeta) | Atrapa casi cualquier mob y suéltalo donde quieras |
| [Visión nocturna](#visión-nocturna) | Ver en la oscuridad con un comando |

## Mochilas grandes

<img src="mochilas-grandes/vista-previa.png" alt="Mochilas de todos los colores" width="720">

Se hacen en la mesa de trabajo:

| | | |
| :---: | :---: | :---: |
| Cuero | Hilo | Cuero |
| Cuero | Cofre | Cuero |
| Cuero | Cuero | Cuero |

| Qué quieres hacer | Cómo |
| --- | --- |
| Abrirla | Clic derecho con la mochila en la mano |
| Llevarla en la espalda | Ponla en la mano izquierda, o agáchate y haz clic derecho mirando al aire |
| Abrirla en la espalda | Agáchate con la mano vacía, mira al aire y haz clic derecho |
| Ponerla en el suelo | Agáchate y haz clic derecho sobre un bloque |
| Recogerla con todo dentro | Agáchate y haz clic derecho sobre ella |
| Teñirla | Con la mochila en el suelo, clic derecho con un tinte |

Al abrir una mochila puesta en el suelo asoman algunos de los objetos que tiene.

## Muerte y tumbas

<img src="muerte-y-tumbas/vista-previa.png" alt="Tumba y llave" width="360">

Al morir, tus cosas quedan en una tumba en ese mismo punto y recibes la llave que la abre.

| Comando | Qué hace |
| --- | --- |
| `/muerte` | Te lleva a tu última muerte |
| `/muertes` | Muestra tus últimas muertes; con un número, te lleva a esa |
| `/llave` | Te devuelve las llaves que hayas perdido |

Este addon activa la regla `keepInventory` del mundo, porque es la tumba la que guarda tus cosas.

## Mobs en cubeta

<img src="mobs-en-cubeta/vista-previa.png" alt="Cubetas con huevos de mobs" width="720">

Haz clic derecho a un mob con una cubeta vacía para meterlo, y clic derecho sobre un bloque para soltarlo. Conserva su nombre, su vida y lo que lleve. Las mascotas de otros jugadores no se pueden atrapar.

Para ordeñar vacas, champivacas y cabras, agáchate y haz clic derecho.

## Visión nocturna

`/vision` la activa y la desactiva.

## Instalar

**En tu mundo:** descarga el `.mcaddon` que quieras de la [última versión](https://github.com/LucianoMejia/mc-addons/releases/latest), ábrelo y activa sus paquetes en los ajustes del mundo.

**En un servidor dedicado:**

1. Apaga el servidor y guarda una copia del mundo.
2. Copia las carpetas `*_bp` a `behavior_packs` y las `*_rp` a `resource_packs`, dentro de la carpeta del mundo.
3. Añade el `uuid` y la versión de cada paquete a `world_behavior_packs.json` o `world_resource_packs.json`.
4. Enciende el servidor.

## Versiones

Cada cambio que llega a `main` crea una [versión nueva](https://github.com/LucianoMejia/mc-addons/releases) con los addons listos para instalar.

---

Hecho por **Josscoder**. No es un producto oficial de Minecraft ni está aprobado por Mojang o Microsoft.
