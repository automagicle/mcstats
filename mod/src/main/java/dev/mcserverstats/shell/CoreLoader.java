package dev.mcserverstats.shell;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Path;
import java.security.CodeSource;
import java.security.ProtectionDomain;
import java.security.cert.Certificate;
import java.util.jar.JarEntry;
import java.util.jar.JarFile;

// Loads a newer mcstats core from its jar while the server runs (Shell.live). The core's classes come from that jar,
// ahead of the copies in the jar the server started with; everything else (the game, the loader, Gson, the shell
// itself, the mixins and the Fabric, Paper and Forge code) comes from the loader that loaded the shell, so the core
// and the shell share the game's classes and the Core interface.
//
// The jar stays open as long as the core might load a class from it, which is until the server stops: a jar renamed
// to .old after that is still read through the open file (Linux and macOS).
final class CoreLoader extends ClassLoader {
	static {
		registerAsParallelCapable();
	}

	// What stays with the shell: its own package, the loader-specific code and the mixins.
	private static final String[] SHELL = {
			"dev.mcserverstats.shell.", "dev.mcserverstats.fabric.", "dev.mcserverstats.paper.", "dev.mcserverstats.forge.",
			"dev.mcserverstats.chatlog.mixin.", "dev.mcserverstats.liveview.mc.mixin.",
	};

	private final JarFile jar;
	private final ProtectionDomain domain;

	CoreLoader(Path file, ClassLoader parent) throws IOException {
		super("mcstats-core", parent);
		jar = new JarFile(file.toFile());
		domain = new ProtectionDomain(new CodeSource(file.toUri().toURL(), (Certificate[]) null), null, this, null);
	}

	// Whether a class is the core's: mcstats', and not the shell's.
	static boolean core(String name) {
		if (!name.startsWith("dev.mcserverstats.")) return false;
		for (String s : SHELL) {
			if (name.startsWith(s)) return false;
		}
		return true;
	}

	@Override
	protected Class<?> loadClass(String name, boolean resolve) throws ClassNotFoundException {
		if (!core(name)) return super.loadClass(name, resolve);
		synchronized (getClassLoadingLock(name)) {
			Class<?> c = findLoadedClass(name);
			if (c == null) c = findClass(name);
			if (resolve) resolveClass(c);
			return c;
		}
	}

	@Override
	protected Class<?> findClass(String name) throws ClassNotFoundException {
		if (!core(name)) throw new ClassNotFoundException(name);
		JarEntry e = jar.getJarEntry(name.replace('.', '/') + ".class");
		if (e == null) throw new ClassNotFoundException(name);
		try (InputStream in = jar.getInputStream(e)) {
			byte[] b = in.readAllBytes();
			return defineClass(name, b, 0, b.length, domain);
		} catch (IOException x) {
			throw new ClassNotFoundException(name, x);
		}
	}

	void close() {
		try {
			jar.close();
		} catch (IOException ignored) {
		}
	}
}
