package dev.mcserverstats.paper;

import java.io.File;
import java.io.IOException;
import java.io.StringReader;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;

import dev.mcserverstats.chatlog.ChatLogMod;
import net.minecraft.server.level.ServerPlayer;
import org.bukkit.Bukkit;
import org.bukkit.OfflinePlayer;
import org.bukkit.configuration.ConfigurationSection;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Player;
import org.bukkit.plugin.Plugin;

// A player's RPG stats for their dashboard page (the gear report's "rpg"), read through PlaceholderAPI: MMOCore's
// level, class, attributes, professions, stats, bound skills, guild, party and quest, plus any placeholders the
// server owner adds in mcstats-rpg.properties. PlaceholderAPI is called by reflection, so the plugin needs none of
// these installed; without PlaceholderAPI there's simply no "rpg".
//
// Called from GearReporter on the server thread (where PlaceholderAPI expects to be), every 10 seconds for players
// whose report may be sent. It asks for everything in one PlaceholderAPI call (two when skills or MythicLib's stats
// need a second look), and which attributes, professions and classes exist is read from MMOCore's own files every
// few minutes, not every time. Only maximums go in (most health, mana…), never what a player has right now, which
// changes every second and would make every report differ.
final class RpgReader implements Function<ServerPlayer, JsonObject> {
	private static final String SEP = "\u001F";
	private static final long SETTINGS_CHECK_MS = 10_000;
	private static final long IDS_MS = 5 * 60_000;
	private static final int MAX_ATTRS = 24;
	private static final int MAX_PROFS = 32;
	private static final int MAX_STATS = 64;
	private static final int MAX_SKILLS = 12;
	private static final int MAX_PARTY = 8;
	private static final int MAX_EXTRAS = 16;
	private static final List<String> DEFAULT_STATS = List.of("max_health", "max_mana", "max_stamina", "max_stellium",
			"health_regeneration", "mana_regeneration", "stamina_regeneration", "stellium_regeneration", "attack_damage",
			"attack_speed", "armor", "armor_toughness", "knockback_resistance", "movement_speed", "critical_strike_chance",
			"critical_strike_power", "skill_critical_strike_chance", "skill_critical_strike_power", "cooldown_reduction",
			"additional_experience", "physical_damage", "magic_damage", "projectile_damage", "weapon_damage", "skill_damage",
			"undead_damage", "pvp_damage", "pve_damage", "defense", "dodge_rating", "parry_rating", "block_power",
			"block_rating", "luck");
	// res: the four resources' maximums, from these stats
	private static final String[][] RESOURCES = { { "health", "max_health" }, { "mana", "max_mana" },
			{ "stamina", "max_stamina" }, { "stellium", "max_stellium" } };
	private static final String[][] POINTS = { { "skill", "skill_points" }, { "class", "class_points" },
			{ "attribute", "attribute_points" }, { "reallocation", "attribute_reallocation_points" },
			{ "skill_tree", "skill_tree_points_global" } };

	// Colour codes as plugins write them: §x§r§r§g§g§b§b, §a / &a, &#rrggbb, <#rrggbb>.
	private static final Pattern COLOUR = Pattern.compile(
			"[§&][xX](?:[§&][0-9a-fA-F]){6}|&#[0-9a-fA-F]{6}|<#[0-9a-fA-F]{6}>|[§&][0-9a-fk-orA-FK-OR]");
	private static final Pattern NUMBER = Pattern.compile("-?\\d[\\d,.]*");
	private static final Pattern THOUSANDS = Pattern.compile(",(\\d{3})(?!\\d)");
	private static final Pattern PLACEHOLDER = Pattern.compile("%[^%\\s]+%");
	private static final Pattern STAT_ID = Pattern.compile("[a-z0-9_]{1,48}");
	private static final Pattern ITEM_ID = Pattern.compile("[a-z0-9_]{1,48}");
	private static final String[] LEGACY = { "000000", "0000aa", "00aa00", "00aaaa", "aa0000", "aa00aa", "ffaa00", "aaaaaa",
			"555555", "5555ff", "55ff55", "55ffff", "ff5555", "ff55ff", "ffff55", "ffffff" };

