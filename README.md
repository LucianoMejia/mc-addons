# mc-addons

Addons para Minecraft Bedrock 1.26.70 o posterior. No usan experimentos ni necesitan activar los trucos.

| Carpeta | Versión | Qué hace |
| --- | --- | --- |
| `muerte-y-tumbas` | 1.1.0 | Guarda dónde moriste y deja una tumba con tus cosas en ese punto |
| `vision-nocturna` | 1.0.0 | Ver en la oscuridad con `/vision` |
| `mobs-en-cubeta` | 1.0.0 (aspecto 1.0.2) | Llevar mobs dentro de una cubeta |
| `mochilas-grandes` | 1.1.0 | Mochilas de 54 espacios que se pueden teñir |

En cada carpeta, `*_bp` es el paquete de comportamiento y `*_rp` el de recursos (aspecto).

## Cómo se usan

**Muerte y tumbas.** `/muerte` te lleva al último punto donde moriste, `/muertes` muestra los anteriores y `/llave` te devuelve las llaves que hayas perdido. Al morir recibes la llave de tu tumba. Este addon activa la regla `keepInventory` del mundo, porque es la tumba la que guarda tus cosas.

**Mobs en cubeta.** Clic derecho a un mob con una cubeta vacía para meterlo, y clic derecho sobre un bloque para soltarlo. Para ordeñar vacas, champivacas y cabras, agáchate y haz clic derecho.

**Mochilas grandes.** Se hacen con 7 de cuero, 1 hilo y 1 cofre:

```
cuero  hilo   cuero
cuero  cofre  cuero
cuero  cuero  cuero
```

- Clic derecho en el suelo: ponerla.
- Clic derecho sobre ella: abrirla.
- Clic derecho sobre ella con un tinte: cambiarle el color.
- Agacharse y clic derecho: recogerla con todo dentro.

## Instalar

En un mundo propio, abre los archivos `.mcaddon` de `instalables` y activa los paquetes en los ajustes del mundo.

En un servidor dedicado:

1. Apaga el servidor y guarda una copia del mundo.
2. Copia las carpetas `*_bp` a `behavior_packs` y las `*_rp` a `resource_packs`, dentro de la carpeta del mundo.
3. Añade el `uuid` y la versión de cada paquete a `world_behavior_packs.json` o `world_resource_packs.json`, según corresponda.
4. Enciende el servidor.
