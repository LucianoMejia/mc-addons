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
// Soporte sin cuerpo que enseña dos objetos asomando por la mochila abierta.
const SHOWCASE = "mochilas:muestra";
// Contenedor invisible que acompaña al jugador para abrir la mochila sin ponerla en el suelo.
const CARRIER = "mochilas:bolsa";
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

// Los mismos nombres que muestran los objetos, en el orden de `COLORS`.
const NAMES = [
  "Mochila grande",
  "Mochila blanca",
  "Mochila gris claro",
  "Mochila gris",
  "Mochila negra",
  "Mochila marrón",
  "Mochila roja",
  "Mochila naranja",
  "Mochila amarilla",
  "Mochila lima",
  "Mochila verde",
  "Mochila cian",
  "Mochila azul claro",
  "Mochila azul",
  "Mochila morada",
  "Mochila magenta",
  "Mochila rosa",
];

const itemTypeFor = (color) => (color === 0 ? BACKPACK : `${BACKPACK}_${COLORS[color]}`);
const colorOfItem = (item) => COLORS.findIndex((_, color) => itemTypeFor(color) === item?.typeId);
// Es también el título de la ventana: el nombre del yunque o, si no tiene, el del objeto.
const nameOfItem = (item) => item.nameTag ?? NAMES[colorOfItem(item)];
const colorOfDye = (item) => COLORS.findIndex((name) => name && item?.typeId === `minecraft:${name}_dye`);

const lastAction = new Map();

// Un clic puede llegar varias veces, y más si se mantiene pulsado: cada aviso alarga la espera,
// para que la mochila no se ponga y se recoja sin parar.
function isCoolingDown(player) {
  const elapsed = system.currentTick - (lastAction.get(player.id) ?? -COOLDOWN_TICKS);
  lastAction.set(player.id, system.currentTick);
  return elapsed < COOLDOWN_TICKS;
}