	private static final String TEMPLATE = """
			# mcstats RPG stats: what each player's dashboard page shows from your RPG plugins, read through
			# PlaceholderAPI. This file was made because PlaceholderAPI is installed. Saved changes are picked up
			# within a few seconds; no restart needed.
			#
			# EVERYTHING SET HERE IS SHOWN TO EVERYONE WHO CAN SEE THE DASHBOARD (players' pages, and on a public
			# server anyone at all). Only add placeholders you'd show anybody: never %player_ip%, or anything else
			# private about a player or the server.

			# false to send no RPG stats at all.
			enabled=true

			# Where MMOCore keeps its files: its attributes.yml, professions/ and classes/ say which attributes,
			# professions and classes there are. Blank: plugins/MMOCore
			mmocore_folder=

			# The MMOCore (or MythicLib) stats to show, by id, separated by commas,
			# e.g. stats=max_health,max_mana,attack_damage,critical_strike_chance,defense
			# Blank: the usual ones (health, mana, stamina and stellium with their regeneration, damage of each kind,
			# attack speed, armor, defense, critical strikes, dodge, parry, block, cooldown reduction, speed, luck).
			stats=

			# How many of a player's bound skill slots to show (0 to 12).
			skill_slots=8

			# Up to 16 placeholders of your own, from any plugin PlaceholderAPI knows, each written as  Label|%placeholder%
			# e.g. extra_1=Coins|%vault_eco_balance_formatted%
			#      extra_2=Rank|%luckperms_primary_group_name%
			""";

	private record Settings(boolean enabled, String mmocoreFolder, List<String> stats, int skillSlots, List<String[]> extras) {
	}

	private record Attribute(String id, String name, Integer max) {
	}

	private record Profession(String id, String name) {
	}

	private record PlayerClass(String icon, Integer max) {
	}

	private record Ids(List<Attribute> attributes, List<Profession> professions, Map<String, PlayerClass> classes) {
	}

	private final Path settingsFile;
	private final Path pluginsFolder;
	private Plugin papi;
	private Method setPlaceholders;
	private Settings settings;
	private long settingsModified = Long.MIN_VALUE;
	private long settingsCheckedAt;
	private Ids ids;
	private String idsFolder;
	private long idsAt;
	private final Set<String> said = new java.util.HashSet<>();

	RpgReader(Path dataFolder, Path pluginsFolder) {
		this.settingsFile = dataFolder.resolve("mcstats-rpg.properties");
		this.pluginsFolder = pluginsFolder;
	}

	@Override
	public JsonObject apply(ServerPlayer serverPlayer) {
		try {
			return read(serverPlayer);
		} catch (Throwable t) {
			note("read", "Couldn't read RPG stats through PlaceholderAPI: " + t);
			return null;
		}
	}

