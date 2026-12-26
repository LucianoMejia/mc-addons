import { EntityComponentTypes, EquipmentSlot, GameMode, ItemStack, Player, system, world } from "@minecraft/server";
import { abilityOf, mountOf } from "./habilidades.js";

const TREAT = "monturas:golosina";
const SADDLE = "minecraft:saddle";
const SADDLED = "monturas:ensillada";
// El dueño va en una etiqueta para que se conserve al guardar la criatura y otros addons puedan leerla.
const OWNER_TAG = "monturas:dueno:";
const TAME_CHANCE = 0.4;

const isOurs = (entity) => entity.getProperty(SADDLED) !== undefined;
const isBaby = (entity) => entity.hasComponent(EntityComponentTypes.IsBaby);
const isAquatic = (entity) => ["turtle", "axolotl", "dolphin", "squid", "glow_squid", "cod", "salmon", "tropicalfish", "pufferfish"].includes(entity.typeId.replace("minecraft:", ""));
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
    say(player, "§7Le gustó, pero todavía no confía en ti");
    return;
  }
  entity.getComponent("minecraft:tameable")?.tame(player);
  if (isOurs(entity)) {
    entity.addTag(OWNER_TAG + player.id);
    entity.triggerEvent("monturas:domar");
  } else {
    entity.getComponent("minecraft:tamemount")?.tameToPlayer(true, player);
  }
  for (let i = 0; i < 6; i++) {
    dimension.spawnParticle("minecraft:heart_particle", {
      x: location.x + Math.random() - 0.5,
      y: location.y + 0.5 + Math.random(),
      z: location.z + Math.random() - 0.5,
    });
  }
  player.playSound("random.levelup");
  say(player, "§a¡Domada! Ponle una silla para montarla");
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
  entity.dimension.playSound("mob.horse.leather", entity.location);
  say(player, "§aClic derecho para montar. Agáchate y toca con la mano vacía para quitar la silla");
}

function unsaddle(player, entity) {
  if (!entity.getProperty(SADDLED)) return;
  if (ownerOf(entity) !== player.id) return say(player, "§cNo es tuya");
  const seats = entity.getComponent(EntityComponentTypes.Rideable);
  if (seats?.getRiders().length > 0) return say(player, "§7Primero tienen que bajarse");
  entity.triggerEvent("monturas:desensillar");
  entity.dimension.spawnItem(new ItemStack(SADDLE), entity.location);
  entity.dimension.playSound("mob.horse.leather", entity.location);
}

function ride(player, entity) {
  const seats = entity.getComponent(EntityComponentTypes.Rideable);
  if (!seats || mountOf(player)) return;
  const riders = seats.getRiders();
  const isOwner = ownerOf(entity) === player.id;
  if (!isOwner && riders.length === 0) return say(player, "§cSolo su dueño puede llevar las riendas");
  if (riders.length >= seats.seatCount || !seats.addRider(player)) return say(player, "§7No queda sitio");
}

const HOLD_TICKS = 6;
const lastTouch = new Map();

world.beforeEvents.playerInteractWithEntity.subscribe((event) => {
  const { player, target, itemStack } = event;
  if (!abilityOf(target)) return;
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

// Al montar recuerda qué hace cada criatura.
const lastMount = new Map();
const wasWet = new Map();

system.runInterval(() => {
  for (const player of world.getAllPlayers()) {
    const mount = mountOf(player);
    if (mount?.id === lastMount.get(player.id)) {
      if (mount && isOurs(mount) && isAquatic(mount)) updateWater(mount);
      continue;
    }
    lastMount.set(player.id, mount?.id);
    const skill = abilityOf(mount);
    if (skill) say(player, `§aDoble salto: ${skill.name}`);
  }
}, 5);

// En el agua se nada en todas direcciones; fuera, se camina despacio.
function updateWater(mount) {
  const isWet = mount.isInWater;
  if (wasWet.get(mount.id) === isWet) return;
  wasWet.set(mount.id, isWet);
  mount.triggerEvent(isWet ? "monturas:mojar" : "monturas:secar");
}

world.afterEvents.entityDie.subscribe(({ deadEntity }) => {
  if (deadEntity instanceof Player || !deadEntity.isValid || !isOurs(deadEntity) || !deadEntity.getProperty(SADDLED)) return;
  deadEntity.dimension.spawnItem(new ItemStack(SADDLE), deadEntity.location);
});

world.afterEvents.entityRemove.subscribe(({ removedEntityId }) => wasWet.delete(removedEntityId));
world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  lastMount.delete(playerId);
  lastTouch.delete(playerId);
});
