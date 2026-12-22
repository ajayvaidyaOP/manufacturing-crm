package com.crm.server;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

/**
 * Loads the bundled demo fixture (demo-seed.json on the classpath) into the
 * store and gives every demo login the shared demo password, hashed properly.
 */
public final class SeedLoader {
    private SeedLoader() {}

    @SuppressWarnings("unchecked")
    public static void loadDemo(Store store) throws Exception {
        try (InputStream in = SeedLoader.class.getResourceAsStream("/demo-seed.json")) {
            if (in == null) throw new IllegalStateException("demo-seed.json not found on the classpath");
            String text = new String(in.readAllBytes(), StandardCharsets.UTF_8);
            Map<String, Object> root = Json.parseObj(text);
            store.adoptRoot(root);
        }
        Map<String, List<Map<String, Object>>> tables = store.tables();
        List<Map<String, Object>> users = tables.getOrDefault("users", List.of());
        String demoHash = null;
        for (Map<String, Object> user : users) {
            Object hash = user.get("password_hash");
            if (!(hash instanceof String h) || !h.startsWith("pbkdf2$")) {
                if (demoHash == null) demoHash = Auth.hashPassword(MiscRoutes.DEMO_PASSWORD);
                user.put("password_hash", demoHash);
            }
        }
        // Sessions from the fixture must never be honoured.
        List<Map<String, Object>> sessions = tables.get("sessions");
        if (sessions != null) sessions.clear();
        store.markDirty();
    }
}
