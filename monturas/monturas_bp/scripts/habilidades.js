import { EntityComponentTypes, EntityDamageCause, ItemStack, system, world } from "@minecraft/server";

const SECOND = 20;
const HARMFUL = ["poison", "wither", "slowness", "weakness", "blindness", "nausea", "hunger", "mining_fatigue", "darkness"];

const ridersOf = (mount) => mount.getComponent(EntityComponentTypes.Rideable)?.getRiders() ?? [];

const heading = (rider) => {
  const { x, z } = rider.getViewDirection();
  const length = Math.hypot(x, z) || 1;
  return { x: x / length, z: z / length };
};

const enemiesNear = (mount, radius) =>
  mount.dimension.getEntities({ location: mount.location, maxDistance: radius, families: ["monster"] });

// Efectos que se renuevan solos mientras se monta.
const effect = (name, amplifier = 0) => (rider) =>
  rider.addEffect(name, name === "night_vision" ? 15 * SECOND : 3 * SECOND, { amplifier, showParticles: false });

const cleanse = (rider) => HARMFUL.forEach((name) => rider.removeEffect(name));

const dash = (power, lift = 0.25) => (mount, rider) => {
  const { x, z } = heading(rider);
  mount.applyImpulse({ x: x * power, y: lift, z: z * power });
};

const swim = (power) => (mount, rider) => {
  const { x, y, z } = rider.getViewDirection();
  mount.applyImpulse({ x: x * power, y: y * power, z: z * power });
};

const boost = (name, seconds, amplifier = 0) => (mount) => {
  for (const rider of ridersOf(mount)) rider.addEffect(name, seconds * SECOND, { amplifier });
};

const push = (radius, damage, lift = 0.5) => (mount, rider) => {
  for (const enemy of enemiesNear(mount, radius)) {
    const dx = enemy.location.x - mount.location.x;
    const dz = enemy.location.z - mount.location.z;
    const length = Math.hypot(dx, dz) || 1;
    enemy.applyDamage(damage, { cause: EntityDamageCause.entityAttack, damagingEntity: rider });
    if (enemy.isValid) enemy.applyKnockback({ x: (dx / length) * 1.6, z: (dz / length) * 1.6 }, lift);
  }
};

const curse = (radius, name, seconds, amplifier = 0) => (mount) => {
  for (const enemy of enemiesNear(mount, radius)) enemy.addEffect(name, seconds * SECOND, { amplifier });
};

const shoot = (projectile, speed) => (mount, rider) => {
  const eyes = rider.getHeadLocation();
  const view = rider.getViewDirection();
  const start = { x: eyes.x + view.x * 2, y: eyes.y + view.y * 2, z: eyes.z + view.z * 2 };
  const shot = mount.dimension.spawnEntity(projectile, start);
  const component = shot.getComponent(EntityComponentTypes.Projectile);
  if (!component) return;
  component.owner = rider;
  component.shoot({ x: view.x * speed, y: view.y * speed, z: view.z * speed });
};

const spit = (mount, rider) => {
  const [hit] = rider.getEntitiesFromViewDirection({ maxDistance: 20, excludeFamilies: ["player"] }).filter(
    ({ entity }) => entity.id !== mount.id
  );
  if (!hit) return;
  mount.dimension.spawnParticle("minecraft:llama_spit_smoke", hit.entity.getHeadLocation());
  hit.entity.applyDamage(5, { cause: EntityDamageCause.entityAttack, damagingEntity: rider });
  if (hit.entity.isValid) hit.entity.addEffect("slowness", 4 * SECOND);
};

const volley = (projectile, speed, shots) => (mount, rider) => {
  for (let i = 0; i < shots; i++) {
    system.runTimeout(() => {
      if (mount.isValid && rider.isValid) shoot(projectile, speed)(mount, rider);
    }, i * 3);
  }
};

const attractItems = (mount, rider) => {
  for (const item of mount.dimension.getEntities({ type: "minecraft:item", location: mount.location, maxDistance: 16 }))
    item.teleport(rider.location);
};

const FINDS = ["torchflower_seeds", "pitcher_pod", "wheat_seeds", "beetroot_seeds", "pumpkin_seeds", "melon_seeds"];
const dig = (mount) => {
  const found = FINDS[Math.floor(Math.random() * FINDS.length)];
  mount.dimension.spawnItem(new ItemStack(`minecraft:${found}`), mount.location);
};

const all =
  (...actions) =>
  (mount, rider) =>
    actions.forEach((action) => action(mount, rider));

