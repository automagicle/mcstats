package dev.mcserverstats.chatlog;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.UUID;
import java.util.function.BiConsumer;
import java.util.function.Supplier;

import net.minecraft.ChatFormatting;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.MutableComponent;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;

// Lets players know this server's stats are tracked by mcstats, with a link to the server's page: everyone on
// hears it every 15 minutes the server is up, and each player hears it shortly after they join. Only once the
// dashboard has said where the server's page is: the web chat connection's hello, or any upload that got in
// (2.7.1; before that a server with web_chat=false never sent it). Until then there's nothing to link to, and
// nothing is being tracked. Never goes in the chat log.
final class TrackingNotice {
	private static final long EVERY_NANOS = 15L * 60 * 1_000_000_000L;
	// after a join, so it lands below the join message and whatever else greets them, not lost among it
	private static final int JOIN_DELAY_TICKS = 40;

	private final Supplier<String> page; // the server's dashboard page, ending in "/", or null
	private final BiConsumer<Component, Runnable> unlogged;
	private long next; // System.nanoTime() of the next one for everyone
	private long ticks;
	private final List<Pending> joins = new ArrayList<>();

	private record Pending(UUID player, long due) {}

	TrackingNotice(Supplier<String> page, BiConsumer<Component, Runnable> unlogged) {
		this.page = page;
		this.unlogged = unlogged;
	}

	// Server thread: the server is up; the first one for everyone is 15 minutes from now.
	void started() {
		next = System.nanoTime() + EVERY_NANOS;
		ticks = 0;
		joins.clear();
	}

	// Server thread: a player joined.
	void joined(ServerPlayer player) {
		if (joins.size() < 500) joins.add(new Pending(player.getUUID(), ticks + JOIN_DELAY_TICKS));
	}

	// Server thread, the end of every tick.
	void tick(MinecraftServer s) {
		ticks++;
		if (!joins.isEmpty()) {
			for (Iterator<Pending> it = joins.iterator(); it.hasNext(); ) {
				Pending j = it.next();
				if (ticks < j.due()) continue;
				it.remove();
				ServerPlayer p = s.getPlayerList().getPlayer(j.player());
				Component msg = message();
				if (p != null && msg != null) unlogged.accept(msg, () -> p.sendSystemMessage(msg));
			}
		}
		long now = System.nanoTime();
		if (now - next >= 0) {
			next = now + EVERY_NANOS;
			Component msg = message();
			List<ServerPlayer> online = s.getPlayerList().getPlayers();
			if (msg != null && !online.isEmpty()) {
				unlogged.accept(msg, () -> {
					for (ServerPlayer p : List.copyOf(online)) p.sendSystemMessage(msg);
				});
			}
		}
	}

	// "[mcstats] This server's stats are tracked by mcstats. See them at https://mcstats.live/<server>/", the link
	// clickable; null while the page isn't known.
	Component message() {
		String url = page.get();
		if (url == null) return null;
		MutableComponent link;
		try {
			java.net.URI uri = java.net.URI.create(url);
			link = Component.literal(url).withStyle(st -> st.withColor(ChatFormatting.AQUA).withUnderlined(true)
					.withClickEvent(dev.mcserverstats.compat.Compat.openUrl(uri))
					.withHoverEvent(dev.mcserverstats.compat.Compat.showText(Component.literal("Click to open in your browser"))));
		} catch (IllegalArgumentException e) {
			link = Component.literal(url).withStyle(ChatFormatting.AQUA);
		}
		return Component.empty()
				.append(Component.literal("[mcstats] ").withStyle(ChatFormatting.GRAY))
				.append(Component.literal("This server's stats are tracked by mcstats. See them at ").withStyle(ChatFormatting.GREEN))
				.append(link);
	}
}
