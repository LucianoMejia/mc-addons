import {
  EntityComponentTypes,
  EquipmentSlot,
  ItemStack,
  ItemTypes,
  Player,
  StructureSaveMode,
  system,
  world,
} from "@minecraft/server";

const BUCKET = "minecraft:bucket";
const NAMESPACE = "mob_en_cubeta:";
// Cada mob atrapado se guarda entero en una estructura del mundo; la cubeta lleva su identificador.
const MOB_ID = "mob_en_cubeta:id";
const COOLDOWN_TICKS = 10;

const lastAction = new Map();

// Un clic puede llegar varias veces, y más si se mantiene pulsado: cada aviso alarga la espera,
// para que no se suelte el mob que se acaba de atrapar.
function isCoolingDown(player) {
  const elapsed = system.currentTick - (lastAction.get(player.id) ?? -COOLDOWN_TICKS);
  lastAction.set(player.id, system.currentTick);
  return elapsed < COOLDOWN_TICKS;
}

const bucketItemFor = (entity) => NAMESPACE + entity.typeId.replace("minecraft:", "");
const handOf = (player) => player.getComponent(EntityComponentTypes.Equippable);

// Agachado se siguen ordeñando como siempre.
const MILKABLE = new Set(["minecraft:cow", "minecraft:mooshroom", "minecraft:goat"]);

function wantsToCatch(player, target) {
  return (
    !(player.isSneaking && MILKABLE.has(target.typeId)) &&
    handOf(player).getEquipment(EquipmentSlot.Mainhand)?.typeId === BUCKET &&
    ItemTypes.get(bucketItemFor(target)) !== undefined
  );
}

// Al domesticarse, un mob cambia de componente; según la especie, el dueño está en uno u otro.
// Etiqueta con la que el addon Monturas apunta el dueño.
const OWNER_TAG = "monturas:dueno:";
const OWNER_COMPONENTS = [
  EntityComponentTypes.IsTamed,
  EntityComponentTypes.TameMount,
  EntityComponentTypes.Tameable,
];

function reasonNotToCatch(player, mob) {
  const ownerTag = mob.getTags().find((tag) => tag.startsWith(OWNER_TAG));
  const owner =
    ownerTag?.slice(OWNER_TAG.length) ??
    OWNER_COMPONENTS.map((id) => mob.getComponent(id)?.tamedToPlayerId).find(Boolean);
  if (owner && owner !== player.id) return "Ese mob es de otro jugador";
  if (mob.getComponent(EntityComponentTypes.Leashable)?.isLeashed) return "Quítale la rienda primero";
  if (mob.getComponent(EntityComponentTypes.Riding)) return "Bájalo primero de donde va montado";
  if (mob.getComponent(EntityComponentTypes.Rideable)?.getRiders().length > 0) return "Alguien lo está montando";
  return undefined;
}

function putInHand(player, filled) {
  const hand = handOf(player);
  const buckets = hand.getEquipment(EquipmentSlot.Mainhand);
  if (buckets.amount === 1) {
    hand.setEquipment(EquipmentSlot.Mainhand, filled);
    return;
  }
  buckets.amount--;
  hand.setEquipment(EquipmentSlot.Mainhand, buckets);
  const rest = player.getComponent(EntityComponentTypes.Inventory).container.addItem(filled);
  if (rest) player.dimension.spawnItem(rest, player.location);
}

// Guarda el mob con todos sus datos (vida, dueño, inventario, comercios...). Se sube un momento
// a lo alto del mundo para que la estructura no incluya a otros mobs que tenga al lado.
function storeMob(mob, id) {
  const { dimension } = mob;
  const origin = mob.location;
  const corner = { x: Math.floor(origin.x), y: dimension.heightRange.max - 4, z: Math.floor(origin.z) };
  mob.addTag(id);
  try {
    mob.teleport({ x: corner.x + 0.5, y: corner.y, z: corner.z + 0.5 });
    world.structureManager.createFromWorld(
      id,
      dimension,
      corner,
      { x: corner.x + 1, y: corner.y + 1, z: corner.z + 1 },
      { includeBlocks: false, includeEntities: true, saveMode: StructureSaveMode.World }
    );
  } catch (error) {
    mob.teleport(origin);
    mob.removeTag(id);
    throw error;
  }
}

