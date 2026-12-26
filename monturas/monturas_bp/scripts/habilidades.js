import { EntityComponentTypes, EntityDamageCause, ItemStack, system, world } from "@minecraft/server";
import { isPiloted } from "./pilotaje.js";

const SECOND = 20;

const ridersOf = (mount) => mount.getComponent(EntityComponentTypes.Rideable)?.getRiders() ?? [];

const heading = (rider) => {
  const { x, z } = rider.getViewDirection();
  const length = Math.hypot(x, z) || 1;
  return { x: x / length, z: z / length };
};

const enemiesNear = (mount, radius) =>
  mount.dimension.getEntities({ location: mount.location, maxDistance: radius, families: ["monster"] });

const attack = (rider, target, damage) =>
  target.applyDamage(damage, { cause: EntityDamageCause.entityAttack, damagingEntity: rider });

const ram = (radius, damage) => (mount, rider) => {
  for (const enemy of enemiesNear(mount, radius)) {
    const dx = enemy.location.x - mount.location.x;
    const dz = enemy.location.z - mount.location.z;
    const length = Math.hypot(dx, dz) || 1;
    attack(rider, enemy, damage);
    if (enemy.isValid) enemy.applyKnockback({ x: (dx / length) * 1.6, z: (dz / length) * 1.6 }, 0.5);
  }
};

const sting = (mount, rider) => {
  for (const enemy of enemiesNear(mount, 4)) {
    attack(rider, enemy, 2);
    if (enemy.isValid) enemy.addEffect("poison", 10 * SECOND);
  }
};

const spit = (mount, rider) => {
  const hit = rider
    .getEntitiesFromViewDirection({ maxDistance: 20, excludeFamilies: ["player"] })
    .find(({ entity }) => entity.id !== mount.id)?.entity;
  if (!hit) return;
  mount.dimension.spawnParticle("minecraft:llama_spit_smoke", hit.getHeadLocation());
  attack(rider, hit, 1);
};

const FINDS = ["torchflower_seeds", "pitcher_pod"];
const dig = (mount) => {
  const found = FINDS[Math.floor(Math.random() * FINDS.length)];
  mount.dimension.spawnItem(new ItemStack(`minecraft:${found}`), mount.location);
};

/**
 * Qué hace cada criatura con el doble salto.
 * power y lift: empuje hacia delante y hacia arriba; noFall: ni ella ni sus jinetes se dañan al caer.
 * action: lo que ya sabe hacer en el juego, como mucho una vez cada `cooldown` segundos.
 */
const MOUNTS = {
  cow: { power: 1.4, lift: 0.3, sound: "mob.cow.say" },
  mooshroom: { power: 1.4, lift: 0.3, sound: "mob.cow.say" },
  sheep: { power: 1, lift: 0.8, sound: "mob.sheep.say", noFall: true },
  goat: { power: 2.2, lift: 0.35, sound: "mob.goat.ram_impact", noFall: true, action: ram(5, 6) },
  rabbit: { power: 1.6, lift: 0.9, sound: "mob.rabbit.hop", noFall: true },
  wolf: { power: 1.9, lift: 0.3, sound: "mob.wolf.growl", action: ram(3, 4) },
  cat: { power: 1.8, lift: 0.5, sound: "mob.cat.meow", noFall: true },
  ocelot: { power: 2, lift: 0.2, sound: "mob.cat.hiss", noFall: true },
  fox: { power: 1.8, lift: 0.5, sound: "mob.fox.aggro" },
  panda: { power: 1.6, lift: 0.3, sound: "mob.panda.idle.aggressive", action: ram(4, 5) },
  polar_bear: { power: 1.5, lift: 0.3, sound: "mob.polarbear.warning", action: ram(4, 6) },
  llama: { power: 1.4, lift: 0.3, sound: "mob.llama.spit", action: spit },
  trader_llama: { power: 1.4, lift: 0.3, sound: "mob.llama.spit", action: spit },
  sniffer: { power: 1.2, lift: 0.3, sound: "mob.sniffer.digging", action: dig, cooldown: 60 },
  armadillo: { power: 1.4, lift: 0.3, sound: "mob.armadillo.roll" },
  frog: { power: 1.4, lift: 1.1, sound: "mob.frog.jump_to_block", noFall: true },
  turtle: { power: 1.5, lift: 0.3, sound: "mob.turtle.ambient" },
  axolotl: { power: 1.5, lift: 0.3, sound: "mob.axolotl.idle_water" },
  parrot: { power: 1.8, sound: "mob.parrot.fly", noFall: true },
  bat: { power: 1.8, sound: "mob.bat.idle", noFall: true },
  bee: { power: 1.6, sound: "mob.bee.sting", noFall: true, action: sting },
};