	private JsonObject read(ServerPlayer serverPlayer) throws Exception {
		if (!Bukkit.isPrimaryThread()) return null;
		Plugin placeholders = Bukkit.getPluginManager().getPlugin("PlaceholderAPI");
		if (placeholders == null || !placeholders.isEnabled()) return null;
		if (placeholders != papi) {
			Class<?> api = Class.forName("me.clip.placeholderapi.PlaceholderAPI", true, placeholders.getClass().getClassLoader());
			setPlaceholders = api.getMethod("setPlaceholders", OfflinePlayer.class, String.class);
			papi = placeholders;
		}
		Settings st = settings();
		if (st == null || !st.enabled()) return null;
		boolean mmocore = Bukkit.getPluginManager().isPluginEnabled("MMOCore");
		if (!mmocore && st.extras().isEmpty()) return null;
		Player player = Bukkit.getPlayer(serverPlayer.getUUID());
		if (player == null) return null;

		Ids known = mmocore ? ids(st) : null;
		List<String> stats = new ArrayList<>(st.stats());
		for (String[] r : RESOURCES) {
			if (!stats.contains(r[1])) stats.add(r[1]);
		}

		// Everything in one go.
		Map<String, String> got = new HashMap<>();
		Set<String> ask = new LinkedHashSet<>();
		if (mmocore) {
			for (String p : List.of("level", "experience", "next_level", "level_percent", "class_id", "class", "mana_name",
					"guild_name", "guild_tag", "quest", "quest_progress", "quest_objective")) {
				ask.add(mm(p));
			}
			for (String[] p : POINTS) ask.add(mm(p[1]));
			for (int n = 1; n <= MAX_PARTY; n++) ask.add(mm("party_member_" + n));
			for (int n = 1; n <= st.skillSlots(); n++) {
				ask.add(mm("bound_" + n));
				ask.add(mm("id_bound_" + n));
			}
			for (Attribute a : known.attributes()) {
				ask.add(mm("attribute_" + a.id()));
				ask.add(mm("attribute_points_spent_" + a.id()));
			}
			for (Profession p : known.professions()) {
				ask.add(mm("profession_" + p.id()));
				ask.add(mm("profession_percent_" + p.id()));
				ask.add(mm("profession_experience_" + p.id()));
				ask.add(mm("profession_next_level_" + p.id()));
			}
			for (String s : stats) ask.add(mm("stat_" + s));
		}
		for (String[] e : st.extras()) ask.add(e[1]);
		resolve(player, ask, got);

		// A second go for what the first one decides: each bound skill's level, and MythicLib's value of a stat
		// MMOCore didn't know.
		Set<String> again = new LinkedHashSet<>();
		Map<Integer, String> skillIds = new LinkedHashMap<>();
		if (mmocore) {
			for (int n = 1; n <= st.skillSlots(); n++) {
				String name = value(got, mm("bound_" + n));
				String id = value(got, mm("id_bound_" + n));
				if (name == null || id == null || id.contains(SEP) || id.contains("%")) continue;
				skillIds.put(n, id);
				again.add(mm("skill_level_" + id));
			}
			for (String s : stats) {
				if (number(got, mm("stat_" + s)) == null) again.add("%mythiclib_stat_" + s + "%");
			}
		}
		if (!again.isEmpty()) resolve(player, again, got);

		JsonObject o = new JsonObject();
		o.addProperty("src", mmocore ? "mmocore" : "custom");
		if (mmocore) mmocore(o, got, known, st, stats, skillIds);

		JsonArray extra = new JsonArray();
		for (String[] e : st.extras()) {
			String v = value(got, e[1]);
			if (v == null) continue;
			JsonObject x = new JsonObject();
			x.addProperty("label", e[0]);
			x.addProperty("value", clip(v, 64));
			extra.add(x);
		}
		if (!extra.isEmpty()) o.add("extra", extra);
		return o.size() > 1 ? o : null;
	}

