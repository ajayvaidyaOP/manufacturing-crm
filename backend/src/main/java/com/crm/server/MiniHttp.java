package com.crm.server;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Tiny router + request/response types on top of the JDK HttpServer. */
public final class MiniHttp {
    private MiniHttp() {}

    @FunctionalInterface
    public interface Handler {
        Reply handle(Ctx ctx);
    }

    public static final class Ctx {
        public final Store store;
        public final String method;
        public final String path;
        public Map<String, String> params = Map.of();
        public final Map<String, String> query;
        public final Object bodyObj;
        public final String remoteAddr;
        public final Map<String, String> headers;
        public Auth.AuthUser user;

        public Ctx(Store store, String method, String path, Map<String, String> query,
                   Object bodyObj, String remoteAddr, Map<String, String> headers) {
            this.store = store;
            this.method = method;
            this.path = path;
            this.query = query;
            this.bodyObj = bodyObj;
            this.remoteAddr = remoteAddr;
            this.headers = headers;
        }

        public String param(String name) { return params.get(name); }

        public String q(String name) {
            String v = query.get(name);
            return (v == null || v.isEmpty()) ? null : v;
        }

        public String q(String name, String def) {
            String v = q(name);
            return v == null ? def : v;
        }

        @SuppressWarnings("unchecked")
        public Map<String, Object> body() {
            return bodyObj instanceof Map ? (Map<String, Object>) bodyObj : new LinkedHashMap<>();
        }

        @SuppressWarnings("unchecked")
        public List<Object> bodyList() {
            return bodyObj instanceof List ? (List<Object>) bodyObj : List.of();
        }

        public String bearerToken() {
            String h = headers.get("authorization");
            if (h != null && h.startsWith("Bearer ")) return h.substring(7);
            // Fallbacks for environments whose proxy strips Authorization headers
            // (observed in cloud preview proxies): custom header, then cookie.
            String x = headers.get("x-auth-token");
            if (x != null && !x.isBlank()) return x.trim();
            String cookie = headers.get("cookie");
            if (cookie != null) {
                for (String part : cookie.split(";")) {
                    String kv = part.trim();
                    if (kv.startsWith("crm_token=")) return kv.substring("crm_token=".length());
                }
            }
            return null;
        }

        public long idParam(String name) {
            try {
                long id = Long.parseLong(params.get(name));
                if (id <= 0) throw new NumberFormatException();
                return id;
            } catch (Exception e) {
                throw HttpError.notFound();
            }
        }

        public long idParam() { return idParam("id"); }
    }

    public static final class Reply {
        public int status = 200;
        public Object json;
        public byte[] bytes;
        public String contentType;
        public String filename;
        public final Map<String, String> headers = new LinkedHashMap<>();

        public static Reply ok(Object json) {
            Reply r = new Reply();
            r.json = json;
            return r;
        }

        public static Reply created(Object json) {
            Reply r = new Reply();
            r.status = 201;
            r.json = json;
            return r;
        }

        public static Reply noContent() {
            Reply r = new Reply();
            r.status = 204;
            return r;
        }

        public static Reply bytes(byte[] bytes, String contentType) {
            Reply r = new Reply();
            r.bytes = bytes;
            r.contentType = contentType;
            return r;
        }

        public static Reply bytes(byte[] bytes, String contentType, String filename) {
            Reply r = bytes(bytes, contentType);
            r.filename = filename;
            return r;
        }

        public Reply header(String name, String value) {
            headers.put(name, value);
            return this;
        }
    }

    private record Route(String method, String[] segments, String module, char action, boolean auth, Handler handler) {}

    public static final class Router {
        private final List<Route> routes = new ArrayList<>();

        public Router route(String method, String pattern, String module, char action, boolean auth, Handler handler) {
            routes.add(new Route(method, split(pattern), module, action, auth, handler));
            return this;
        }

        public Router get(String pattern, String module, char action, Handler h) {
            return route("GET", pattern, module, action, true, h);
        }

        public Router post(String pattern, String module, char action, Handler h) {
            return route("POST", pattern, module, action, true, h);
        }

        public Router patch(String pattern, String module, char action, Handler h) {
            return route("PATCH", pattern, module, action, true, h);
        }

        public Router put(String pattern, String module, char action, Handler h) {
            return route("PUT", pattern, module, action, true, h);
        }

        public Router delete(String pattern, String module, char action, Handler h) {
            return route("DELETE", pattern, module, action, true, h);
        }

        /** Authenticated route without a module permission (ownership rules apply inside). */
        public Router getAuth(String pattern, Handler h) { return route("GET", pattern, null, 'r', true, h); }
        public Router postAuth(String pattern, Handler h) { return route("POST", pattern, null, 'c', true, h); }
        public Router patchAuth(String pattern, Handler h) { return route("PATCH", pattern, null, 'u', true, h); }
        public Router putAuth(String pattern, Handler h) { return route("PUT", pattern, null, 'u', true, h); }
        public Router deleteAuth(String pattern, Handler h) { return route("DELETE", pattern, null, 'd', true, h); }

        public Router getPublic(String pattern, Handler h) { return route("GET", pattern, null, 'r', false, h); }
        public Router postPublic(String pattern, Handler h) { return route("POST", pattern, null, 'c', false, h); }
        public Router putPublic(String pattern, Handler h) { return route("PUT", pattern, null, 'u', false, h); }

        private static String[] split(String pattern) {
            String p = pattern.startsWith("/") ? pattern.substring(1) : pattern;
            if (p.isEmpty()) return new String[0];
            return p.split("/");
        }

        /** Returns null when no route matches (caller decides 401 vs 404 like Express middleware order). */
        public Reply dispatch(Ctx ctx) {
            String[] segs = split(ctx.path);
            for (Route route : routes) {
                if (!route.method().equals(ctx.method)) continue;
                if (route.segments().length != segs.length) continue;
                Map<String, String> params = new LinkedHashMap<>();
                boolean match = true;
                for (int i = 0; i < segs.length; i++) {
                    String pat = route.segments()[i];
                    if (pat.startsWith(":")) params.put(pat.substring(1), segs[i]);
                    else if (!pat.equals(segs[i])) { match = false; break; }
                }
                if (!match) continue;
                ctx.params = params;
                if (route.auth()) {
                    String token = ctx.bearerToken();
                    if (token == null) throw HttpError.unauthorized();
                    Auth.AuthUser user = Auth.authenticate(ctx.store, token);
                    if (user == null) throw HttpError.unauthorized("Your session has expired. Please sign in again.");
                    ctx.user = user;
                    if (route.module() != null && !Auth.can(user.role(), route.module(), route.action())) {
                        throw HttpError.forbidden();
                    }
                    // Deletes are admin-only whatever the module matrix says (the delete
                    // buttons are hidden for other roles too). Module-less routes such as
                    // DELETE /sessions are exempt — that is session management, not records.
                    if (route.module() != null && route.action() == 'd' && !"admin".equals(user.role())) {
                        throw HttpError.forbidden("Only an admin can delete records");
                    }
                }
                return route.handler().handle(ctx);
            }
            return null;
        }
    }
}