const traitsOf = (entity) => MOUNTS[entity?.typeId.replace("minecraft:", "")];

export const isMount = (entity) => traitsOf(entity) !== undefined;

// Como en el camello, un sonido avisa de que ya se puede repetir.
const LEAP_COOLDOWN = 2.75 * SECOND;
const LEAP_READY_SOUND = "mob.camel.dash_ready";
const DOUBLE_TAP_TICKS = 8;
const lastJump = new Map();
const leapReadyAt = new Map();
const actionReadyAt = new Map();

export function mountOf(player) {
  const riding = player.getComponent(EntityComponentTypes.Riding);
  return riding?.isValid ? riding.entityRidingOn : undefined;
}

function leap(mount, rider, { power, lift }) {
  // Volando o nadando sale hacia donde se mira; en tierra, siempre hacia delante.
  if (isPiloted(mount)) {
    const { x, y, z } = rider.getViewDirection();
    mount.applyImpulse({ x: x * power, y: y * power, z: z * power });
  } else {
    const { x, z } = heading(rider);
    mount.applyImpulse({ x: x * power, y: lift, z: z * power });
  }
}

export function doubleJump(player) {
  const mount = mountOf(player);
  const traits = traitsOf(mount);
  const now = system.currentTick;
  // Solo cuenta quien lleva las riendas.
  if (!traits || ridersOf(mount)[0]?.id !== player.id || now < (leapReadyAt.get(mount.id) ?? 0)) return;
  leapReadyAt.set(mount.id, now + LEAP_COOLDOWN);
  leap(mount, player, traits);
  mount.dimension.playSound(traits.sound, mount.location);
  system.runTimeout(() => {
    if (player.isValid && mountOf(player)?.id === mount.id) player.playSound(LEAP_READY_SOUND);
  }, LEAP_COOLDOWN);
  if (!traits.action || now < (actionReadyAt.get(mount.id) ?? 0)) return;
  actionReadyAt.set(mount.id, now + (traits.cooldown ?? 0) * SECOND);
  traits.action(mount, player);
}

world.afterEvents.playerButtonInput.subscribe(
  ({ player }) => {
    const elapsed = system.currentTick - (lastJump.get(player.id) ?? -DOUBLE_TAP_TICKS - 1);
    if (elapsed > DOUBLE_TAP_TICKS) {
      lastJump.set(player.id, system.currentTick);
      return;
    }
    lastJump.delete(player.id);
    doubleJump(player);
  },
  { buttons: ["Jump"], state: "Pressed" }
);

world.beforeEvents.entityHurt.subscribe((event) => {
  const { hurtEntity, damageSource } = event;
  if (damageSource.cause === EntityDamageCause.fall) {
    const mount = hurtEntity.typeId === "minecraft:player" ? mountOf(hurtEntity) : hurtEntity;
    if (traitsOf(mount)?.noFall && ridersOf(mount).length > 0) event.cancel = true;
    return;
  }
  // Los golpes de quien monta no hieren a su propia montura.
  const attacker = damageSource.damagingEntity;
  if (attacker?.typeId === "minecraft:player" && mountOf(attacker)?.id === hurtEntity.id) event.cancel = true;
});

world.afterEvents.playerLeave.subscribe(({ playerId }) => lastJump.delete(playerId));
world.afterEvents.entityRemove.subscribe(({ removedEntityId }) => {
  leapReadyAt.delete(removedEntityId);
  actionReadyAt.delete(removedEntityId);
});
