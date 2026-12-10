package dev.mcserverstats.compat;

import java.util.function.Function;

import com.google.gson.JsonObject;

import dev.mcserverstats.shell.Shell;
import net.minecraft.server.level.ServerPlayer;

// What differs between the Fabric mod, the Paper plugin and the Forge mod in what the mod says, not in what it does:
// where its files are and where its jar goes; plus the one thing only the Paper plugin can read, other plugins' RPG
// stats. The entry point tells the shell (Shell.platform) before the core starts; this reads it from there, so a
// core that takes over while the server runs (2.15.0) knows it too.
public final class Platform {
	private Platform() {
	}

	// "Fabric", "Paper" or "Forge", for log lines and the User-Agent.
	public static String name() {
		return Shell.platform();
	}

	// Where the mod's files are, as a server owner would find them: "config/" or "plugins/mcstats/".
	public static String configFolder() {
		return Shell.configFolder();
	}

	// Where its jar goes: "mods/" or "plugins/".
	public static String jarFolder() {
		return Shell.jarFolder();
	}

	// The mcstats jar in that folder now (the one the server started from, or a newer one put in place since), or
	// null when it can't be told (run from a folder in development).
	public static java.nio.file.Path jar() {
		return Shell.jar();
	}

	// A player's RPG stats for their gear report (2.5.0), called on the server thread; null when this platform has
	// none to read (only the Paper plugin reads them, from PlaceholderAPI).
	public static Function<ServerPlayer, JsonObject> rpg() {
		return Shell.rpg();
	}
}
