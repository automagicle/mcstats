package dev.mcserverstats.fabric;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

import dev.mcserverstats.shell.Shell;
import net.fabricmc.api.DedicatedServerModInitializer;
import net.fabricmc.fabric.api.command.v2.CommandRegistrationCallback;
import net.fabricmc.fabric.api.entity.event.v1.ServerLivingEntityEvents;
//#if MC >= 1.21.5
import net.fabricmc.fabric.api.entity.event.v1.ServerPlayerEvents;
//#endif
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerTickEvents;
import net.fabricmc.fabric.api.event.player.AttackEntityCallback;
import net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents;
import net.fabricmc.fabric.api.event.player.UseBlockCallback;
import net.fabricmc.fabric.api.event.player.UseItemCallback;
import net.fabricmc.fabric.api.message.v1.ServerMessageEvents;
import net.fabricmc.fabric.api.networking.v1.ServerPlayConnectionEvents;
import net.fabricmc.loader.api.FabricLoader;
import net.fabricmc.loader.api.ModContainer;
import net.minecraft.network.chat.ChatType;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.InteractionResult;

// The Fabric mod: hands Fabric API's events to the running mcstats (Shell.core(): the chat log and Liveview). The
// rest of what's Fabric-only is the four mixins (chatlog.mixin, liveview.mc.mixin), which call it the same way. Each
// event asks Shell.core() when it comes, never keeping one, so a newer core that takes over while the server runs
// (2.15.0, Shell.live) gets them from then on. This is part of the shell, so it never names one of the core's classes.
public final class FabricEntry implements DedicatedServerModInitializer {
	// Mods whose files aren't textures Liveview should pack.
	private static final Set<String> SKIP = Set.of("minecraft", "java", "fabricloader", "liveview", "mixinextras");

