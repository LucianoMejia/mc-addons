import {
  CommandPermissionLevel,
  CustomCommandParamType,
  CustomCommandStatus,
  Player,
  system,
  world,
} from "@minecraft/server";
import { loadArea, releaseArea, searchSafeSpot } from "./safeSpot.js";
import { buryPlayer, giveKeys, tombSpots } from "./tombs.js";

// Las últimas muertes se guardan en el propio jugador, así que sobreviven a reinicios.
const DEATHS_KEY = "donde_mori:muertes";
const PENDING_KEY = "donde_mori:pendiente";
const MAX_DEATHS = 3;

const DIMENSIONS = {
  "minecraft:overworld": "Overworld",
  "minecraft:nether": "Nether",
  "minecraft:the_end": "End",
};

function readDeaths(player) {
  try {
    const deaths = JSON.parse(player.getDynamicProperty(DEATHS_KEY) ?? "[]");
    return Array.isArray(deaths) ? deaths : [];
  } catch {
    return [];
  }
}

// Si la tumba no pudo quedar en el sitio exacto, la muerte pasa a apuntar a la tumba.
function moveDeath(player, death, spot) {
  const deaths = readDeaths(player);
  const saved = deaths.find((d) => d.x === death.x && d.y === death.y && d.z === death.z && d.dimension === death.dimension);
  if (!saved) return;
  Object.assign(saved, spot);
  player.setDynamicProperty(DEATHS_KEY, JSON.stringify(deaths));
}

function direction(from, to) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  // En Minecraft, -Z es norte y +X es este.
  const names = ["norte", "noreste", "este", "sureste", "sur", "suroeste", "oeste", "noroeste"];
  const turn = Math.atan2(dx, -dz) / (Math.PI / 4);
  return names[(Math.round(turn) + 8) % 8];
}

function describe(player, death) {
  const place = DIMENSIONS[death.dimension] ?? death.dimension;
  let text = `§eX ${death.x}, Y ${death.y}, Z ${death.z}§r (${place})`;
  if (player.dimension.id === death.dimension) {
    const here = player.location;
    const distance = Math.round(Math.hypot(death.x - here.x, death.y - here.y, death.z - here.z));
    text += distance < 5 ? ", estás justo ahí" : `, a ${distance} bloques hacia el ${direction(here, death)}`;
  }
  return text;
}

world.afterEvents.entityDie.subscribe(
  ({ deadEntity }) => {
    if (!(deadEntity instanceof Player)) return;
    const { x, y, z } = deadEntity.location;
    const death = {
      x: Math.floor(x),
      y: Math.floor(y),
      z: Math.floor(z),
      dimension: deadEntity.dimension.id,
    };
    const deaths = [death, ...readDeaths(deadEntity)].slice(0, MAX_DEATHS);
    deadEntity.setDynamicProperty(DEATHS_KEY, JSON.stringify(deaths));
    deadEntity.setDynamicProperty(PENDING_KEY, true);
    buryPlayer(deadEntity, death, { x, y, z }).then((spot) => {
      if (spot && deadEntity.isValid) moveDeath(deadEntity, death, spot);
    });
  },
  { entityTypes: ["minecraft:player"] }
);

const travelling = new Set();