const newId = () => `${CONTENTS_ID}${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const loreFor = (used, size) => (used > 0 ? [`§r§7${used} de ${size} casillas ocupadas`] : []);
const equipmentOf = (player) => player.getComponent(EntityComponentTypes.Equippable);

const containerOf = (entity) => entity.getComponent(EntityComponentTypes.Inventory).container;

// Lo alto del mundo, donde una estructura no incluye nada de alrededor.
const cornerAbove = (dimension, { x, z }) => ({
  x: Math.floor(x),
  y: dimension.heightRange.max - 4,
  z: Math.floor(z),
});

function storeBackpack(backpack, id) {
  const { dimension } = backpack;
  const origin = backpack.location;
  const corner = cornerAbove(dimension, origin);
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
  if (backpack.nameTag && !NAMES.includes(backpack.nameTag)) item.nameTag = backpack.nameTag;
  const contents = containerOf(backpack);
  const used = contents.size - contents.emptySlotsCount;
  if (used > 0) {
    const id = newId();
    try {
      storeBackpack(backpack, id);
    } catch (error) {
      console.warn(`No se pudo recoger la mochila: ${error}`);
      player.onScreenDisplay.setActionBar("§cAquí no se puede recoger");
      return;
    }
    item.setDynamicProperty(CONTENTS_ID, id);
    item.setLore(loreFor(used, contents.size));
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
  return backpack;
}

function putDown(player, block, face) {
  finishCarried(player);
  const hand = equipmentOf(player);
  const item = hand.getEquipment(EquipmentSlot.Mainhand);
  const color = colorOfItem(item);
  if (color < 0 || isOpenInHand(item.getDynamicProperty(CONTENTS_ID)) || isCoolingDown(player)) return;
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
  if (id) {
    world.structureManager.delete(id);
    knownContents.delete(id);
  }
  backpack.nameTag = nameOfItem(item);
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
  const hand = equipmentOf(player);
  const item = hand.getEquipment(EquipmentSlot.Mainhand);
  const color = colorOfDye(item);
  if (color < 0 || backpack.getProperty(COLOR) === color) return;
  if (!backpack.nameTag || NAMES.includes(backpack.nameTag)) backpack.nameTag = NAMES[color];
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

// Mochila que cada jugador puede abrir sin soltarla. El contenido vive en la estructura: se copia al
// contenedor al empuñarla, para que la ventana salga ya llena, y se vuelve a guardar con cada cambio.
const carried = new Map();

// Último contenido leído o guardado de cada mochila. Cambia de objeto en cada cambio, y así se sabe
// si lo que ya tiene un contenedor sigue al día.
const knownContents = new Map();
const NOTHING = [];

// Puesta se ve en la espalda en cualquiera de los dos; la mano izquierda deja libre la pechera.
const WORN_SLOTS = [EquipmentSlot.Chest, EquipmentSlot.Offhand];

const isOpenInHand = (id) => id !== undefined && [...carried.values()].some((session) => session.id === id);

const itemsIn = (container) => Array.from({ length: container.size }, (_, slot) => container.getItem(slot));

function readContents(id, dimension, location) {
  const known = knownContents.get(id);
  if (known) return known;
  if (!world.structureManager.get(id)) return NOTHING;
  const backpack = restoreBackpack(id, dimension, cornerAbove(dimension, location));
  if (!backpack) return undefined;
  const items = itemsIn(containerOf(backpack));
  backpack.remove();
  knownContents.set(id, items);
  return items;
}

function writeContents(id, contents, dimension, location) {
  const { structureManager } = world;
  if (contents.emptySlotsCount === contents.size) {
    structureManager.delete(id);
    knownContents.delete(id);
    return;
  }
  const backpack = dimension.spawnEntity(BACKPACK, cornerAbove(dimension, location));
  try {
    const copy = containerOf(backpack);
    for (let slot = 0; slot < contents.size; slot++) copy.setItem(slot, contents.getItem(slot));
    structureManager.delete(id);
    knownContents.delete(id);
    storeBackpack(backpack, id);
    knownContents.set(id, itemsIn(contents));
  } finally {
    backpack.remove();
  }
}

const summaryOf = (container) => {
  let summary = "";
  for (let slot = 0; slot < container.size; slot++) {
    const item = container.getItem(slot);
    summary += item ? `${item.typeId}*${item.amount},` : ",";
  }
  return summary;
};

// Una mochila guardada dentro de sí misma se perdería, así que vuelve al jugador.
function returnItself(player, { id, entity }) {
  const contents = containerOf(entity);
  for (let slot = 0; slot < contents.size; slot++) {
    const item = contents.getItem(slot);
    if (item?.getDynamicProperty(CONTENTS_ID) !== id) continue;
    contents.setItem(slot, undefined);
    const rest = containerOf(player).addItem(item);
    if (rest) player.dimension.spawnItem(rest, player.location);
    player.onScreenDisplay.setActionBar("§cLa mochila no cabe dentro de sí misma");
  }
}

function save(session) {
  const { entity, id } = session;
  const contents = containerOf(entity);
  writeContents(id, contents, entity.dimension, entity.location);
  session.summary = summaryOf(contents);
}

function updateLore(player, id, lore) {
  const inventory = containerOf(player);
  for (let slot = 0; slot < inventory.size; slot++) {
    const item = inventory.getItem(slot);
    if (item?.getDynamicProperty(CONTENTS_ID) !== id) continue;
    item.setLore(lore);
    inventory.setItem(slot, item);
    return;
  }
  const equipment = equipmentOf(player);
  for (const slot of WORN_SLOTS) {
    const worn = equipment.getEquipment(slot);
    if (worn?.getDynamicProperty(CONTENTS_ID) !== id) continue;
    worn.setLore(lore);
    equipment.setEquipment(slot, worn);
    return;
  }
}

function discard(playerId) {
  const session = carried.get(playerId);
  carried.delete(playerId);
  if (session?.entity.isValid) session.entity.remove();
}

function fill(session, id, player) {
  const items = id ? readContents(id, player.dimension, player.location) : NOTHING;
  if (!items) return false;
  if (session.items === items) return true;
  const contents = containerOf(session.entity);
  contents.clearAll();
  items.forEach((item, slot) => contents.setItem(slot, item));
  session.items = items;
  return true;
}

function openCarried(player, entity) {
  const session = carried.get(player.id);
  if (session?.entity.id !== entity.id) {
    entity.remove();
    return;
  }
  if (session.id) {
    session.isClosing = false;
    return;
  }
  const equipment = equipmentOf(player);
  const item = equipment.getEquipment(session.slot);
  const id = item?.getDynamicProperty(CONTENTS_ID) ?? newId();
  if (colorOfItem(item) < 0 || isOpenInHand(id)) {
    discard(player.id);
    return;
  }
  if (!fill(session, id, player)) {
    discard(player.id);
    player.onScreenDisplay.setActionBar("§cAquí no se puede abrir la mochila");
    return;
  }
  if (item.getDynamicProperty(CONTENTS_ID) !== id) {
    item.setDynamicProperty(CONTENTS_ID, id);
    equipment.setEquipment(session.slot, item);
  }
  // El nombre flotaría sobre el jugador, así que solo lo lleva abierta, como título de la ventana.
  // La que se llama igual que la entidad no lo necesita.
  const name = nameOfItem(item);
  if (name !== NAMES[0]) entity.nameTag = name;
  session.id = id;
  session.openedAt = system.currentTick;
  session.summary = summaryOf(containerOf(entity));
  player.playSound("bundle.insert");
}

function closeCarried(player, session) {
  returnItself(player, session);
  save(session);
  const contents = containerOf(session.entity);
  updateLore(player, session.id, loreFor(contents.size - contents.emptySlotsCount, contents.size));
  discard(player.id);
  player.playSound("armor.equip_leather");
}

// Si va a usar la mochila de otra forma es que ya cerró la ventana.
function finishCarried(player) {
  const session = carried.get(player.id);
  if (session?.id && session.entity.isValid) closeCarried(player, session);
}

const REACH = 6;

const aimsAtNothing = (player) =>
  !player.getBlockFromViewDirection({ maxDistance: REACH }) &&
  player.getEntitiesFromViewDirection({ maxDistance: REACH, excludeTypes: [CARRIER] }).length === 0;

// La de la mano se abre de pie, porque agachado se pone; la de la espalda, con la mano vacía y al aire.
function slotToOpen(player) {
  const equipment = equipmentOf(player);
  const held = equipment.getEquipment(EquipmentSlot.Mainhand);
  if (colorOfItem(held) >= 0) return player.isSneaking ? undefined : EquipmentSlot.Mainhand;
  if (held) return undefined;
  const worn = WORN_SLOTS.find((slot) => colorOfItem(equipment.getEquipment(slot)) >= 0);
  return worn && aimsAtNothing(player) ? worn : undefined;
}

// Va a la altura de los ojos y un poco por delante del movimiento, para que el clic siempre le dé.
function followSpot(player) {
  const eyes = player.getHeadLocation();
  const speed = player.getVelocity();
  return { x: eyes.x + speed.x * 3, y: eyes.y + speed.y * 3, z: eyes.z + speed.z * 3 };
}

// Quieto no se recoloca, para que el cliente siempre lo tenga en su sitio.
function follow(entity, player) {
  const spot = followSpot(player);
  const { x, y, z } = entity.location;
  if (Math.hypot(spot.x - x, spot.y - y, spot.z - z) > 0.2) entity.teleport(spot);
}

// Tras el clic la cámara aún puede moverse un instante mientras llega la ventana.
const SETTLE_TICKS = 10;

// Con la ventana abierta no se puede caminar, mirar a otro lado ni cambiar de postura: si lo hace, ya la cerró.
function hasMoved(player, session) {
  const { x, y } = player.inputInfo.getMovementVector();
  const view = player.getRotation();
  const isSettling = system.currentTick - session.openedAt < SETTLE_TICKS;
  if (isSettling || !session.view) {
    session.view = view;
    session.isSneaking = player.isSneaking;
    return false;
  }
  return (
    x !== 0 ||
    y !== 0 ||
    Math.abs(view.x - session.view.x) > 1 ||
    Math.abs(view.y - session.view.y) > 1 ||
    player.isSneaking !== session.isSneaking
  );
}

function updateCarried(player) {
  const session = carried.get(player.id);
  if (session && !session.entity.isValid) {
    carried.delete(player.id);
    return;
  }
  if (session?.id) {
    if (session.isClosing || hasMoved(player, session) || session.entity.dimension.id !== player.dimension.id) {
      closeCarried(player, session);
      return;
    }
    returnItself(player, session);
    if (summaryOf(containerOf(session.entity)) !== session.summary) save(session);
    follow(session.entity, player);
    return;
  }
  const slot = slotToOpen(player);
  if (session && (slot !== session.slot || session.entity.dimension.id !== player.dimension.id)) discard(player.id);
  if (!slot) return;
  let current = carried.get(player.id);
  if (current) {
    follow(current.entity, player);
  } else {
    current = { entity: player.dimension.spawnEntity(CARRIER, followSpot(player)), slot };
    carried.set(player.id, current);
  }
  const item = equipmentOf(player).getEquipment(slot);
  const id = item.getDynamicProperty(CONTENTS_ID);
  if (!isOpenInHand(id)) fill(current, id, player);
}

system.runInterval(() => {
  for (const player of world.getAllPlayers()) {
    try {
      updateCarried(player);
    } catch (error) {
      console.warn(`Mochila de ${player.name}: ${error}`);
    }
  }
});

function wear(player) {
  finishCarried(player);
  const equipment = equipmentOf(player);
  const item = equipment.getEquipment(EquipmentSlot.Mainhand);
  if (colorOfItem(item) < 0 || isCoolingDown(player)) return;
  const slot = WORN_SLOTS.find((candidate) => !equipment.getEquipment(candidate));
  if (!slot) {
    player.onScreenDisplay.setActionBar("§cTienes ocupadas la pechera y la mano izquierda");
    return;
  }
  equipment.setEquipment(slot, item);
  equipment.setEquipment(EquipmentSlot.Mainhand, undefined);
  player.playSound("armor.equip_leather");
  player.onScreenDisplay.setActionBar("Para abrirla: con la mano vacía, mira al aire y haz clic derecho");
}

// Agachado: sobre un bloque la pone en el suelo y al aire se la cuelga en la espalda.
function useSneaking(player) {
  const aimed = player.getBlockFromViewDirection({ maxDistance: REACH });
  if (aimed) putDown(player, aimed.block, aimed.face);
  else wear(player);
}

const viewers = new Map();

// Objetos que asoman de cada mochila abierta en el suelo. Son copias que solo se ven.
const showcases = new Map();
const SHOWCASE_ROWS = 2;
const HANDS = ["slot.weapon.mainhand", "slot.weapon.offhand"];

function hideItems(backpackId) {
  for (const holder of showcases.get(backpackId)?.holders ?? []) if (holder.isValid) holder.remove();
  showcases.delete(backpackId);
}

function showItems(backpack) {
  const contents = containerOf(backpack);
  const types = new Set();
  for (let slot = 0; slot < contents.size && types.size < SHOWCASE_ROWS * HANDS.length; slot++) {
    const item = contents.getItem(slot);
    if (item) types.add(item.typeId);
  }
  const summary = [...types].join();
  if (showcases.get(backpack.id)?.summary === summary) return;
  hideItems(backpack.id);
  const shown = [...types];
  const holders = [];
  showcases.set(backpack.id, { summary, holders });
  for (let row = 0; row * HANDS.length < shown.length; row++) {
    const holder = backpack.dimension.spawnEntity(SHOWCASE, backpack.location);
    holders.push(holder);
    holder.setProperty("mochilas:fila", row);
    holder.teleport(backpack.location, { rotation: backpack.getRotation() });
    HANDS.forEach((hand, i) => {
      const type = shown[row * HANDS.length + i];
      if (type) holder.runCommand(`replaceitem entity @s ${hand} 0 ${type}`);
    });
  }
}

system.runInterval(() => {
  for (const id of new Set([...viewers.keys(), ...showcases.keys()])) {
    const backpack = world.getEntity(id);
    if (backpack?.isValid && backpack.getProperty(OPEN)) showItems(backpack);
    else hideItems(id);
  }
}, 5);

// `viewers` guarda quién tiene abierta cada mochila, para cerrar la tapa cuando sale el último.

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
  if (target.typeId === CARRIER) {
    if (carried.get(player.id)?.entity.id !== target.id) {
      event.cancel = true;
    } else if (player.isSneaking && colorOfItem(event.itemStack) >= 0) {
      event.cancel = true;
      system.run(() => useSneaking(player));
    }
    return;
  }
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
  if (!entity.isValid) return;
  if (entity.typeId === BACKPACK) setViewing(entity, openSource.entity?.id, true);
  if (entity.typeId === CARRIER && openSource.entity instanceof Player) openCarried(openSource.entity, entity);
});

world.afterEvents.entityContainerClosed.subscribe(({ entity, closeSource }) => {
  if (!entity.isValid) return;
  if (entity.typeId === BACKPACK) setViewing(entity, closeSource.entity?.id, false);
  const session = carried.get(closeSource.entity?.id);
  if (session?.entity.id === entity.id) session.isClosing = true;
});

// Si el servidor se apagó con una mochila abierta, al volver a cargarla se cierra.
world.afterEvents.entityLoad.subscribe(({ entity }) => {
  if (!entity.isValid || entity.typeId !== BACKPACK) return;
  if (!viewers.has(entity.id)) entity.setProperty(OPEN, false);
  if (!entity.nameTag) entity.nameTag = NAMES[entity.getProperty(COLOR)];
});

// Golpearla agachado también la recoge: en pantallas táctiles es lo que ocurre al tocarla.
world.afterEvents.entityHitEntity.subscribe(
  ({ damagingEntity, hitEntity }) => {
    if (hitEntity.typeId === BACKPACK) pickUp(damagingEntity, hitEntity);
  },
  { entityTypes: ["minecraft:player"] }
);

// Nada puede romper una mochila, ni siquiera /kill.
world.beforeEvents.entityHurt.subscribe(
  (event) => {
    event.cancel = true;
  },
  { entityFilter: { families: ["mochila"] } }
);

// Cada cambio ya quedó guardado, así que al salir basta con quitar el contenedor.
world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  lastAction.delete(playerId);
  discard(playerId);
});

// Al recargar los scripts quedan sueltos los contenedores anteriores; lo que tenían ya está guardado.
system.run(() => {
  for (const dimension of ["overworld", "nether", "the_end"].map((id) => world.getDimension(id)))
    for (const type of [CARRIER, SHOWCASE]) for (const entity of dimension.getEntities({ type })) entity.remove();
});

system.beforeEvents.startup.subscribe(({ itemComponentRegistry }) => {
  itemComponentRegistry.registerCustomComponent("mochilas:colocar", {
    onUseOn: ({ source, block, blockFace }) => {
      if (source instanceof Player && source.isSneaking) putDown(source, block, blockFace);
    },
    onUse: ({ source }) => {
      if (source.isSneaking && !source.getBlockFromViewDirection({ maxDistance: REACH })) wear(source);
    },
  });
});
