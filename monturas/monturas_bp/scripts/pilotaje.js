import { EntityComponentTypes, InputButton, ButtonState } from "@minecraft/server";

// Bloques por tick a toda velocidad.
const FLYING_SPEED = { parrot: 0.5, bat: 0.55, bee: 0.45 };
const SWIMMING_SPEED = {
  turtle: 0.3,
  axolotl: 0.32,
};
const LIFT = 0.35;
// Parte de la velocidad deseada que gana en cada tick: da inercia y deja notar la embestida.
const RESPONSE = 0.2;

const nameOf = (entity) => entity.typeId.replace("minecraft:", "");

export const isFlyer = (entity) => nameOf(entity) in FLYING_SPEED;

export const isAquatic = (entity) => nameOf(entity) in SWIMMING_SPEED;

const speedOf = (mount) => FLYING_SPEED[nameOf(mount)] ?? (mount.isInWater ? SWIMMING_SPEED[nameOf(mount)] : undefined);

/** Si ahora mismo vuela o nada con `steer`. */
export const isPiloted = (mount) => speedOf(mount) !== undefined;

/** Vuela o nada hacia donde mira quien lleva las riendas; saltar sube. En tierra no hace nada. */
export function steer(player, mount) {
  const speed = speedOf(mount);
  if (speed === undefined || mount.getComponent(EntityComponentTypes.Rideable)?.getRiders()[0]?.id !== player.id) return;
  const { x: side, y: forward } = player.inputInfo.getMovementVector();
  const view = player.getViewDirection();
  const { y: yaw } = player.getRotation();
  const angle = (yaw * Math.PI) / 180;
  const isRising = player.inputInfo.getButtonState(InputButton.Jump) === ButtonState.Pressed;
  const wanted = {
    x: (view.x * forward + Math.cos(angle) * side) * speed,
    y: view.y * forward * speed + (isRising ? LIFT : 0),
    z: (view.z * forward + Math.sin(angle) * side) * speed,
  };
  const current = mount.getVelocity();
  const blend = (axis) => current[axis] + (wanted[axis] - current[axis]) * RESPONSE;
  mount.clearVelocity();
  mount.applyImpulse({ x: blend("x"), y: blend("y"), z: blend("z") });
  mount.setRotation({ x: 0, y: yaw });
}