	private void mmocore(JsonObject o, Map<String, String> got, Ids known, Settings st, List<String> stats, Map<Integer, String> skillIds) {
		putNumber(o, "level", number(got, mm("level")));
		putNumber(o, "exp", number(got, mm("experience")));
		putNumber(o, "next", number(got, mm("next_level")));
		putNumber(o, "pct", number(got, mm("level_percent")));

		String classId = value(got, mm("class_id"));
		if (classId != null) {
			JsonObject c = new JsonObject();
			String id = classId.toLowerCase(Locale.ROOT);
			c.addProperty("id", clip(id, 48));
			String raw = got.get(mm("class"));
			String name = value(got, mm("class"));
			if (name != null) c.addProperty("name", clip(name, 48));
			String colour = raw == null ? null : firstColour(raw);
			if (colour != null) c.addProperty("color", colour);
			PlayerClass pc = known.classes().get(id.replace('-', '_'));
			if (pc != null && pc.icon() != null) c.addProperty("icon", pc.icon());
			if (pc != null && pc.max() != null) c.addProperty("max", pc.max());
			o.add("class", c);
		}
		String mana = value(got, mm("mana_name"));
		if (mana != null) o.addProperty("mana_name", clip(mana, 32));

		Map<String, Number> statValues = new LinkedHashMap<>();
		for (String s : stats) {
			Number n = number(got, mm("stat_" + s));
			if (n == null) n = number(got, "%mythiclib_stat_" + s + "%");
			if (n != null) statValues.put(s, n);
		}
		JsonObject res = new JsonObject();
		for (String[] r : RESOURCES) putNumber(res, r[0], statValues.get(r[1]));
		if (res.size() != 0) o.add("res", res);

		JsonObject points = new JsonObject();
		for (String[] p : POINTS) putNumber(points, p[0], number(got, mm(p[1])));
		if (points.size() != 0) o.add("points", points);

		JsonArray attrs = new JsonArray();
		for (Attribute a : known.attributes()) {
			Number v = number(got, mm("attribute_" + a.id()));
			if (v == null) continue;
			JsonObject x = new JsonObject();
			x.addProperty("id", a.id());
			x.addProperty("name", a.name());
			x.addProperty("v", v);
			putNumber(x, "spent", number(got, mm("attribute_points_spent_" + a.id())));
			if (a.max() != null) x.addProperty("max", a.max());
			attrs.add(x);
		}
		if (!attrs.isEmpty()) o.add("attrs", attrs);

		JsonArray profs = new JsonArray();
		for (Profession p : known.professions()) {
			Number level = number(got, mm("profession_" + p.id()));
			if (level == null) continue;
			JsonObject x = new JsonObject();
			x.addProperty("id", p.id());
			x.addProperty("name", p.name());
			x.addProperty("level", level);
			putNumber(x, "pct", number(got, mm("profession_percent_" + p.id())));
			putNumber(x, "exp", number(got, mm("profession_experience_" + p.id())));
			putNumber(x, "next", number(got, mm("profession_next_level_" + p.id())));
			profs.add(x);
		}
		if (!profs.isEmpty()) o.add("profs", profs);

		JsonObject statsOut = new JsonObject();
		for (String s : st.stats()) {
			Number n = statValues.get(s);
			if (n != null) statsOut.addProperty(s, n);
		}
		if (statsOut.size() != 0) o.add("stats", statsOut);

		JsonArray skills = new JsonArray();
		for (Map.Entry<Integer, String> e : skillIds.entrySet()) {
			if (skills.size() >= MAX_SKILLS) break;
			JsonObject x = new JsonObject();
			x.addProperty("slot", e.getKey());
			x.addProperty("id", clip(e.getValue(), 48));
			x.addProperty("name", clip(value(got, mm("bound_" + e.getKey())), 48));
			putNumber(x, "level", number(got, mm("skill_level_" + e.getValue())));
			skills.add(x);
		}
		if (!skills.isEmpty()) o.add("skills", skills);

		String guild = value(got, mm("guild_name"));
		if (guild != null) {
			JsonObject g = new JsonObject();
			g.addProperty("name", clip(guild, 48));
			String tag = value(got, mm("guild_tag"));
			if (tag != null) g.addProperty("tag", clip(tag, 16));
			o.add("guild", g);
		}

		JsonArray party = new JsonArray();
		for (int n = 1; n <= MAX_PARTY; n++) {
			String member = value(got, mm("party_member_" + n));
			if (member == null) break;
			party.add(clip(member, 32));
		}
		if (!party.isEmpty()) o.add("party", party);

		String quest = value(got, mm("quest"));
		if (quest != null) {
			JsonObject q = new JsonObject();
			q.addProperty("name", clip(quest, 64));
			String progress = value(got, mm("quest_progress"));
			if (progress != null) q.addProperty("progress", clip(progress, 64));
			String objective = value(got, mm("quest_objective"));
			if (objective != null) q.addProperty("objective", clip(objective, 120));
			o.add("quest", q);
		}
	}

	/* ---------- PlaceholderAPI ---------- */

	// Fills got with each placeholder's text: one call with them all, separated by a character no placeholder
	// returns; if one did after all (the pieces don't add up), one call each.
	private void resolve(Player player, Set<String> ask, Map<String, String> got) throws Exception {
		if (ask.isEmpty()) return;
		List<String> list = new ArrayList<>(ask);
		String joined = (String) setPlaceholders.invoke(null, player, String.join(SEP, list));
		String[] parts = joined == null ? new String[0] : joined.split(SEP, -1);
		if (parts.length == list.size()) {
			for (int i = 0; i < parts.length; i++) got.put(list.get(i), parts[i]);
			return;
		}
		for (String p : list) got.put(p, (String) setPlaceholders.invoke(null, player, p));
	}

	private static String mm(String identifier) {
		return "%mmocore_" + identifier + "%";
	}

	// A placeholder's text without colours, or null when it didn't resolve (PlaceholderAPI hands the placeholder
	// back), is empty, or says "None".
	private static String value(Map<String, String> got, String placeholder) {
		String raw = got.get(placeholder);
		if (raw == null || raw.equals(placeholder) || PLACEHOLDER.matcher(raw).find()) return null;
		String text = strip(raw).trim();
		return text.isEmpty() || text.equalsIgnoreCase("none") ? null : text;
	}