/**
 * passive: se aplica a quienes van montados; noFall: no reciben daño por caída.
 * name, action, cooldown (segundos): la habilidad especial del doble salto.
 */
const ability = (name, cooldown, sound, action, passive = [], noFall = false) => ({
  name,
  cooldown,
  sound,
  action,
  passive,
  noFall,
});

export const ABILITIES = {
  cow: ability("Leche fresca", 20, "mob.cow.milk", boost("instant_health", 0.05, 1), [cleanse]),
  mooshroom: ability("Sopa de setas", 30, "mob.mooshroom.suspicious_milk", boost("regeneration", 8, 1), [effect("saturation")]),
  sheep: ability("Brinco de lana", 3, "mob.sheep.say", dash(1, 0.8), [], true),
  goat: ability("Embestida", 5, "mob.goat.ram_impact", all(dash(2.2, 0.35), push(5, 6)), [], true),
  chicken: ability("Aleteo", 2, "mob.chicken.say", dash(0.5, 0.9), [effect("slow_falling")], true),
  rabbit: ability("Gran salto", 3, "mob.rabbit.hop", dash(1.6, 0.9), [effect("speed")], true),
  wolf: ability("Aullido", 25, "mob.wolf.growl", all(boost("strength", 12, 1), curse(10, "weakness", 10)), [effect("strength")]),
  cat: ability("Sigilo", 20, "mob.cat.meow", boost("invisibility", 8), [effect("night_vision")], true),
  ocelot: ability("Zarpazo veloz", 4, "mob.cat.hiss", all(dash(2, 0.2), push(4, 5)), [effect("speed")], true),
  fox: ability("Acecho", 6, "mob.fox.aggro", all(dash(1.8, 0.5), boost("invisibility", 4)), [effect("night_vision")]),
  panda: ability("Voltereta", 6, "mob.panda.idle.aggressive", all(dash(1.6, 0.3), push(4, 5)), [effect("resistance")]),
  polar_bear: ability("Rugido", 12, "mob.polarbear.warning", all(push(7, 6), curse(9, "slowness", 6, 2)), [effect("strength")]),
  llama: ability("Escupitajo", 2, "mob.llama.spit", spit, [effect("haste")]),
  trader_llama: ability("Escupitajo", 2, "mob.llama.spit", spit, [effect("village_hero")]),
  iron_golem: ability("Golpe sísmico", 8, "mob.irongolem.throw", push(7, 12, 1), [effect("resistance", 1)]),
  snow_golem: ability("Ráfaga de nieve", 3, "mob.snowgolem.shoot", volley("minecraft:snowball", 1.8, 6), [effect("fire_resistance")]),
  copper_golem: ability("Descarga", 8, "ambient.weather.lightning.impact", all(push(6, 7), curse(6, "slowness", 4, 3)), [effect("haste", 1)]),
  sniffer: ability("Buen olfato", 60, "mob.sniffer.digging", dig, [effect("haste", 1)]),
  armadillo: ability("Caparazón", 20, "mob.armadillo.roll", boost("resistance", 6, 3), [effect("resistance")]),
  frog: ability("Salto de rana", 3, "mob.frog.jump_to_block", dash(1.4, 1.1), [effect("jump_boost", 1)], true),
  turtle: ability("Coraza", 20, "mob.turtle.ambient", boost("resistance", 8, 2), [effect("water_breathing")]),
  axolotl: ability("Regeneración", 30, "mob.axolotl.idle_water", boost("regeneration", 8, 2), [effect("water_breathing")]),
  dolphin: ability("Impulso", 3, "mob.dolphin.jump", swim(1.8), [effect("water_breathing"), effect("night_vision")]),
  squid: ability("Nube de tinta", 10, "mob.squid.ink_squirt", curse(10, "blindness", 8), [effect("water_breathing")]),
  glow_squid: ability("Destello", 10, "mob.glow_squid.ink_squirt", curse(10, "slowness", 8, 3), [
    effect("water_breathing"),
    effect("night_vision"),
  ]),
  cod: ability("Coletazo", 3, "mob.fish.flop", swim(1.3), [effect("water_breathing")]),
  salmon: ability("Remonte", 3, "mob.fish.flop", swim(2.2), [effect("water_breathing")]),
  tropicalfish: ability("Escurridizo", 15, "mob.fish.flop", boost("invisibility", 8), [effect("water_breathing")]),
  pufferfish: ability("Espinas", 10, "mob.fish.flop", curse(8, "poison", 8, 1), [effect("water_breathing")]),
  parrot: ability("Ráfaga de vuelo", 3, "mob.parrot.fly", swim(1.5), [], true),
  bat: ability("Chillido", 10, "mob.bat.idle", all(push(6, 3), curse(8, "weakness", 6)), [effect("night_vision")], true),
  bee: ability("Aguijón", 8, "mob.bee.sting", curse(8, "poison", 8, 1), [], true),
  allay: ability("Recolectar", 4, "mob.allay.item_given", attractItems, [effect("regeneration")], true),
  // Estas ya se montan en el juego: solo ganan habilidad.
  horse: ability("Galope", 5, "mob.horse.gallop", dash(1.8, 0.2), []),
  donkey: ability("Terco", 20, "mob.horse.donkey.idle", boost("resistance", 8, 1), [effect("haste")]),
  mule: ability("Coz", 6, "mob.horse.donkey.angry", push(5, 7), [effect("resistance")]),
  skeleton_horse: ability("Galope fantasma", 6, "mob.horse.skeleton.idle", dash(2.2, 0.2), [
    effect("water_breathing"),
    effect("night_vision"),
  ]),
  zombie_horse: ability("Hedor", 12, "mob.horse.zombie.idle", curse(8, "weakness", 8, 1), [effect("strength")]),
  camel: ability("Sombra del desierto", 20, "mob.camel.stand", boost("absorption", 15, 1), [effect("fire_resistance")]),
  strider: ability("Piel de lava", 20, "mob.strider.idle", boost("absorption", 15, 1), [effect("fire_resistance")]),
  pig: ability("Carrerilla", 4, "mob.pig.say", dash(1.6, 0.2), [effect("speed")]),
  nautilus: ability("Concha", 20, "mob.turtle.ambient", boost("resistance", 8, 1), [effect("night_vision")]),
  happy_ghast: ability("Canción feliz", 30, "mob.happy_ghast.ambient", boost("regeneration", 10, 1), [], true),
};

