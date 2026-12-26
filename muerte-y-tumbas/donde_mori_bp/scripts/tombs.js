import { EntityComponentTypes, EquipmentSlot, ItemStack, system, world } from "@minecraft/server";
import { exactSpot, loadArea, releaseArea, searchSafeSpot } from "./safeSpot.js";

const TOMB_TYPE = "donde_mori:tumba";
const KEY_TYPE = "donde_mori:llave";
const TOMB_ID = "donde_mori:tumba_id";
// Cada tumba tiene un registro en el mundo: { owner, name, x, y, z, dimension, keyGiven }.
const RECORD_PREFIX = "donde_mori:tumba/";

const INVENTORY_SIZE = 36;
// Tras las 36 casillas del inventario, la tumba guarda la armadura y la mano secundaria.
const EQUIPMENT = [
  EquipmentSlot.Head,
  EquipmentSlot.Chest,
  EquipmentSlot.Legs,
  EquipmentSlot.Feet,
  EquipmentSlot.Offhand,
];

function readRecord(id) {
  const raw = world.getDynamicProperty(RECORD_PREFIX + id);
  return raw === undefined ? undefined : JSON.parse(raw);
}

function saveRecord(id, record) {
  world.setDynamicProperty(RECORD_PREFIX + id, record && JSON.stringify(record));
}

function allTombs() {
  return world
    .getDynamicPropertyIds()
    .filter((key) => key.startsWith(RECORD_PREFIX))
    .map((key) => {
      const id = key.slice(RECORD_PREFIX.length);
      return { id, ...readRecord(id) };
    });
}

export function tombSpots(dimensionId) {
  return allTombs().filter((tomb) => tomb.dimension === dimensionId);
}

const containerOf = (entity) => entity.getComponent(EntityComponentTypes.Inventory).container;

const isKey = (item) => item?.typeId === KEY_TYPE;

// Las llaves y lo que el juego conserva al morir se quedan con el jugador.
const goesToTomb = (item) => item !== undefined && !isKey(item) && !item.keepOnDeath;

function hasBelongings(player) {
  const inventory = containerOf(player);
  for (let slot = 0; slot < INVENTORY_SIZE; slot++) {
    if (goesToTomb(inventory.getItem(slot))) return true;
  }
  const equippable = player.getComponent(EntityComponentTypes.Equippable);
  return EQUIPMENT.some((slot) => goesToTomb(equippable.getEquipment(slot)));
}

function storeBelongings(player, tomb) {
  const inventory = containerOf(player);
  const storage = containerOf(tomb);
  for (let slot = 0; slot < INVENTORY_SIZE; slot++) {
    if (goesToTomb(inventory.getItem(slot))) inventory.moveItem(slot, slot, storage);
  }
  const equippable = player.getComponent(EntityComponentTypes.Equippable);
  EQUIPMENT.forEach((equipmentSlot, i) => {
    const item = equippable.getEquipment(equipmentSlot);
    if (!goesToTomb(item)) return;
    storage.setItem(INVENTORY_SIZE + i, item);
    equippable.setEquipment(equipmentSlot, undefined);
  });
}

// Devuelve cada cosa a su casilla si está libre, y si no a cualquier hueco. Lo que no quepa sigue en la tumba.
function takeBelongings(player, tomb) {
  const inventory = containerOf(player);
  const storage = containerOf(tomb);
  const equippable = player.getComponent(EntityComponentTypes.Equippable);
  for (let slot = 0; slot < INVENTORY_SIZE; slot++) {
    if (storage.getItem(slot) && !inventory.getItem(slot)) storage.moveItem(slot, slot, inventory);
  }
  EQUIPMENT.forEach((equipmentSlot, i) => {
    const item = storage.getItem(INVENTORY_SIZE + i);
    if (!item || equippable.getEquipment(equipmentSlot)) return;
    if (equippable.setEquipment(equipmentSlot, item)) storage.setItem(INVENTORY_SIZE + i, undefined);
  });
  let left = 0;
  for (let slot = 0; slot < storage.size; slot++) {
    if (storage.getItem(slot) && storage.transferItem(slot, inventory)) left++;
  }
  return left;
}

function createKey(id, tomb) {
  const key = new ItemStack(KEY_TYPE, 1);
  key.setDynamicProperty(TOMB_ID, id);
  key.setLore([`§7Tumba de ${tomb.name}`, `§7X ${tomb.x}, Y ${tomb.y}, Z ${tomb.z}`]);
  return key;
}

function keySlots(player, id) {
  const inventory = containerOf(player);
  const slots = [];
  for (let slot = 0; slot < inventory.size; slot++) {
    const item = inventory.getItem(slot);
    if (isKey(item) && item.getDynamicProperty(TOMB_ID) === id) slots.push(slot);
  }
  return slots;
}

// Entrega las llaves que le falten al jugador; con onlyNew, solo las que aún no se le dieron.
export function giveKeys(player, onlyNew = false) {
  let given = 0;
  for (const { id, ...tomb } of allTombs()) {
    if (tomb.owner !== player.id || (onlyNew && tomb.keyGiven) || keySlots(player, id).length > 0) continue;
    const rest = containerOf(player).addItem(createKey(id, tomb));
    if (rest) player.dimension.spawnItem(rest, player.location);
    saveRecord(id, { ...tomb, keyGiven: true });
    given++;
  }
  return given;
}