	// The first number in a placeholder's text: "1,234.5" and "1.234,5"-style decimal commas both read right (a comma
	// followed by exactly three digits separates thousands; any other comma is a decimal point).
	private static Number number(Map<String, String> got, String placeholder) {
		String text = value(got, placeholder);
		if (text == null) return null;
		Matcher m = NUMBER.matcher(text);
		if (!m.find()) return null;
		String s = THOUSANDS.matcher(m.group()).replaceAll("$1").replace(',', '.');
		int dot = s.indexOf('.');
		if (dot >= 0) {
			int second = s.indexOf('.', dot + 1);
			if (second >= 0) s = s.substring(0, second);
		}
		while (s.endsWith(".")) s = s.substring(0, s.length() - 1);
		try {
			double d = Double.parseDouble(s);
			if (!Double.isFinite(d)) return null;
			if (d == Math.rint(d) && Math.abs(d) < 1e15) return (long) d;
			return d;
		} catch (NumberFormatException e) {
			return null;
		}
	}

	private static void putNumber(JsonObject o, String key, Number n) {
		if (n != null) o.addProperty(key, n);
	}

	static String strip(String s) {
		return COLOUR.matcher(s).replaceAll("");
	}

	// The first colour in formatted text, as #rrggbb.
	static String firstColour(String s) {
		Matcher m = COLOUR.matcher(s);
		while (m.find()) {
			String c = m.group();
			if (c.length() >= 14 && (c.charAt(1) == 'x' || c.charAt(1) == 'X')) {
				StringBuilder hex = new StringBuilder("#");
				for (int i = 3; i < c.length(); i += 2) hex.append(c.charAt(i));
				return hex.toString().toLowerCase(Locale.ROOT);
			}
			if (c.startsWith("&#")) return "#" + c.substring(2).toLowerCase(Locale.ROOT);
			if (c.startsWith("<#")) return "#" + c.substring(2, 8).toLowerCase(Locale.ROOT);
			int legacy = Character.digit(Character.toLowerCase(c.charAt(1)), 16);
			if (legacy >= 0) return "#" + LEGACY[legacy];
			// a format code (bold, reset…): keep looking
		}
		return null;
	}

	/* ---------- settings and MMOCore's files ---------- */

	// mcstats-rpg.properties, made with its defaults the first time PlaceholderAPI is found, and read again when
	// it's saved.
	private Settings settings() {
		long now = System.currentTimeMillis();
		if (settings != null && now - settingsCheckedAt < SETTINGS_CHECK_MS) return settings;
		settingsCheckedAt = now;
		try {
			if (!Files.exists(settingsFile)) {
				Files.createDirectories(settingsFile.getParent());
				StringBuilder text = new StringBuilder(TEMPLATE);
				for (int i = 1; i <= MAX_EXTRAS; i++) text.append("extra_").append(i).append("=\n");
				Files.writeString(settingsFile, text, StandardCharsets.UTF_8);
				ChatLogMod.LOG.info("PlaceholderAPI is installed: players' RPG stats go to the dashboard. Created {} to choose what's shown",
						settingsFile);
			}
			long modified = Files.getLastModifiedTime(settingsFile).toMillis();
			if (settings != null && modified == settingsModified) return settings;
			settingsModified = modified;
			settings = load(settingsFile);
		} catch (IOException e) {
			note("settings", "Couldn't read " + settingsFile + ": " + e.getMessage());
			if (settings == null) settings = new Settings(true, "", DEFAULT_STATS, 8, List.of());
		}
		return settings;
	}

	private static Settings load(Path file) throws IOException {
		String text = Files.readString(file, StandardCharsets.UTF_8);
		if (text.startsWith("﻿")) text = text.substring(1);
		Properties p = new Properties();
		p.load(new StringReader(text));
		List<String> stats = new ArrayList<>();
		for (String s : p.getProperty("stats", "").split(",")) {
			String id = s.trim().toLowerCase(Locale.ROOT).replace('-', '_');
			if (STAT_ID.matcher(id).matches() && !stats.contains(id) && stats.size() < MAX_STATS) stats.add(id);
		}
		if (stats.isEmpty()) stats = DEFAULT_STATS;
		int slots = 8;
		try {
			slots = Math.max(0, Math.min(MAX_SKILLS, Integer.parseInt(p.getProperty("skill_slots", "8").trim())));
		} catch (NumberFormatException ignored) {
		}
		List<String[]> extras = new ArrayList<>();
		for (int i = 1; i <= MAX_EXTRAS; i++) {
			String line = p.getProperty("extra_" + i, "").trim();
			int bar = line.indexOf('|');
			if (bar <= 0) continue;
			String label = clip(strip(line.substring(0, bar)).trim(), 40);
			String placeholder = line.substring(bar + 1).trim();
			if (label.isEmpty() || placeholder.isEmpty() || placeholder.contains(SEP)) continue;
			extras.add(new String[] { label, placeholder });
		}
		return new Settings(!p.getProperty("enabled", "true").trim().equalsIgnoreCase("false"),
				p.getProperty("mmocore_folder", "").trim(), List.copyOf(stats), slots, List.copyOf(extras));
	}

