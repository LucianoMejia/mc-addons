import {
  CommandPermissionLevel,
  CustomCommandStatus,
  Player,
  system,
  world,
} from "@minecraft/server";

const ENABLED_KEY = "vision_nocturna:activa";
const EFFECT = "minecraft:night_vision";
// El efecto parpadea cuando le quedan menos de 10 segundos, así que se renueva mucho antes.
const DURATION_TICKS = 600;
const REFRESH_TICKS = 100;

function applyVision(player) {
  player.addEffect(EFFECT, DURATION_TICKS, { showParticles: false });
}

// Renovarlo a menudo también lo devuelve tras morir, beber leche o reconectarse.
system.runInterval(() => {
  for (const player of world.getAllPlayers()) {
    if (player.getDynamicProperty(ENABLED_KEY)) applyVision(player);
  }
}, REFRESH_TICKS);

system.beforeEvents.startup.subscribe(({ customCommandRegistry }) => {
  customCommandRegistry.registerCommand(
    {
      name: "vision_nocturna:vision",
      description: "Activa o desactiva la visión nocturna para ti",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false,
    },
    ({ sourceEntity }) => {
      if (!(sourceEntity instanceof Player)) {
        return { status: CustomCommandStatus.Failure, message: "Solo un jugador puede usar /vision." };
      }
      const enable = !sourceEntity.getDynamicProperty(ENABLED_KEY);
      // Los comandos no pueden modificar el mundo directamente; se hace en el tick siguiente.
      system.run(() => {
        if (!sourceEntity.isValid) return;
        sourceEntity.setDynamicProperty(ENABLED_KEY, enable || undefined);
        if (enable) applyVision(sourceEntity);
        else sourceEntity.removeEffect(EFFECT);
      });
      return {
        status: CustomCommandStatus.Success,
        message: enable
          ? "§aVisión nocturna activada.§r Escribe /vision para apagarla."
          : "§7Visión nocturna desactivada.",
      };
    }
  );
});