	@Override
	public void onInitializeServer() {
		Path dir = FabricLoader.getInstance().getConfigDir();
		String version = FabricLoader.getInstance().getModContainer("mcstats_chat")
				.map(c -> c.getMetadata().getVersion().getFriendlyString()).orElse("dev");
		String minecraft = FabricLoader.getInstance().getModContainer("minecraft")
				.map(c -> c.getMetadata().getVersion().getFriendlyString()).orElse("unknown");
		Shell.platform("Fabric", "config/", "mods/", dir, version, minecraft, ownJar());
		Shell.modRoots(FabricEntry::modRoots);
		Shell.start();

		// Liveview's action feed first, then the chat log's own: the order they've always been registered in.
		PlayerBlockBreakEvents.AFTER.register((level, player, pos, state, blockEntity) -> Shell.core().liveBlockBroken(level, player, pos, state));
		ServerLivingEntityEvents.AFTER_DEATH.register((entity, source) -> Shell.core().liveDied(entity, source));
		//#if MC >= 1.21.5
		ServerPlayerEvents.JOIN.register(player -> Shell.core().liveJoined(player));
		ServerPlayerEvents.LEAVE.register(player -> Shell.core().liveLeft(player));
		//#else
		//$$ // Fabric API for these versions has no player join and leave events; the connection's are the same moments
		//$$ ServerPlayConnectionEvents.JOIN.register((handler, sender, s) -> Shell.core().liveJoined(handler.player));
		//$$ ServerPlayConnectionEvents.DISCONNECT.register((handler, s) -> Shell.core().liveLeft(handler.player));
		//#endif
		ServerMessageEvents.GAME_MESSAGE.register((server, message, overlay) -> Shell.core().liveGameMessage(message, overlay));
		ServerMessageEvents.CHAT_MESSAGE.register((message, sender, params) -> Shell.core().liveChat(message, sender, params));
		ServerMessageEvents.COMMAND_MESSAGE.register((message, source, params) -> Shell.core().liveCommandMessage(message, source.getPlayer(), params));
		AttackEntityCallback.EVENT.register((player, level, hand, entity, hit) -> {
			Shell.core().liveAttacked(player, level, entity);
			return InteractionResult.PASS;
		});
		UseItemCallback.EVENT.register((player, level, hand) -> {
			Shell.core().liveUsedItem(player, level, hand);
			//#if MC >= 1.21.2
			return InteractionResult.PASS;
			//#else
			//$$ return net.minecraft.world.InteractionResultHolder.pass(net.minecraft.world.item.ItemStack.EMPTY);
			//#endif
		});
		UseBlockCallback.EVENT.register((player, level, hand, hit) -> {
			Shell.core().liveUsedBlock(player, level, hit);
			return InteractionResult.PASS;
		});

		CommandRegistrationCallback.EVENT.register((dispatcher, registryAccess, environment) -> Shell.registerCommands(dispatcher));
		ServerLifecycleEvents.SERVER_STARTING.register(s -> Shell.core().starting(s));
		ServerLifecycleEvents.SERVER_STARTED.register(s -> Shell.core().started(s));
		ServerLifecycleEvents.SERVER_STOPPING.register(s -> Shell.core().stopping(s));
		ServerLifecycleEvents.SERVER_STOPPED.register(s -> Shell.core().stopped(s));
		ServerLifecycleEvents.END_DATA_PACK_RELOAD.register((server, resources, success) -> {
			if (success) Shell.core().dataPacksReloaded(server);
		});
		ServerTickEvents.END_SERVER_TICK.register(s -> Shell.core().tick(s));
		ServerPlayConnectionEvents.JOIN.register((handler, sender, s) -> Shell.core().joined(handler.player));

		ServerMessageEvents.CHAT_MESSAGE.register((message, sender, params) ->
				Shell.core().chat(sender, params.name(), message.decoratedContent().getString()));
		// /say and /me. Other command messages (like /teammsg) only go to some players, so they're skipped.
		ServerMessageEvents.COMMAND_MESSAGE.register((message, source, params) -> {
			//#if MC >= 1.20.5
			String kind = params.chatType().is(ChatType.EMOTE_COMMAND) ? "emote"
					: params.chatType().is(ChatType.SAY_COMMAND) ? "say" : null;
			//#else
			//$$ // before 1.20.5 the bound chat type is the type itself, known by the line it's shown with
			//$$ String key = params.chatType().chat().translationKey();
			//$$ String kind = key.equals("chat.type.emote") ? "emote" : key.equals("chat.type.announcement") ? "say" : null;
			//#endif
			if (kind == null) return;
			ServerPlayer player = source.getPlayer();
			Shell.core().sayCommand(kind, player, source.getTextName(), params.name(), message.decoratedContent().getString());
		});
		ServerMessageEvents.GAME_MESSAGE.register((server, message, overlay) -> Shell.core().gameMessage(server, message, overlay));
	}

	/**
	 * Root paths of every installed mod except Minecraft itself, Java, and the loader. Fabric Loader 0.20.1, VERIFIED by
	 * javap in Phase 4: {@code getAllMods()} lists nested jar-in-jar mods as their own containers, and their root paths
	 * open the nested jar, so nested mod assets are scanned the same way as top-level ones.
	 */
	// The jar this mod was loaded from (for updating itself, 2.14.0), or null: in development it's a folder, and a mod
	// inside another mod's jar has no file of its own.
	private static Path ownJar() {
		try {
			ModContainer c = FabricLoader.getInstance().getModContainer("mcstats_chat").orElse(null);
			if (c == null || c.getOrigin().getKind() != net.fabricmc.loader.api.metadata.ModOrigin.Kind.PATH) return null;
			List<Path> paths = c.getOrigin().getPaths();
			return paths.size() == 1 ? paths.get(0) : null;
		} catch (Throwable t) {
			Shell.LOG.debug("Couldn't tell which jar mcstats was loaded from", t);
			return null;
		}
	}

	private static List<Map.Entry<String, Path>> modRoots() {
		List<Map.Entry<String, Path>> roots = new ArrayList<>();
		try {
			for (ModContainer container : FabricLoader.getInstance().getAllMods()) {
				String id = container.getMetadata().getId();
				if (SKIP.contains(id)) {
					continue;
				}
				for (Path root : container.getRootPaths()) {
					roots.add(Map.entry(id, root));
				}
			}
		} catch (Throwable thrown) {
			Shell.warnOnce("mod-roots", "Liveview could not list mod jars; only vanilla assets will load", thrown);
		}
		return roots;
	}
}
