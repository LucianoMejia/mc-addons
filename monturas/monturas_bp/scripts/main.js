import { ButtonState, EntityComponentTypes, EquipmentSlot, GameMode, InputButton, ItemStack, Player, system, world } from "@minecraft/server";
import { isMount, mountOf } from "./habilidades.js";
import { isAquatic, isPiloted, steer } from "./pilotaje.js";
import "./voladores.js";

const TREAT = "monturas:golosina";
const SADDLE = "minecraft:saddle";
const SADDLED = "monturas:ensillada";
// El dueño va en una etiqueta para que se conserve al guardar la criatura y otros addons puedan leerla.
const OWNER_TAG = "monturas:dueno:";
const TAME_CHANCE = 0.4;

const isOurs = (entity) => entity.getProperty(SADDLED) !== undefined;
const isBaby = (entity) => entity.hasComponent(EntityComponentTypes.IsBaby);
const say = (player, text) => player.onScreenDisplay.setActionBar(text);

function ownerOf(entity) {
  const tag = entity.getTags().find((name) => name.startsWith(OWNER_TAG));
  if (tag) return tag.slice(OWNER_TAG.length);
  for (const type of ["minecraft:tameable", "minecraft:is_tamed", "minecraft:tamemount"]) {
    const owner = entity.getComponent(type)?.tamedToPlayerId;
    if (owner) return owner;
  }
  return undefined;
}

// La silla puesta es un objeto de verdad en su inventario, y desde ahí también se puede quitar.
const saddleSlot = (entity) => entity.getComponent(EntityComponentTypes.Inventory)?.container;

const hasSaddleItem = (entity) => saddleSlot(entity)?.getItem(0)?.typeId === SADDLE;

// Aparte de las que se ensillan ahora, las ensilladas antes de tener inventario la reciben al cargarse.
function storeSaddle(entity) {
  if (entity.isValid && entity.getProperty(SADDLED) && !hasSaddleItem(entity))
    saddleSlot(entity)?.setItem(0, new ItemStack(SADDLE));
}

function removeSaddle(entity) {
  saddleSlot(entity)?.setItem(0, undefined);
  entity.triggerEvent("monturas:desensillar");
  entity.dimension.playSound("mob.horse.leather", entity.location);
}

function spendHeld(player, typeId) {
  const equipment = player.getComponent(EntityComponentTypes.Equippable);
  const item = equipment.getEquipment(EquipmentSlot.Mainhand);
  if (item?.typeId !== typeId) return false;
  if (player.getGameMode() === GameMode.Creative) return true;
  if (item.amount > 1) {
    item.amount--;
    equipment.setEquipment(EquipmentSlot.Mainhand, item);
  } else {
    equipment.setEquipment(EquipmentSlot.Mainhand, undefined);
  }
  return true;
}

function tame(player, entity) {
  if (isBaby(entity)) return say(player, "§7Todavía es una cría");
  const owner = ownerOf(entity);
  if (owner) return say(player, owner === player.id ? "§7Ya es tuya" : "§cYa tiene dueño");
  if (!spendHeld(player, TREAT)) return;
  const { dimension, location } = entity;
  if (Math.random() >= TAME_CHANCE) {
    dimension.spawnParticle("minecraft:basic_smoke_particle", { ...location, y: location.y + 1 });
    return;
  }
  entity.getComponent("minecraft:tameable")?.tame(player);
  entity.getComponent("minecraft:tamemount")?.tameToPlayer(true, player);
  if (isOurs(entity)) {
    entity.addTag(OWNER_TAG + player.id);
    entity.triggerEvent("monturas:domar");
  }
  for (let i = 0; i < 6; i++) {
    dimension.spawnParticle("minecraft:heart_particle", {
      x: location.x + Math.random() - 0.5,
      y: location.y + 0.5 + Math.random(),
      z: location.z + Math.random() - 0.5,
    });
  }
  player.playSound("random.levelup");
}

function saddle(player, entity) {
  if (isBaby(entity)) return say(player, "§7Todavía es una cría");
  const owner = ownerOf(entity);
  if (!owner) return say(player, "§7Primero dómala con una golosina");
  if (owner !== player.id) return say(player, "§cNo es tuya");
  if (entity.getProperty(SADDLED) || !spendHeld(player, SADDLE)) return;
  entity.triggerEvent("monturas:ensillar");
  entity.triggerEvent("monturas:domar");
  if (isAquatic(entity)) entity.triggerEvent(entity.isInWater ? "monturas:mojar" : "monturas:secar");
  system.runTimeout(() => storeSaddle(entity), 1);
  entity.dimension.playSound("mob.horse.leather", entity.location);
}