export const abilityOf = (entity) => ABILITIES[entity?.typeId.replace("minecraft:", "")];

const DOUBLE_TAP_TICKS = 8;
const lastJump = new Map();
const readyAt = new Map();

export function mountOf(player) {
  const riding = player.getComponent(EntityComponentTypes.Riding);
  return riding?.isValid ? riding.entityRidingOn : undefined;
}

export function useAbility(player) {
  const mount = mountOf(player);
  const skill = abilityOf(mount);
  // Solo la usa quien lleva las riendas.
  if (!skill || ridersOf(mount)[0]?.id !== player.id) return;
  const wait = (readyAt.get(mount.id) ?? 0) - system.currentTick;
  if (wait > 0) {
    player.onScreenDisplay.setActionBar(`§7${skill.name}: espera ${Math.ceil(wait / SECOND)} s`);
    return;
  }
  readyAt.set(mount.id, system.currentTick + skill.cooldown * SECOND);
  skill.action(mount, player);
  mount.dimension.playSound(skill.sound, mount.location);
  player.onScreenDisplay.setActionBar(`§a${skill.name}`);
}

world.afterEvents.playerButtonInput.subscribe(
  ({ player }) => {
    const elapsed = system.currentTick - (lastJump.get(player.id) ?? -DOUBLE_TAP_TICKS - 1);
    if (elapsed > DOUBLE_TAP_TICKS) {
      lastJump.set(player.id, system.currentTick);
      return;
    }
    lastJump.delete(player.id);
    useAbility(player);
  },
  { buttons: ["Jump"], state: "Pressed" }
);

system.runInterval(() => {
  for (const player of world.getAllPlayers()) {
    const skill = abilityOf(mountOf(player));
    skill?.passive.forEach((apply) => apply(player));
  }
}, SECOND);

const isNoFallMount = (entity) => abilityOf(entity)?.noFall;

world.beforeEvents.entityHurt.subscribe((event) => {
  const { hurtEntity, damageSource } = event;
  if (damageSource.cause === EntityDamageCause.fall) {
    if (hurtEntity.typeId === "minecraft:player" ? isNoFallMount(mountOf(hurtEntity)) : ridersOf(hurtEntity).length > 0 && isNoFallMount(hurtEntity))
      event.cancel = true;
    return;
  }
  // Los golpes y las habilidades de quien monta no hieren a su propia montura.
  const attacker = damageSource.damagingEntity;
  if (attacker?.typeId === "minecraft:player" && mountOf(attacker)?.id === hurtEntity.id) event.cancel = true;
});

world.afterEvents.playerLeave.subscribe(({ playerId }) => lastJump.delete(playerId));
world.afterEvents.entityRemove.subscribe(({ removedEntityId }) => readyAt.delete(removedEntityId));
