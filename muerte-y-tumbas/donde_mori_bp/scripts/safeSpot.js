import { system, world } from "@minecraft/server";

// Bloques que se pueden atravesar sin peligro al aparecer encima.
const PASSABLE = /:(air|short_grass|tall_grass|fern|large_fern|short_dry_grass|tall_dry_grass|leaf_litter|snow_layer|torch|soul_torch|crimson_roots|warped_roots|nether_sprouts|dandelion|poppy|blue_orchid|allium|azure_bluet|oxeye_daisy|cornflower|lily_of_the_valley|\w+_tulip|\w+_sapling|vine|glow_lichen|pink_petals|wildflowers|bush|firefly_bush|deadbush|\w*rail)$/;
const WATER = /:((flowing_)?water|seagrass|kelp)$/;
const HARMFUL = /lava|fire|magma|cactus|sweet_berry|wither_rose|powder_snow|dripstone|portal|gateway/;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const NEAR_RADIUS = 8;
const DRY_RADIUS = 3;
const FAR_RADIUS = 32;
const LOAD_TIMEOUT_TICKS = 600;

// Posiciones alrededor de la muerte, de la más cercana a la más lejana.
const NEAR_OFFSETS = [];
for (let x = -NEAR_RADIUS; x <= NEAR_RADIUS; x++)
  for (let y = -NEAR_RADIUS; y <= NEAR_RADIUS; y++)
    for (let z = -NEAR_RADIUS; z <= NEAR_RADIUS; z++) NEAR_OFFSETS.push([x, y, z]);
NEAR_OFFSETS.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

const FAR_COLUMNS = [];
for (let x = -FAR_RADIUS; x <= FAR_RADIUS; x += 2)
  for (let z = -FAR_RADIUS; z <= FAR_RADIUS; z += 2) FAR_COLUMNS.push([x, z]);
FAR_COLUMNS.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

function isSafe(dimension, x, y, z, allowWater) {
  const { min, max } = dimension.heightRange;
  if (y <= min || y + 1 >= max) return false;
  const free = (block) =>
    block !== undefined && (PASSABLE.test(block.typeId) || (allowWater && WATER.test(block.typeId)));
  if (!free(dimension.getBlock({ x, y, z })) || !free(dimension.getBlock({ x, y: y + 1, z }))) return false;
  const floor = dimension.getBlock({ x, y: y - 1, z });
  // Bajo el agua no hace falta suelo: se puede nadar.
  const swimming = allowWater && WATER.test(floor?.typeId);
  if (!floor || floor.isAir || (floor.isLiquid && !swimming) || HARMFUL.test(floor.typeId)) return false;
  for (const [dx, dz] of SIDES) {
    const side = dimension.getBlock({ x: x + dx, y, z: z + dz });
    if (!side || HARMFUL.test(side.typeId)) return false;
  }
  if (swimming) return true;
  // El rayo confirma que el suelo sostiene al jugador (una flor o un botón no lo hacen).
  const hit = dimension.getBlockFromRay({ x: x + 0.5, y: y + 0.1, z: z + 0.5 }, { x: 0, y: -1, z: 0 }, {
    maxDistance: 1,
    includePassableBlocks: false,
    includeLiquidBlocks: false,
  });
  return hit !== undefined;
}

function* findSafeSpot(dimension, death, avoid) {
  let checks = 0;
  const taken = (x, y, z) => avoid.some((spot) => spot.x === x && spot.z === z && Math.abs(spot.y - y) < 2);
  // Primero en seco y muy cerca; si no hay, vale el agua antes que alejarse.
  for (const allowWater of [false, true]) {
    for (const [dx, dy, dz] of NEAR_OFFSETS) {
      if (!allowWater && Math.hypot(dx, dy, dz) > DRY_RADIUS) break;
      const [x, y, z] = [death.x + dx, death.y + dy, death.z + dz];
      if (!taken(x, y, z) && isSafe(dimension, x, y, z, allowWater)) return { x, y, z };
      if (++checks % 50 === 0) yield;
    }
  }
  // Nada cerca (vacío, lago de lava): se busca suelo más lejos. En el Nether no vale el techo de roca.
  const isNether = dimension.id === "minecraft:nether";
  for (const [dx, dz] of FAR_COLUMNS) {
    const [x, z] = [death.x + dx, death.z + dz];
    if (isNether) {
      for (let y = 32; y < 120; y++) {
        if (!taken(x, y, z) && isSafe(dimension, x, y, z, false)) return { x, y, z };
        if (++checks % 50 === 0) yield;
      }
    } else {
      const top = dimension.getTopmostBlock({ x, z });
      if (top && !taken(x, top.y + 1, z) && isSafe(dimension, x, top.y + 1, z, false)) return { x, y: top.y + 1, z };
      yield;
    }
  }
  return undefined;
}

const GROUND_REACH = 8;

// Punto exacto de la muerte, apoyado en el suelo que tenga debajo.
// undefined si ahí no se podría llegar: vacío, lava o dentro de un bloque.
export function exactSpot(dimension, location) {
  const { x, z } = location;
  const { min, max } = dimension.heightRange;
  if (location.y <= min || location.y + 1 >= max) return undefined;
  const hit = dimension.getBlockFromRay({ x, y: location.y + 0.1, z }, { x: 0, y: -1, z: 0 }, {
    maxDistance: GROUND_REACH,
    includePassableBlocks: false,
    includeLiquidBlocks: false,
  });
  // faceLocation.y es 0 en la cara superior de un bloque entero, y la altura real en losas y similares.
  const y = hit ? Math.min(hit.block.y + (hit.faceLocation.y || 1), location.y) : location.y;
  const feet = dimension.getBlock({ x, y: y + 0.1, z });
  const middle = dimension.getBlock({ x, y: y + 0.9, z });
  if (!feet || !middle || HARMFUL.test(feet.typeId) || HARMFUL.test(middle.typeId)) return undefined;
  if (!PASSABLE.test(middle.typeId) && !WATER.test(middle.typeId)) return undefined;
  return { x, y, z };
}

// `avoid`: posiciones ya ocupadas por tumbas.
export function searchSafeSpot(dimension, death, avoid = []) {
  return new Promise((resolve, reject) => {
    system.runJob(
      (function* () {
        try {
          resolve(yield* findSafeSpot(dimension, death, avoid));
        } catch (error) {
          reject(error);
        }
      })()
    );
  });
}

// Mantiene cargada la zona de la muerte mientras se trabaja en ella.
export function loadArea(id, dimension, death) {
  const areas = world.tickingAreaManager;
  if (areas.hasTickingArea(id)) areas.removeTickingArea(id);
  const loaded = areas.createTickingArea(id, {
    dimension,
    from: { x: death.x - FAR_RADIUS - 1, y: 0, z: death.z - FAR_RADIUS - 1 },
    to: { x: death.x + FAR_RADIUS + 1, y: 0, z: death.z + FAR_RADIUS + 1 },
  });
  const timeout = system.waitTicks(LOAD_TIMEOUT_TICKS).then(() => {
    throw new Error("la zona tardó demasiado en cargar");
  });
  return Promise.race([loaded, timeout]);
}

export function releaseArea(id) {
  const areas = world.tickingAreaManager;
  if (areas.hasTickingArea(id)) areas.removeTickingArea(id);
}