function giveNewKeys(player) {
  if (giveKeys(player, true) > 0) {
    player.sendMessage("§eTus cosas están en tu tumba.§r Ábrela con la llave que tienes. Si la pierdes, escribe /llave.");
  }
}

const isAlive = (player) => player.getComponent(EntityComponentTypes.Health)?.currentValue > 0;

async function findTombPlace(dimension, death, location, areaId) {
  const exact = exactSpot(dimension, location);
  if (exact) return exact;
  const loading = loadArea(areaId, dimension, death);
  loading.catch(() => {});
  const taken = tombSpots(death.dimension);
  // Lo cercano ya está cargado porque el jugador acaba de morir ahí; lo lejano puede no estarlo.
  let spot = await searchSafeSpot(dimension, death, taken);
  if (!spot) {
    await loading;
    spot = await searchSafeSpot(dimension, death, taken);
  }
  return spot && { x: spot.x + 0.5, y: spot.y, z: spot.z + 0.5 };
}

// Crea la tumba donde murió el jugador y devuelve su posición, o undefined si no hubo tumba.
// Con keepInventory activo el jugador conserva sus cosas hasta que la tumba existe,
// así que si algo falla por el camino no se pierde nada.
export async function buryPlayer(player, death, location) {
  if (!hasBelongings(player)) return undefined;
  const id = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
  const areaId = `donde_mori:tumba:${id}`;
  try {
    const dimension = world.getDimension(death.dimension);
    const place = await findTombPlace(dimension, death, location, areaId);
    if (!player.isValid) return undefined;
    if (!place) {
      player.sendMessage("§eNo había sitio para una tumba, así que conservas tus cosas.");
      return undefined;
    }
    const tomb = dimension.spawnEntity(TOMB_TYPE, place);
    tomb.nameTag = `Tumba de ${player.name}`;
    tomb.setDynamicProperty(TOMB_ID, id);
    const spot = { x: Math.floor(place.x), y: Math.floor(place.y), z: Math.floor(place.z) };
    saveRecord(id, { owner: player.id, name: player.name, ...spot, dimension: death.dimension, keyGiven: false });
    storeBelongings(player, tomb);
    // Si ya reapareció mientras se buscaba sitio, la llave se entrega ahora.
    if (isAlive(player)) giveNewKeys(player);
    return spot;
  } catch (error) {
    console.warn(`No se pudo crear la tumba: ${error}`);
    return undefined;
  } finally {
    releaseArea(areaId);
  }
}

// Dos muertes en el mismo punto dejan tumbas encimadas: se abre la que corresponda a la llave.
function matchingTomb(player, touched) {
  const nearby = touched.dimension.getEntities({ type: TOMB_TYPE, location: touched.location, maxDistance: 1.5 });
  return (
    [touched, ...nearby].find((tomb) => keySlots(player, tomb.getDynamicProperty(TOMB_ID)).length > 0) ?? touched
  );
}

function openTomb(player, touched) {
  if (!player.isValid || !touched.isValid) return;
  const tomb = matchingTomb(player, touched);
  const id = tomb.getDynamicProperty(TOMB_ID);
  const slots = keySlots(player, id);
  if (slots.length === 0) {
    player.onScreenDisplay.setActionBar(`§c${tomb.nameTag}: necesitas su llave`);
    player.playSound("random.door_close");
    return;
  }
  // Si la llave ocupa la casilla de algo guardado, se aparta para que todo vuelva a su sitio.
  const inventory = containerOf(player);
  const storage = containerOf(tomb);
  for (const slot of slots) {
    if (!storage.getItem(slot)) continue;
    for (let free = 0; free < INVENTORY_SIZE; free++) {
      if (inventory.getItem(free) || storage.getItem(free)) continue;
      inventory.moveItem(slot, free, inventory);
      break;
    }
  }
  const left = takeBelongings(player, tomb);
  if (left > 0) {
    player.sendMessage(`§eNo te cabe todo:§r quedan ${left} montones en la tumba. Haz sitio y vuelve a abrirla.`);
    return;
  }
  for (const slot of keySlots(player, id)) inventory.setItem(slot, undefined);
  saveRecord(id, undefined);
  tomb.dimension.spawnParticle("minecraft:totem_particle", tomb.location);
  tomb.remove();
  player.playSound("random.levelup");
  player.sendMessage("§aRecuperaste tus cosas.");
}

world.afterEvents.worldLoad.subscribe(() => {
  world.gameRules.keepInventory = true;
});

// Nada puede romper una tumba, ni siquiera /kill.
world.beforeEvents.entityHurt.subscribe(
  (event) => {
    event.cancel = true;
  },
  { entityFilter: { type: TOMB_TYPE } }
);

world.afterEvents.playerSpawn.subscribe(({ player }) => giveNewKeys(player));

world.beforeEvents.playerInteractWithEntity.subscribe((event) => {
  if (event.target.typeId !== TOMB_TYPE) return;
  event.cancel = true;
  const { player, target } = event;
  system.run(() => openTomb(player, target));
});

// Golpearla también la abre: en pantallas táctiles es lo que ocurre al tocarla.
world.afterEvents.entityHitEntity.subscribe(
  ({ damagingEntity, hitEntity }) => {
    if (hitEntity.typeId === TOMB_TYPE) openTomb(damagingEntity, hitEntity);
  },
  { entityTypes: ["minecraft:player"] }
);
