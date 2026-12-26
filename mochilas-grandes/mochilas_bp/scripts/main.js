import {
  EntityComponentTypes,
  EquipmentSlot,
  GameMode,
  ItemStack,
  Player,
  StructureSaveMode,
  system,
  world,
} from "@minecraft/server";

const BACKPACK = "mochilas:mochila";
// Una mochila recogida se guarda entera en una estructura del mundo; el objeto lleva su identificador.
const CONTENTS_ID = "mochilas:id";
const COOLDOWN_TICKS = 10;

const COLOR = "mochilas:color";
const OPEN = "mochilas:abierta";
// El orden es el mismo que el de las texturas del paquete de recursos; 0 es el cuero natural.
const COLORS = [
  "",
  "white",
  "light_gray",
  "gray",
  "black",
  "brown",
  "red",
  "orange",
  "yellow",
  "lime",
  "green",
  "cyan",
  "light_blue",
  "blue",
  "purple",
  "magenta",
  "pink",
];

const itemTypeFor = (color) => (color === 0 ? BACKPACK : `${BACKPACK}_${COLORS[color]}`);
const colorOfItem = (item) => COLORS.findIndex((_, color) => itemTypeFor(color) === item?.typeId);
const colorOfDye = (item) => COLORS.findIndex((name) => name && item?.typeId === `minecraft:${name}_dye`);

const lastAction = new Map();

// Un clic puede llegar varias veces, y más si se mantiene pulsado: cada aviso alarga la espera,
// para que la mochila no se ponga y se recoja sin parar.
function isCoolingDown(player) {
  const elapsed = system.currentTick - (lastAction.get(player.id) ?? -COOLDOWN_TICKS);
  lastAction.set(player.id, system.currentTick);
  return elapsed < COOLDOWN_TICKS;
}

const containerOf = (entity) => entity.getComponent(EntityComponentTypes.Inventory).container;

// Se sube un momento a lo alto del mundo para que la estructura no incluya nada de alrededor.
function storeBackpack(backpack, id) {
  const { dimension } = backpack;
  const origin = backpack.location;
  const corner = { x: Math.floor(origin.x), y: dimension.heightRange.max - 4, z: Math.floor(origin.z) };
  backpack.addTag(id);
  try {
    backpack.teleport({ x: corner.x + 0.5, y: corner.y, z: corner.z + 0.5 });
    world.structureManager.createFromWorld(
      id,
      dimension,
      corner,
      { x: corner.x + 1, y: corner.y + 1, z: corner.z + 1 },
      { includeBlocks: false, includeEntities: true, saveMode: StructureSaveMode.World }
    );
  } catch (error) {
    backpack.teleport(origin);
    backpack.removeTag(id);
    throw error;
  }
}