function unsaddle(player, entity) {
  if (!entity.getProperty(SADDLED)) return;
  if (ownerOf(entity) !== player.id) return say(player, "§cNo es tuya");
  const seats = entity.getComponent(EntityComponentTypes.Rideable);
  if (seats?.getRiders().length > 0) return say(player, "§7Primero tienen que bajarse");
  removeSaddle(entity);
  entity.dimension.spawnItem(new ItemStack(SADDLE), entity.location);
}

function ride(player, entity) {
  const seats = entity.getComponent(EntityComponentTypes.Rideable);
  if (!seats || mountOf(player)) return;
  const riders = seats.getRiders();
  const isOwner = ownerOf(entity) === player.id;
  if (!isOwner && riders.length === 0) return say(player, "§cSolo su dueño puede llevar las riendas");
  storeSaddle(entity);
  if (riders.length >= seats.seatCount || !seats.addRider(player)) return say(player, "§7No queda sitio");
}

const HOLD_TICKS = 6;
const lastTouch = new Map();

world.beforeEvents.playerInteractWithEntity.subscribe((event) => {
  const { player, target, itemStack } = event;
  // Los caballos y demás se montan como siempre, pero también se doman con la golosina.
  if (!isMount(target) && !(itemStack?.typeId === TREAT && target.hasComponent("minecraft:tamemount"))) return;
  const act = (action) => {
    event.cancel = true;
    // Al mantener pulsado llegan varios avisos seguidos: solo cuenta el primero.
    const elapsed = system.currentTick - (lastTouch.get(player.id) ?? -HOLD_TICKS);
    lastTouch.set(player.id, system.currentTick);
    if (elapsed >= HOLD_TICKS) system.run(() => player.isValid && target.isValid && action(player, target));
  };
  if (itemStack?.typeId === TREAT) act(tame);
  else if (!isOurs(target)) return;
  else if (itemStack?.typeId === SADDLE) act(saddle);
  else if (!target.getProperty(SADDLED)) return;
  else if (player.isSneaking) {
    if (!itemStack) act(unsaddle);
  } else if (!itemStack) act(ride);
});

const wasWet = new Map();

system.runInterval(() => {
  for (const player of world.getAllPlayers()) {
    const mount = mountOf(player);
    if (!mount || !isOurs(mount)) continue;
    if (saddleSlot(mount) && !hasSaddleItem(mount)) removeSaddle(mount);
    else if (isAquatic(mount)) updateWater(mount);
  }
}, 5);

const JUMP_GRACE_TICKS = 10;
const lastPiloted = new Map();
const lastJumpHeld = new Map();

// Saltar nunca baja de una montura que vuela o nada: si el juego bajó al jinete por eso, vuelve a subir.
function remount(player) {
  const mount = lastPiloted.get(player.id);
  lastPiloted.delete(player.id);
  if (!mount?.isValid || player.isSneaking || !mount.getProperty(SADDLED)) return;
  if (system.currentTick - (lastJumpHeld.get(player.id) ?? -Infinity) > JUMP_GRACE_TICKS) return;
  mount.getComponent(EntityComponentTypes.Rideable)?.addRider(player);
}

world.afterEvents.playerButtonInput.subscribe(({ player }) => lastJumpHeld.set(player.id, system.currentTick), {
  buttons: [InputButton.Jump],
  state: ButtonState.Pressed,
});

system.runInterval(() => {
  for (const player of world.getAllPlayers()) {
    if (player.inputInfo.getButtonState(InputButton.Jump) === ButtonState.Pressed)
      lastJumpHeld.set(player.id, system.currentTick);
    const mount = mountOf(player);
    if (!mount) {
      remount(player);
      continue;
    }
    if (!isOurs(mount)) continue;
    steer(player, mount);
    if (isPiloted(mount)) lastPiloted.set(player.id, mount);
    else lastPiloted.delete(player.id);
  }
});

// En el agua se nada en todas direcciones; fuera, se camina despacio.
function updateWater(mount) {
  const isWet = mount.isInWater;
  if (wasWet.get(mount.id) === isWet) return;
  wasWet.set(mount.id, isWet);
  mount.triggerEvent(isWet ? "monturas:mojar" : "monturas:secar");
}

// Al morir, el juego ya suelta la silla de las que la llevan en su inventario.
world.afterEvents.entityDie.subscribe(({ deadEntity }) => {
  if (deadEntity instanceof Player || !deadEntity.isValid || !isOurs(deadEntity)) return;
  if (!deadEntity.getProperty(SADDLED) || saddleSlot(deadEntity)) return;
  deadEntity.dimension.spawnItem(new ItemStack(SADDLE), deadEntity.location);
});

world.afterEvents.entityLoad.subscribe(({ entity }) => {
  if (entity.isValid && isOurs(entity)) storeSaddle(entity);
});

world.afterEvents.entityRemove.subscribe(({ removedEntityId }) => wasWet.delete(removedEntityId));
world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  for (const byPlayer of [lastTouch, lastPiloted, lastJumpHeld]) byPlayer.delete(playerId);
});
