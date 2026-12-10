package dev.mcserverstats.compat;

import java.util.function.Function;

import com.google.gson.JsonObject;

import net.minecraft.server.level.ServerPlayer;

// What differs between the Fabric mod and the Paper plugin in what the mod says, not in what it does: where its
// files are and where its jar goes; plus the one thing only the Paper plugin can read, other plugins' RPG stats.
// Set once by the entry point (FabricEntry, PaperPlugin) before anything else runs; the defaults are Fabric's.
public final class Platform {
	private Platform() {
	}

	private static volatile String name = "Fabric";
	private static volatile String configFolder = "config/";
	private static volatile String jarFolder = "mods/";
	// A player's RPG stats for their gear report (2.5.0): read from PlaceholderAPI on Paper (RpgReader), so only
	// the Paper plugin sets it. Null on Fabric, and the report simply has none.
	private static volatile Function<ServerPlayer, JsonObject> rpg;
	// This mod's own jar file (2.14.0), which the AutoUpdater puts a newer one in place of; null when it can't be told
	// (run from a folder in development, or a loader that doesn't say).
	private static volatile java.nio.file.Path jar;

	public static void set(String name, String configFolder, String jarFolder) {
		Platform.name = name;
		Platform.configFolder = configFolder;
		Platform.jarFolder = jarFolder;
	}

	// "Fabric" or "Paper", for log lines and the User-Agent.
	public static String name() {
		return name;
	}

	// Where the mod's files are, as a server owner would find them: "config/" or "plugins/mcstats/".
	public static String configFolder() {
		return configFolder;
	}

	// Where its jar goes: "mods/" or "plugins/".
	public static String jarFolder() {
		return jarFolder;
	}

	// Set by the entry point before it makes ChatLogMod. Only a regular .jar file counts.
	public static void jar(java.nio.file.Path file) {
		jar = file != null && java.nio.file.Files.isRegularFile(file) && file.getFileName().toString().endsWith(".jar")
				? file.toAbsolutePath().normalize() : null;
	}

	public static java.nio.file.Path jar() {
		return jar;
	}

	public static void rpg(Function<ServerPlayer, JsonObject> reader) {
		rpg = reader;
	}

	// Called on the server thread; null when this platform has no RPG stats to read.
	public static Function<ServerPlayer, JsonObject> rpg() {
		return rpg;
	}
}
