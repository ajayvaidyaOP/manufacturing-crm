package com.crm.server;

import java.nio.file.Files;
import java.nio.file.Path;

/** Runtime configuration from environment variables (mirrors the documented .env keys). */
public class Config {
    public int port = 4000;
    public String host = "0.0.0.0";
    public String dbFile;            // nullable → resolved against the repo root
    public boolean demoMode = false;
    public String adminEmail = "admin@yourcompany.local";
    public String adminPassword;     // nullable
    public String integrationApiKey = "";
    public String timeZone = "Asia/Kolkata";
    public int sessionHours = 12;
    public String frameAncestors = "'self'"; // add your website domain here to allow embedding
    public String webDist;           // nullable → resolved against the repo root

    public static Config fromEnv() {
        Config c = new Config();
        c.port = parseInt(System.getenv("PORT"), 4000);
        String host = System.getenv("HOST");
        if (host != null && !host.isBlank()) c.host = host;
        c.dbFile = blankToNull(System.getenv("DB_FILE"));
        c.demoMode = "true".equals(System.getenv("DEMO_MODE"));
        String adminEmail = System.getenv("ADMIN_EMAIL");
        if (adminEmail != null && !adminEmail.isBlank()) c.adminEmail = adminEmail;
        c.adminPassword = blankToNull(System.getenv("ADMIN_PASSWORD"));
        String key = System.getenv("INTEGRATION_API_KEY");
        c.integrationApiKey = key == null ? "" : key;
        String tz = System.getenv("APP_TIMEZONE");
        if (tz != null && !tz.isBlank()) c.timeZone = tz;
        c.sessionHours = parseInt(System.getenv("SESSION_HOURS"), 12);
        String fa = System.getenv("FRAME_ANCESTORS");
        if (fa != null && !fa.isBlank()) c.frameAncestors = fa;
        c.webDist = blankToNull(System.getenv("WEB_DIST"));
        return c;
    }

    private static String blankToNull(String v) {
        return (v == null || v.isBlank()) ? null : v;
    }

    private static int parseInt(String v, int def) {
        if (v == null || v.isBlank()) return def;
        try { return Integer.parseInt(v.trim()); } catch (Exception e) { return def; }
    }

    /** Walk up from the working directory looking for the repo root (contains frontend/). */
    public static Path repoRoot() {
        Path dir = Path.of("").toAbsolutePath();
        for (int i = 0; i < 5 && dir != null; i++) {
            if (Files.isDirectory(dir.resolve("frontend"))) return dir;
            dir = dir.getParent();
        }
        return Path.of("").toAbsolutePath();
    }

    public Path dbPath() {
        if (dbFile != null) {
            Path p = Path.of(dbFile);
            return p.isAbsolute() ? p : Path.of("").toAbsolutePath().resolve(p).normalize();
        }
        return repoRoot().resolve("data").resolve("crm.json");
    }

    public Path webDistPath() {
        if (webDist != null) {
            Path p = Path.of(webDist);
            return p.isAbsolute() ? p : Path.of("").toAbsolutePath().resolve(p).normalize();
        }
        return repoRoot().resolve("frontend").resolve("dist");
    }
}
