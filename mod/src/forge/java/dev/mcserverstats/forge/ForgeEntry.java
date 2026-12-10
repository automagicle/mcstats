package dev.mcserverstats.forge;

import java.nio.file.FileSystems;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import dev.mcserverstats.chatlog.ChatLogMod;
import dev.mcserverstats.compat.Platform;
import dev.mcserverstats.liveview.LiveviewMod;
import dev.mcserverstats.liveview.LogOnce;
import dev.mcserverstats.liveview.mc.ActionHooks;
import dev.mcserverstats.liveview.mc.AssetEnvironment;
import net.minecraft.commands.CommandSourceStack;
import net.minecraft.network.chat.ChatType;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.PlayerChatMessage;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.level.Level;
import net.minecraftforge.event.OnDatapackSyncEvent;
import net.minecraftforge.event.RegisterCommandsEvent;
import net.minecraftforge.event.TickEvent;
import net.minecraftforge.event.entity.living.LivingDeathEvent;
import net.minecraftforge.event.entity.player.AttackEntityEvent;
import net.minecraftforge.event.entity.player.PlayerEvent;
import net.minecraftforge.event.entity.player.PlayerInteractEvent;
import net.minecraftforge.event.level.BlockEvent;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.event.server.ServerStartingEvent;
import net.minecraftforge.event.server.ServerStoppedEvent;
import net.minecraftforge.event.server.ServerStoppingEvent;
import net.minecraftforge.fml.ModList;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.fml.loading.FMLEnvironment;
import net.minecraftforge.fml.loading.FMLLoader;
import net.minecraftforge.fml.loading.FMLPaths;
import net.minecraftforge.server.ServerLifecycleHooks;

// The Forge mod: hands Forge's events to the shared code (ChatLogMod, and Liveview through it), the way FabricEntry
// hands over Fabric API's. The four mixins shared with Fabric (chatlog.mixin, liveview.mc.mixin) call ChatLogMod's
// and Liveview's static hooks themselves; Forge has no event for a chat or system message once it's been sent, so
// PlayerListMixin (forge.mixin) calls chatMessage, commandMessage and gameMessage here instead.
//
// It only runs on a dedicated server, like the Fabric mod ("environment": "server"): in single player it stays off.
@Mod("mcstats_chat")
public final class ForgeEntry {
	// Mods whose files aren't textures Liveview should pack.
	private static final Set<String> SKIP = Set.of("minecraft", "forge", "mcstats_chat");

	private static volatile ChatLogMod mod;
	private static volatile ActionHooks actions;

	public ForgeEntry() {
		if (!FMLEnvironment.dist.isDedicatedServer()) {
			ChatLogMod.LOG.info("mcstats is a server mod; it stays off in single player");
			return;
		}
		Path dir = FMLPaths.CONFIGDIR.get();
		String version = modContainer("mcstats_chat")
				.map(c -> c.getModInfo().getVersion().toString()).orElse("dev");
		String minecraft = FMLLoader.versionInfo().mcVersion();
		Platform.set("Forge", "config/", "mods/");
		Platform.jar(ownJar());
		AssetEnvironment.set(minecraft, ForgeEntry::modRoots);

		ChatLogMod chat = new ChatLogMod(dir, version, minecraft);
		LiveviewMod liveview = chat.liveview();
		ActionHooks hooks = liveview.actions();
		mod = chat;
		actions = hooks;
		Events.register(chat, hooks);
	}

	/* ---------- called by PlayerListMixin, once a message has gone out to everyone ---------- */

	public static void chatMessage(PlayerChatMessage message, ServerPlayer sender, ChatType.Bound params) {
		ChatLogMod m = mod;
		if (m == null) return;
		try {
			actions.chat(message, sender, params);
			m.chat(sender, params.name(), message.decoratedContent().getString());
		} catch (RuntimeException e) {
			LogOnce.warn("forge-chat", "mcstats couldn't read a chat message", e);
		}
	}

	// /say and /me. Other command messages (like /teammsg) only go to some players, so they're skipped.
	public static void commandMessage(PlayerChatMessage message, CommandSourceStack source, ChatType.Bound params) {
		ChatLogMod m = mod;
		if (m == null) return;
		try {
			ServerPlayer player = source.getPlayer();
			actions.commandMessage(message, player, params);
			String kind = ChatTypes.kind(params);
			if (kind == null) return;
			m.sayCommand(kind, player, source.getTextName(), params.name(), message.decoratedContent().getString());
		} catch (RuntimeException e) {
			LogOnce.warn("forge-command-message", "mcstats couldn't read a /say or /me", e);
		}
	}