function pickUp(player, backpack) {
  if (!player.isValid || !backpack.isValid || !player.isSneaking || isCoolingDown(player)) return;
  const item = new ItemStack(itemTypeFor(backpack.getProperty(COLOR)), 1);
  if (backpack.nameTag) item.nameTag = backpack.nameTag;
  const contents = containerOf(backpack);
  const used = contents.size - contents.emptySlotsCount;
  if (used > 0) {
    const id = `${CONTENTS_ID}${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
    try {
      storeBackpack(backpack, id);
    } catch (error) {
      console.warn(`No se pudo recoger la mochila: ${error}`);
      player.onScreenDisplay.setActionBar("§cAquí no se puede recoger");
      return;
    }
    item.setDynamicProperty(CONTENTS_ID, id);
    item.setLore([`§r§7${used} de ${contents.size} casillas ocupadas`]);
  }
  backpack.remove();
  const rest = containerOf(player).addItem(item);
  if (rest) player.dimension.spawnItem(rest, player.location);
  player.playSound("armor.equip_leather");
}

const FACES = {
  Up: [0, 1, 0],
  Down: [0, -1, 0],
  North: [0, 0, -1],
  South: [0, 0, 1],
  West: [-1, 0, 0],
  East: [1, 0, 0],
};

function restoreBackpack(id, dimension, spot) {
  const { structureManager } = world;
  try {
    structureManager.place(id, dimension, spot, { includeBlocks: false, includeEntities: true });
  } catch (error) {
    console.warn(`No se pudo colocar la mochila: ${error}`);
  }
  const [backpack] = dimension.getEntities({ type: BACKPACK, tags: [id], location: spot, maxDistance: 4 });
  if (!backpack) return undefined;
  backpack.removeTag(id);
  structureManager.delete(id);
  return backpack;
}

function putDown(player, block, face) {
  const hand = player.getComponent(EntityComponentTypes.Equippable);
  const item = hand.getEquipment(EquipmentSlot.Mainhand);
  const color = colorOfItem(item);
  if (color < 0 || isCoolingDown(player)) return;
  const [dx, dy, dz] = FACES[face];
  const { dimension } = block;
  const spot = { x: block.x + dx, y: block.y + dy, z: block.z + dz };
  const id = item.getDynamicProperty(CONTENTS_ID);
  const center = { x: spot.x + 0.5, y: spot.y, z: spot.z + 0.5 };
  // Sin contenido guardado, o si es una copia de una mochila ya colocada, sale vacía.
  const backpack =
    id && world.structureManager.get(id)
      ? restoreBackpack(id, dimension, spot)
      : dimension.spawnEntity(BACKPACK, center);
  if (!backpack) {
    player.onScreenDisplay.setActionBar("§cAquí no se puede poner la mochila");
    return;
  }
  backpack.nameTag = item.nameTag ?? "";
  backpack.setProperty(COLOR, color);
  backpack.setProperty(OPEN, false);
  // El bolsillo queda mirando al jugador, en ángulo recto.
  const yaw = Math.round((player.getRotation().y + 180) / 90) * 90;
  backpack.teleport(center, { rotation: { x: 0, y: yaw } });
  hand.setEquipment(EquipmentSlot.Mainhand, undefined);
  player.playSound("armor.equip_leather");
  player.onScreenDisplay.setActionBar("Tócala para abrirla. Agáchate y tócala para recogerla");
  // El cliente necesita un momento para recibir la mochila antes de poder animarla.
  system.runTimeout(() => {
    if (backpack.isValid) backpack.playAnimation("animation.mochilas.poner");
  }, 2);
}

function dye(player, backpack) {
  if (!player.isValid || !backpack.isValid || isCoolingDown(player)) return;
  const hand = player.getComponent(EntityComponentTypes.Equippable);
  const item = hand.getEquipment(EquipmentSlot.Mainhand);
  const color = colorOfDye(item);
  if (color < 0 || backpack.getProperty(COLOR) === color) return;
  backpack.setProperty(COLOR, color);
  backpack.playAnimation("animation.mochilas.tenir");
  backpack.dimension.playSound("sign.dye.use", backpack.location);
  if (player.getGameMode() === GameMode.Creative) return;
  if (item.amount > 1) {
    item.amount--;
    hand.setEquipment(EquipmentSlot.Mainhand, item);
  } else {
    hand.setEquipment(EquipmentSlot.Mainhand, undefined);
  }
}

// Quién tiene abierta cada mochila, para cerrar la tapa cuando sale el último.
const viewers = new Map();

function setViewing(backpack, viewer, isViewing) {
  const current = viewers.get(backpack.id) ?? new Set();
  if (isViewing) current.add(viewer);
  else current.delete(viewer);
  if (current.size > 0) viewers.set(backpack.id, current);
  else viewers.delete(backpack.id);
  const open = current.size > 0;
  if (backpack.getProperty(OPEN) === open) return;
  backpack.setProperty(OPEN, open);
  backpack.dimension.playSound(open ? "bundle.insert" : "armor.equip_leather", backpack.location);
}

world.beforeEvents.playerInteractWithEntity.subscribe((event) => {
  const { player, target } = event;
  if (target.typeId !== BACKPACK) return;
  if (player.isSneaking) {
    event.cancel = true;
    system.run(() => pickUp(player, target));
  } else if (colorOfDye(event.itemStack) >= 0) {
    event.cancel = true;
    system.run(() => dye(player, target));
  }
});

world.afterEvents.entityContainerOpened.subscribe(({ entity, openSource }) => {
  if (entity.isValid && entity.typeId === BACKPACK) setViewing(entity, openSource.entity?.id, true);
});

world.afterEvents.entityContainerClosed.subscribe(({ entity, closeSource }) => {
  if (entity.isValid && entity.typeId === BACKPACK) setViewing(entity, closeSource.entity?.id, false);
});

// Si el servidor se apagó con una mochila abierta, al volver a cargarla se cierra.
world.afterEvents.entityLoad.subscribe(({ entity }) => {
  if (entity.isValid && entity.typeId === BACKPACK && !viewers.has(entity.id)) entity.setProperty(OPEN, false);
});

// Golpearla agachado también la recoge: en pantallas táctiles es lo que ocurre al tocarla.
world.afterEvents.entityHitEntity.subscribe(
  ({ damagingEntity, hitEntity }) => {
    if (hitEntity.typeId === BACKPACK) pickUp(damagingEntity, hitEntity);
  },
  { entityTypes: ["minecraft:player"] }
);

// Nada puede romper una mochila puesta, ni siquiera /kill.
world.beforeEvents.entityHurt.subscribe(
  (event) => {
    event.cancel = true;
  },
  { entityFilter: { type: BACKPACK } }
);

world.afterEvents.playerLeave.subscribe(({ playerId }) => lastAction.delete(playerId));

system.beforeEvents.startup.subscribe(({ itemComponentRegistry }) => {
  itemComponentRegistry.registerCustomComponent("mochilas:colocar", {
    onUseOn: ({ source, block, blockFace }) => {
      if (source instanceof Player) putDown(source, block, blockFace);
    },
  });
});