	// Which attributes, professions and classes MMOCore has, from its files: attributes.yml's top-level keys,
	// professions/<id>.yml and classes/<id>.yml (ids as MMOCore makes them: lower case, "_" as "-").
	private Ids ids(Settings st) {
		long now = System.currentTimeMillis();
		String folderSetting = st.mmocoreFolder();
		if (ids != null && folderSetting.equals(idsFolder) && now - idsAt < IDS_MS) return ids;
		idsAt = now;
		idsFolder = folderSetting;
		Path folder = folderSetting.isEmpty() ? pluginsFolder.resolve("MMOCore") : Path.of(folderSetting);

		List<Attribute> attributes = new ArrayList<>();
		File attributesFile = folder.resolve("attributes.yml").toFile();
		if (attributesFile.isFile()) {
			YamlConfiguration yaml = YamlConfiguration.loadConfiguration(attributesFile);
			for (String key : yaml.getKeys(false)) {
				if (attributes.size() >= MAX_ATTRS) break;
				ConfigurationSection section = yaml.getConfigurationSection(key);
				if (section == null) continue;
				String id = key.toLowerCase(Locale.ROOT).replace('_', '-');
				String name = clip(strip(section.getString("name", key)).trim(), 48);
				Integer max = section.isInt("max-points") ? section.getInt("max-points") : null;
				attributes.add(new Attribute(id, name, max));
			}
		}

		List<Profession> professions = new ArrayList<>();
		for (File f : ymlFiles(folder.resolve("professions"))) {
			if (professions.size() >= MAX_PROFS) break;
			String id = stem(f).toLowerCase(Locale.ROOT).replace('_', '-');
			YamlConfiguration yaml = YamlConfiguration.loadConfiguration(f);
			professions.add(new Profession(id, clip(strip(yaml.getString("name", id)).trim(), 48)));
		}

		Map<String, PlayerClass> classes = new HashMap<>();
		for (File f : ymlFiles(folder.resolve("classes"))) {
			YamlConfiguration yaml = YamlConfiguration.loadConfiguration(f);
			String icon = yaml.getString("display.item");
			if (icon != null) {
				icon = icon.trim().toLowerCase(Locale.ROOT);
				if (icon.startsWith("minecraft:")) icon = icon.substring(10);
				int colon = icon.indexOf(':');
				if (colon >= 0) icon = icon.substring(0, colon);
				if (!ITEM_ID.matcher(icon).matches()) icon = null;
			}
			Integer max = yaml.isInt("max-level") ? yaml.getInt("max-level") : null;
			classes.put(stem(f).toLowerCase(Locale.ROOT).replace('-', '_'), new PlayerClass(icon, max));
		}
		if (attributes.isEmpty() && professions.isEmpty() && classes.isEmpty()) {
			note("ids " + folder, "MMOCore is on, but no attributes, professions or classes were found in " + folder
					+ " (set mmocore_folder in " + settingsFile.getFileName() + " if they're elsewhere)");
		}
		ids = new Ids(List.copyOf(attributes), List.copyOf(professions), Map.copyOf(classes));
		return ids;
	}

	private static List<File> ymlFiles(Path folder) {
		File[] files = folder.toFile().listFiles((dir, name) -> name.toLowerCase(Locale.ROOT).endsWith(".yml"));
		if (files == null) return List.of();
		Arrays.sort(files);
		return List.of(files);
	}

	private static String stem(File f) {
		String name = f.getName();
		return name.substring(0, name.length() - 4);
	}

	private static String clip(String s, int max) {
		return s == null ? "" : s.length() > max ? s.substring(0, max) : s;
	}

	private void note(String key, String message) {
		if (said.size() < 100 && said.add(key)) ChatLogMod.LOG.info(message);
	}
}