	public static void gameMessage(Component message, boolean overlay) {
		ChatLogMod m = mod;
		if (m == null) return;
		try {
			actions.gameMessage(message, overlay);
			MinecraftServer server = ServerLifecycleHooks.getCurrentServer();
			if (server != null) m.gameMessage(server, message, overlay);
		} catch (RuntimeException e) {
			LogOnce.warn("forge-game-message", "mcstats couldn't read a server message", e);
		}
	}

	// The jar this mod was loaded from (for updating itself, 2.14.0), or null when Forge doesn't say.
	private static Path ownJar() {
		try {
			for (var info : modFiles()) {
				if (info.getMods().stream().anyMatch(m -> m.getModId().equals("mcstats_chat"))) return info.getFile().getFilePath();
			}
		} catch (Throwable t) {
			ChatLogMod.LOG.debug("Couldn't tell which jar mcstats was loaded from", t);
		}
		return null;
	}

	/**
	 * The root of every installed mod's jar except Minecraft, Forge and this one, for Liveview to find modded blocks'
	 * textures in. Each jar is opened as a zip file system, the way Liveview reads the client jar.
	 */
	private static List<AssetEnvironment.ModRoot> modRoots() {
		List<AssetEnvironment.ModRoot> roots = new ArrayList<>();
		try {
			for (var info : modFiles()) {
				Path file = info.getFile().getFilePath();
				if (!Files.isRegularFile(file)) continue;
				String id = info.getMods().isEmpty() ? file.getFileName().toString() : info.getMods().get(0).getModId();
				if (SKIP.contains(id)) continue;
				try {
					roots.add(new AssetEnvironment.ModRoot(id, FileSystems.newFileSystem(file).getPath("/")));
				} catch (Exception e) {
					LogOnce.warn("mod-root-" + id, "Liveview could not open " + file.getFileName() + "; its blocks will look plain", e);
				}
			}
		} catch (Throwable thrown) {
			LogOnce.warn("mod-roots", "Liveview could not list mod jars; only vanilla assets will load", thrown);
		}
		return roots;
	}

	// Forge's list of mods: an object up to 1.21.11, static from 26.1.
	private static java.util.Optional<? extends net.minecraftforge.fml.ModContainer> modContainer(String id) {
		//#if MC >= 26.1
		return ModList.getModContainerById(id);
		//#else
		//$$ return ModList.get().getModContainerById(id);
		//#endif
	}

	private static List<net.minecraftforge.forgespi.language.IModFileInfo> modFiles() {
		//#if MC >= 26.1
		return ModList.getModFiles();
		//#else
		//$$ return ModList.get().getModFiles();
		//#endif
	}

	// Forge's events, by the event bus each version has.
	static final class Events {
		private Events() {
		}

