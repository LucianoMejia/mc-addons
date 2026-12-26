import { EntityComponentTypes, system, world } from "@minecraft/server";
import { isFlyer } from "./pilotaje.js";

const SADDLED = "monturas:ensillada";
const HELD = "monturas:quieta";
// Hueco por encima del lomo en el que ya espera quieta: da tiempo a frenar antes de que alguien caiga encima.
const ROOM_ABOVE = 3;
const SEARCH_RADIUS = 16;

const isAbove = (player, { center, extent }) => {
  const { x, y, z } = player.location;
  const top = center.y + extent.y;
  const margin = 0.5;
  return (
    Math.abs(x - center.x) <= extent.x + margin &&
    Math.abs(z - center.z) <= extent.z + margin &&
    y >= top - 0.3 &&
    y <= top + ROOM_ABOVE
  );
};

// Como el ghast feliz: con alguien encima, la montura voladora se queda quieta y sirve de suelo.
system.runInterval(() => {
  const flyers = new Map();
  const onFoot = world.getAllPlayers().filter((player) => !player.getComponent(EntityComponentTypes.Riding));
  for (const player of onFoot) {
    for (const entity of player.dimension.getEntities({ location: player.location, maxDistance: SEARCH_RADIUS })) {
      if (isFlyer(entity) && entity.getProperty(SADDLED)) flyers.set(entity.id, entity);
    }
  }
  for (const flyer of flyers.values()) {
    const isRidden = flyer.getComponent(EntityComponentTypes.Rideable)?.getRiders().length > 0;
    const box = flyer.getAABB();
    const mustHold =
      !isRidden && onFoot.some((player) => player.dimension.id === flyer.dimension.id && isAbove(player, box));
    if (mustHold === flyer.getProperty(HELD)) continue;
    flyer.triggerEvent(mustHold ? "monturas:parar" : "monturas:soltar");
    if (mustHold) flyer.clearVelocity();
  }
}, 2);