function catchMob(player, mob) {
  if (!player.isValid || !mob.isValid || !wantsToCatch(player, mob) || isCoolingDown(player)) return;
  if (mob.getComponent(EntityComponentTypes.Health)?.currentValue <= 0) return;
  const reason = reasonNotToCatch(player, mob);
  if (reason) {
    player.onScreenDisplay.setActionBar(`§c${reason}`);
    return;
  }
  const id = `${NAMESPACE}${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
  const filled = new ItemStack(bucketItemFor(mob), 1);
  filled.setDynamicProperty(MOB_ID, id);
  const lore = [];
  if (mob.nameTag) lore.push(`§r§f${mob.nameTag}`);
  if (mob.hasComponent(EntityComponentTypes.IsBaby)) lore.push("§r§7Cría");
  lore.push("§r§7Úsala sobre un bloque para soltarlo");
  filled.setLore(lore);
  try {
    storeMob(mob, id);
  } catch (error) {
    console.warn(`No se pudo atrapar ${mob.typeId}: ${error}`);
    player.onScreenDisplay.setActionBar("§cAquí no se puede atrapar");
    return;
  }
  putInHand(player, filled);
  mob.remove();
  player.playSound("bucket.fill_fish");
}

const FACES = {
  Up: [0, 1, 0],
  Down: [0, -1, 0],
  North: [0, 0, -1],
  South: [0, 0, 1],
  West: [-1, 0, 0],
  East: [1, 0, 0],
};

function releaseMob(player, block, face) {
  const hand = handOf(player);
  const item = hand.getEquipment(EquipmentSlot.Mainhand);
  if (!item?.typeId.startsWith(NAMESPACE) || isCoolingDown(player)) return;
  const id = item.getDynamicProperty(MOB_ID);
  const { structureManager } = world;
  if (!id || !structureManager.get(id)) {
    player.onScreenDisplay.setActionBar("§cEsta cubeta está vacía");
    hand.setEquipment(EquipmentSlot.Mainhand, new ItemStack(BUCKET, 1));
    return;
  }
  const [dx, dy, dz] = FACES[face];
  const { dimension } = block;
  const spot = { x: block.x + dx, y: block.y + dy, z: block.z + dz };
  try {
    structureManager.place(id, dimension, spot, { includeBlocks: false, includeEntities: true });
  } catch (error) {
    console.warn(`No se pudo soltar ${item.typeId}: ${error}`);
  }
  // La cubeta solo se vacía cuando el mob ya está en el mundo.
  const [mob] = dimension.getEntities({ tags: [id], location: spot, maxDistance: 16 });
  if (!mob) {
    player.onScreenDisplay.setActionBar("§cAquí no se puede soltar");
    return;
  }
  mob.removeTag(id);
  structureManager.delete(id);
  hand.setEquipment(EquipmentSlot.Mainhand, new ItemStack(BUCKET, 1));
  player.playSound("bucket.empty_fish");
}

world.beforeEvents.playerInteractWithEntity.subscribe((event) => {
  const { player, target } = event;
  if (!wantsToCatch(player, target)) return;
  event.cancel = true;
  system.run(() => catchMob(player, target));
});

world.afterEvents.playerLeave.subscribe(({ playerId }) => lastAction.delete(playerId));

system.beforeEvents.startup.subscribe(({ itemComponentRegistry }) => {
  itemComponentRegistry.registerCustomComponent("mob_en_cubeta:soltar", {
    onUseOn: ({ source, block, blockFace }) => {
      if (source instanceof Player) releaseMob(source, block, blockFace);
    },
  });
});
