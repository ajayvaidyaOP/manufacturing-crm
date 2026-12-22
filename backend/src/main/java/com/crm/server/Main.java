package com.crm.server;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.Executors;

/**
 * HTTP entry point: serves the JSON API under /api and the built web app as
 * static files (SPA fallback), with the same security headers as the old
 * Express deployment. Zero external dependencies (JDK HttpServer only).
 */
public final class Main {
    private Main() {}

    private static final int MAX_BODY = 1_000_000;

    public static void main(String[] args) throws Exception {
        Config config = Config.fromEnv();
        TimeUtil.setZone(config.timeZone);
        Store store = Store.open(config.dbPath());

        if (!store.hasUsers()) {
            if (config.demoMode) {
                SeedLoader.loadDemo(store);
                System.out.println("Loaded demo data (DEMO_MODE=true).");
            } else {
                String password = config.adminPassword;
                boolean generated = false;
                if (password == null) {
                    byte[] raw = new byte[12];
                    new SecureRandom().nextBytes(raw);
                    password = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
                    generated = true;
                }
                Map<String, Object> admin = new LinkedHashMap<>();
                admin.put("name", "Administrator");
                admin.put("email", config.adminEmail);
                admin.put("role", "admin");
                admin.put("password_hash", Auth.hashPassword(password));
                store.insert("users", admin);
                System.out.println("Created administrator " + config.adminEmail);
                if (generated) {
                    System.out.println("One-time password (change it after signing in): " + password);
                }
            }
            store.save();
        }

        MiniHttp.Router router = new MiniHttp.Router();
        MiscRoutes.register(router, config);
        CrmRoutes.register(router);
        SalesRoutes.register(router);
        OpsRoutes.register(router);
        HrRoutes.register(router);
        InsightsRoutes.register(router);
        AdminRoutes.register(router);

        HttpServer server = HttpServer.create(new InetSocketAddress(config.host, config.port), 0);
        server.createContext("/", exchange -> handle(exchange, store, router, config));
        server.setExecutor(Executors.newCachedThreadPool());
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            try { store.save(); } catch (IOException ignored) {}
        }));
        server.start();
        System.out.println("CRM running on http://" + config.host + ":" + config.port);
        System.out.println("Data file: " + config.dbPath().toAbsolutePath());
    }

    private static void handle(HttpExchange exchange, Store store, MiniHttp.Router router, Config config) {
        try {
            String path = exchange.getRequestURI().getPath();
            if (path.startsWith("/api/") || path.equals("/api")) {
                handleApi(exchange, store, router, path);
            } else {
                handleStatic(exchange, config, path);
            }
        } catch (Throwable e) {
            try {
                sendJson(exchange, 500, Map.of("error", "Something went wrong"));
            } catch (Exception ignored) {}
        } finally {
            exchange.close();
        }
    }

    private static void handleApi(HttpExchange exchange, Store store, MiniHttp.Router router, String path) throws IOException {
        String method = exchange.getRequestMethod();
        String apiPath = path.length() <= 4 ? "/" : path.substring(4);

        byte[] bodyBytes = exchange.getRequestBody().readAllBytes();
        if (bodyBytes.length > MAX_BODY) {
            sendJson(exchange, 413, Map.of("error", "Request body too large"));
            return;
        }
        Object bodyObj = null;
        if (bodyBytes.length > 0) {
            String text = new String(bodyBytes, StandardCharsets.UTF_8).trim();
            if (!text.isEmpty()) {
                try {
                    bodyObj = Json.parse(text);
                } catch (Exception e) {
                    sendJson(exchange, 400, Map.of("error", "Request body is not valid JSON"));
                    return;
                }
            }
        }

        Map<String, String> headers = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        exchange.getRequestHeaders().forEach((k, v) -> {
            if (!v.isEmpty()) headers.put(k.toLowerCase(), v.get(0));
        });
        // Ctx lookup uses lower-case keys; normalise into a plain map.
        Map<String, String> flatHeaders = new LinkedHashMap<>();
        headers.forEach((k, v) -> flatHeaders.put(k.toLowerCase(), v));

        MiniHttp.Ctx ctx = new MiniHttp.Ctx(store, method, apiPath, parseQuery(exchange.getRequestURI().getRawQuery()),
                bodyObj, exchange.getRemoteAddress().getAddress().getHostAddress(), flatHeaders);

        synchronized (store.lock) {
            try {
                if ("/health".equals(apiPath) && "GET".equals(method)) {
                    sendJson(exchange, 200, Map.of("ok", Boolean.TRUE));
                    return;
                }
                // TEMP request log to trace the preview login flow end-to-end.
                System.err.println("[req] " + java.time.Instant.now() + " " + method + " " + apiPath + " auth=" + (ctx.bearerToken() != null));
                MiniHttp.Reply reply = router.dispatch(ctx);
                if (reply == null) {
                    String token = ctx.bearerToken();
                    if (token == null || Auth.authenticate(store, token) == null) {
                        sendJson(exchange, 401, Map.of("error", "Please sign in"));
                    } else {
                        sendJson(exchange, 404, Map.of("error", "Endpoint not found"));
                    }
                    return;
                }
                writeReply(exchange, reply);
                System.err.println("[req] -> OK " + method + " " + apiPath);
            } catch (HttpError e) {
                System.err.println("[req] -> " + e.status + " " + method + " " + apiPath);
                Map<String, Object> body = new LinkedHashMap<>();
                body.put("error", e.getMessage());
                if (e.details != null && !e.details.isEmpty()) body.put("details", e.details);
                sendJson(exchange, e.status, body);
            } catch (Throwable e) {
                System.err.println("Unhandled error on " + method + " " + apiPath + ": " + e);
                e.printStackTrace();
                sendJson(exchange, 500, Map.of("error", "Something went wrong"));
            } finally {
                try {
                    store.saveIfDirty();
                } catch (IOException ioe) {
                    System.err.println("Failed to save data file: " + ioe);
                }
            }
        }
    }

    private static void writeReply(HttpExchange exchange, MiniHttp.Reply reply) throws IOException {
        reply.headers.forEach((k, v) -> exchange.getResponseHeaders().set(k, v));
        if (reply.bytes != null) {
            exchange.getResponseHeaders().set("Content-Type", reply.contentType == null ? "application/octet-stream" : reply.contentType);
            if (reply.filename != null) {
                exchange.getResponseHeaders().set("Content-Disposition",
                        "attachment; filename=\"" + reply.filename.replace("\"", "") + "\"");
            }
            exchange.sendResponseHeaders(reply.status, reply.bytes.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(reply.bytes);
            }
            return;
        }
        if (reply.status == 204) {
            exchange.sendResponseHeaders(204, -1);
            return;
        }
        sendJson(exchange, reply.status, reply.json);
    }

    private static void sendJson(HttpExchange exchange, int status, Object body) throws IOException {
        byte[] bytes = Json.write(body).getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
        exchange.sendResponseHeaders(status, bytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(bytes);
        }
    }

    private static Map<String, String> parseQuery(String rawQuery) {
        Map<String, String> query = new LinkedHashMap<>();
        if (rawQuery == null || rawQuery.isEmpty()) return query;
        for (String pair : rawQuery.split("&")) {
            int eq = pair.indexOf('=');
            String k = eq < 0 ? pair : pair.substring(0, eq);
            String v = eq < 0 ? "" : pair.substring(eq + 1);
            query.putIfAbsent(URLDecoder.decode(k, StandardCharsets.UTF_8), URLDecoder.decode(v, StandardCharsets.UTF_8));
        }
        return query;
    }

    /* ---------------- static web app ---------------- */

    private static void handleStatic(HttpExchange exchange, Config config, String path) throws IOException {
        if (!"GET".equals(exchange.getRequestMethod()) && !"HEAD".equals(exchange.getRequestMethod())) {
            sendJson(exchange, 404, Map.of("error", "Not found"));
            return;
        }
        Path dist = config.webDistPath();
        Path index = dist.resolve("index.html");
        if (!Files.exists(index)) {
            sendJson(exchange, 404, Map.of("error",
                    "Web app not built yet. Run the web build first (see README)."));
            return;
        }
        String clean = path.replace('\\', '/');
        while (clean.contains("..")) clean = clean.replace("..", "");
        if (clean.equals("/")) clean = "";
        Path candidate = dist.resolve(clean.startsWith("/") ? clean.substring(1) : clean).normalize();
        boolean immutable = clean.startsWith("/assets/");
        if (candidate.startsWith(dist) && Files.isRegularFile(candidate)) {
            serveFile(exchange, candidate, immutable ? "public, max-age=31536000, immutable" : "public, max-age=3600");
            return;
        }
        // SPA fallback: every unknown path serves the app shell.
        serveFile(exchange, index, "no-cache");
    }

    private static void serveFile(HttpExchange exchange, Path file, String cacheControl) throws IOException {
        String name = file.getFileName().toString().toLowerCase();
        String contentType = name.endsWith(".html") ? "text/html; charset=utf-8"
                : name.endsWith(".js") || name.endsWith(".mjs") ? "text/javascript; charset=utf-8"
                : name.endsWith(".css") ? "text/css; charset=utf-8"
                : name.endsWith(".svg") ? "image/svg+xml"
                : name.endsWith(".png") ? "image/png"
                : name.endsWith(".jpg") || name.endsWith(".jpeg") ? "image/jpeg"
                : name.endsWith(".ico") ? "image/x-icon"
                : name.endsWith(".json") ? "application/json; charset=utf-8"
                : name.endsWith(".woff2") ? "font/woff2"
                : name.endsWith(".map") ? "application/json; charset=utf-8"
                : "application/octet-stream";
        exchange.getResponseHeaders().set("Content-Type", contentType);
        exchange.getResponseHeaders().set("Cache-Control", cacheControl);
        exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
        if (contentType.startsWith("text/html")) {
            exchange.getResponseHeaders().set("Content-Security-Policy",
                    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                            + "img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; "
                            + "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'");
        }
        byte[] bytes = Files.readAllBytes(file);
        exchange.sendResponseHeaders(200, bytes.length);
        if (!"HEAD".equals(exchange.getRequestMethod())) {
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(bytes);
            }
        }
    }
}