async function returnToDeath(player, death) {
  const playerId = player.id;
  if (travelling.has(playerId)) return;
  travelling.add(playerId);
  const areaId = `donde_mori:${playerId}`;
  try {
    const dimension = world.getDimension(death.dimension);
    // La zona puede estar descargada: hay que cargarla para mirar si es segura.
    await loadArea(areaId, dimension, death);
    const tombs = tombSpots(death.dimension);
    const spot = await searchSafeSpot(dimension, death, tombs);
    if (!player.isValid || player.getComponent("minecraft:health")?.currentValue <= 0) return;
    if (!spot) {
      player.sendMessage(`§cNo encontré un sitio seguro cerca de tu muerte, así que no te moví.§r Fue en ${describe(player, death)}`);
      return;
    }
    const nearTomb = tombs.find((tomb) => Math.hypot(tomb.x - spot.x, tomb.y - spot.y, tomb.z - spot.z) < 6);
    player.teleport(
      { x: spot.x + 0.5, y: spot.y, z: spot.z + 0.5 },
      nearTomb
        ? { dimension, facingLocation: { x: nearTomb.x + 0.5, y: nearTomb.y + 0.5, z: nearTomb.z + 0.5 } }
        : { dimension }
    );
    const away = Math.round(Math.hypot(spot.x - death.x, spot.y - death.y, spot.z - death.z));
    player.sendMessage(
      away <= 2
        ? "§aVolviste al lugar donde moriste."
        : `§aVolviste cerca de donde moriste.§r El sitio exacto no era seguro: está a ${away} bloques, en §eX ${death.x}, Y ${death.y}, Z ${death.z}`
    );
    await system.waitTicks(40);
  } catch (error) {
    console.warn(`No se pudo volver a la muerte: ${error}`);
    if (player.isValid) player.sendMessage("§cNo pude llevarte ahí ahora. Inténtalo otra vez en un momento.");
  } finally {
    releaseArea(areaId);
    travelling.delete(playerId);
  }
}

// También cubre a quien se desconecta en la pantalla de muerte y vuelve más tarde.
world.afterEvents.playerSpawn.subscribe(({ player }) => {
  if (!player.getDynamicProperty(PENDING_KEY)) return;
  const [last] = readDeaths(player);
  player.setDynamicProperty(PENDING_KEY, undefined);
  if (!last) return;
  player.sendMessage(`§cMoriste en §r${describe(player, last)}\n§7Escribe /muerte para volver ahí.`);
});

const NO_DEATHS = "Todavía no tengo ninguna muerte tuya registrada.";

function playerCommand(callback) {
  return ({ sourceEntity }, ...args) =>
    sourceEntity instanceof Player
      ? callback(sourceEntity, ...args)
      : { status: CustomCommandStatus.Failure, message: "Este comando solo lo puede usar un jugador." };
}

function goToDeath(player, number) {
  const deaths = readDeaths(player);
  if (deaths.length === 0) return { status: CustomCommandStatus.Failure, message: NO_DEATHS };
  const death = deaths[number - 1];
  if (!death) {
    return { status: CustomCommandStatus.Failure, message: `Elige un número del 1 al ${deaths.length}.` };
  }
  // Los comandos no pueden modificar el mundo directamente; se hace en el tick siguiente.
  system.run(() => returnToDeath(player, death));
  return { status: CustomCommandStatus.Success, message: "§7Buscando un sitio seguro donde moriste..." };
}

system.beforeEvents.startup.subscribe(({ customCommandRegistry }) => {
  customCommandRegistry.registerCommand(
    {
      name: "donde_mori:muerte",
      description: "Te devuelve al lugar de tu última muerte",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false,
    },
    playerCommand((player) => goToDeath(player, 1))
  );

  customCommandRegistry.registerCommand(
    {
      name: "donde_mori:muertes",
      description: "Muestra tus últimas muertes; con un número, te lleva a esa",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false,
      optionalParameters: [{ name: "numero", type: CustomCommandParamType.Integer }],
    },
    playerCommand((player, number) => {
      if (number !== undefined) return goToDeath(player, number);
      const deaths = readDeaths(player);
      if (deaths.length === 0) return { status: CustomCommandStatus.Success, message: NO_DEATHS };
      const lines = deaths.map((death, i) => `${i + 1}. ${describe(player, death)}`);
      return {
        status: CustomCommandStatus.Success,
        message: ["§cTus últimas muertes, la más reciente primero:§r", ...lines].join("\n"),
      };
    })
  );
  customCommandRegistry.registerCommand(
    {
      name: "donde_mori:llave",
      description: "Te devuelve las llaves perdidas de tus tumbas",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false,
    },
    playerCommand((player) => {
      system.run(() => {
        if (!player.isValid) return;
        const given = giveKeys(player);
        player.sendMessage(given > 0 ? `§aLlaves recuperadas: ${given}.` : "§7No te falta ninguna llave.");
      });
      return { status: CustomCommandStatus.Success };
    })
  );
});