		static void register(ChatLogMod mod, ActionHooks actions) {
			//#if MC >= 1.21.6
			// Forge 56 (1.21.6) and newer: EventBus 7, a bus on each event. A monitor listener is told whether
			// something cancelled the event, and comes after every other.
			BlockEvent.BreakEvent.BUS.addListener((e, cancelled) -> {
				if (!cancelled && e.getLevel() instanceof Level level) actions.blockBroken(level, e.getPlayer(), e.getPos(), e.getState());
			});
			LivingDeathEvent.BUS.addListener((e, cancelled) -> {
				if (!cancelled) actions.died(e.getEntity(), e.getSource());
			});
			PlayerEvent.PlayerLoggedInEvent.BUS.addListener(e -> {
				if (e.getEntity() instanceof ServerPlayer p) {
					actions.joined(p);
					mod.joined(p);
				}
			});
			PlayerEvent.PlayerLoggedOutEvent.BUS.addListener(e -> {
				if (e.getEntity() instanceof ServerPlayer p) actions.left(p);
			});
			AttackEntityEvent.BUS.addListener((e, cancelled) -> {
				if (!cancelled) actions.attacked(e.getEntity(), e.getEntity().level(), e.getTarget());
			});
			PlayerInteractEvent.RightClickItem.BUS.addListener((e, cancelled) -> {
				if (!cancelled) actions.usedItem(e.getEntity(), e.getLevel(), e.getHand());
			});
			PlayerInteractEvent.RightClickBlock.BUS.addListener((e, cancelled) -> {
				if (!cancelled) actions.usedBlock(e.getEntity(), e.getLevel(), e.getHitVec());
			});

			RegisterCommandsEvent.BUS.addListener(e -> mod.registerCommands(e.getDispatcher()));
			ServerStartingEvent.BUS.addListener(e -> mod.starting(e.getServer()));
			ServerStartedEvent.BUS.addListener(e -> mod.started(e.getServer()));
			ServerStoppingEvent.BUS.addListener(e -> mod.stopping(e.getServer()));
			ServerStoppedEvent.BUS.addListener(e -> mod.stopped(e.getServer()));
			// after /reload, once for everyone (with no player); a player joining sends one for just them
			OnDatapackSyncEvent.BUS.addListener(e -> {
				MinecraftServer server = ServerLifecycleHooks.getCurrentServer();
				if (e.getPlayer() == null && server != null) mod.dataPacksReloaded(server);
			});
			TickEvent.ServerTickEvent.Post.BUS.addListener(e -> {
				MinecraftServer server = ServerLifecycleHooks.getCurrentServer();
				if (server != null) mod.tick(server);
			});
			//#else
			//$$ var bus = net.minecraftforge.common.MinecraftForge.EVENT_BUS;
			//$$ // Liveview's action feed first, then the chat log's own: the order FabricEntry registers them in.
			//$$ bus.addListener(net.minecraftforge.eventbus.api.EventPriority.LOWEST, false, BlockEvent.BreakEvent.class, e -> {
			//$$ 	if (e.getLevel() instanceof Level level) actions.blockBroken(level, e.getPlayer(), e.getPos(), e.getState());
			//$$ });
			//$$ bus.addListener(net.minecraftforge.eventbus.api.EventPriority.LOWEST, false, LivingDeathEvent.class,
			//$$ 		e -> actions.died(e.getEntity(), e.getSource()));
			//$$ bus.addListener((PlayerEvent.PlayerLoggedInEvent e) -> {
			//$$ 	if (e.getEntity() instanceof ServerPlayer p) {
			//$$ 		actions.joined(p);
			//$$ 		mod.joined(p);
			//$$ 	}
			//$$ });
			//$$ bus.addListener((PlayerEvent.PlayerLoggedOutEvent e) -> {
			//$$ 	if (e.getEntity() instanceof ServerPlayer p) actions.left(p);
			//$$ });
			//$$ bus.addListener((AttackEntityEvent e) -> actions.attacked(e.getEntity(), e.getEntity().level(), e.getTarget()));
			//$$ bus.addListener((PlayerInteractEvent.RightClickItem e) -> actions.usedItem(e.getEntity(), e.getLevel(), e.getHand()));
			//$$ bus.addListener((PlayerInteractEvent.RightClickBlock e) -> actions.usedBlock(e.getEntity(), e.getLevel(), e.getHitVec()));
			//$$
			//$$ bus.addListener((RegisterCommandsEvent e) -> mod.registerCommands(e.getDispatcher()));
			//$$ bus.addListener((ServerStartingEvent e) -> mod.starting(e.getServer()));
			//$$ bus.addListener((ServerStartedEvent e) -> mod.started(e.getServer()));
			//$$ bus.addListener((ServerStoppingEvent e) -> mod.stopping(e.getServer()));
			//$$ bus.addListener((ServerStoppedEvent e) -> mod.stopped(e.getServer()));
			//$$ // after /reload, once for everyone (with no player); a player joining sends one for just them
			//$$ bus.addListener((OnDatapackSyncEvent e) -> {
			//$$ 	MinecraftServer server = ServerLifecycleHooks.getCurrentServer();
			//$$ 	if (e.getPlayer() == null && server != null) mod.dataPacksReloaded(server);
			//$$ });
			//$$ bus.addListener((TickEvent.ServerTickEvent e) -> {
			//$$ 	if (e.phase != TickEvent.Phase.END) return;
			//$$ 	MinecraftServer server = ServerLifecycleHooks.getCurrentServer();
			//$$ 	if (server != null) mod.tick(server);
			//$$ });
			//#endif
		}
	}

	// Which kind of command message a bound chat type is: "emote" (/me), "say" (/say), or null.
	static final class ChatTypes {
		private ChatTypes() {
		}

		static String kind(ChatType.Bound params) {
			//#if MC >= 1.20.5
			return params.chatType().is(ChatType.EMOTE_COMMAND) ? "emote" : params.chatType().is(ChatType.SAY_COMMAND) ? "say" : null;
			//#else
			//$$ // before 1.20.5 the bound chat type is the type itself, known by the line it's shown with
			//$$ String key = params.chatType().chat().translationKey();
			//$$ return key.equals("chat.type.emote") ? "emote" : key.equals("chat.type.announcement") ? "say" : null;
			//#endif
		}
	}
}
