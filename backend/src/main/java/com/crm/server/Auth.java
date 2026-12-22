package com.crm.server;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

/** Authentication, sessions, role permissions and password hashing (PBKDF2). */
public final class Auth {
    private Auth() {}

    public record AuthUser(long id, String name, String email, String role, Long employeeId) {}

    public static final Map<String, String> ROLES = new LinkedHashMap<>();
    static {
        ROLES.put("admin", "Administrator");
        ROLES.put("sales_manager", "Sales Manager");
        ROLES.put("sales", "Sales Executive");
        ROLES.put("engineer", "Service Engineer");
        ROLES.put("production", "Production & QC");
        ROLES.put("accounts", "Accounts");
        ROLES.put("hr", "HR Manager");
    }

    public static final List<String> MODULES = List.of(
            "leads", "accounts", "contacts", "opportunities", "tenders", "quotations", "orders", "payments",
            "products", "batches", "welds", "tickets", "amc", "activities",
            "employees", "leaves", "attendance", "certifications", "expenses", "incentives",
            "reports", "users", "settings");

    // r = read, c = create, u = update, d = delete, a = approve (or pay)
    private static final Map<String, Map<String, String>> MATRIX = new LinkedHashMap<>();

    static {
        Map<String, String> everything = new LinkedHashMap<>();
        for (String m : MODULES) everything.put(m, "rcuda");
        MATRIX.put("admin", everything);

        MATRIX.put("sales_manager", grant(
                "leads=rcud", "accounts=rcud", "contacts=rcud", "opportunities=rcud", "tenders=rcud",
                "quotations=rcuda", "orders=rcu", "payments=r", "products=r", "batches=r", "welds=r",
                "tickets=rcu", "amc=rcu", "activities=rcud", "employees=r", "leaves=ra", "attendance=r",
                "certifications=r", "expenses=ra", "incentives=r", "reports=r"));

        MATRIX.put("sales", grant(
                "leads=rcu", "accounts=rcu", "contacts=rcud", "opportunities=rcu", "tenders=rcu",
                "quotations=rcu", "orders=rc", "payments=r", "products=r", "batches=r",
                "tickets=rcu", "amc=r", "activities=rcud"));

        MATRIX.put("engineer", grant(
                "accounts=r", "contacts=r", "tickets=rcu", "amc=r", "welds=rcu", "batches=r",
                "products=r", "orders=r", "activities=rcud"));

        MATRIX.put("production", grant(
                "accounts=r", "products=rcu", "batches=rcu", "orders=ru", "welds=r", "tickets=r", "activities=rcud"));

        MATRIX.put("accounts", grant(
                "accounts=r", "contacts=r", "quotations=r", "orders=ru", "payments=rcd", "products=r",
                "expenses=ra", "reports=r", "activities=rcud"));

        MATRIX.put("hr", grant(
                "employees=rcud", "leaves=ra", "attendance=rcu", "certifications=rcud", "expenses=ra",
                "incentives=r", "reports=r", "activities=rcud"));
    }

    private static Map<String, String> grant(String... pairs) {
        Map<String, String> m = new LinkedHashMap<>();
        for (String p : pairs) {
            int i = p.indexOf('=');
            m.put(p.substring(0, i), p.substring(i + 1));
        }
        return m;
    }

    public static boolean can(String role, String module, char action) {
        Map<String, String> g = MATRIX.get(role);
        if (g == null) return false;
        String actions = g.get(module);
        return actions != null && actions.indexOf(action) >= 0;
    }

    public static Map<String, String> permissionsFor(String role) {
        Map<String, String> g = MATRIX.get(role);
        return g == null ? Map.of() : new LinkedHashMap<>(g);
    }

    /** These roles may only change records they own (or unowned ones). */
    public static final Set<String> OWNER_RESTRICTED = Set.of("sales", "engineer");

    // ---------- passwords (PBKDF2WithHmacSHA256) ----------

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final int ITERATIONS = 120_000;

    public static String hashPassword(String password) {
        byte[] salt = new byte[16];
        RANDOM.nextBytes(salt);
        byte[] hash = pbkdf2(password, salt, ITERATIONS);
        Base64.Encoder b64 = Base64.getEncoder();
        return "pbkdf2$" + ITERATIONS + "$" + b64.encodeToString(salt) + "$" + b64.encodeToString(hash);
    }

    private static byte[] pbkdf2(String password, byte[] salt, int iterations) {
        try {
            PBEKeySpec spec = new PBEKeySpec(password.toCharArray(), salt, iterations, 256);
            return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
        } catch (Exception e) {
            throw new RuntimeException("Password hashing failed", e);
        }
    }

    public static boolean verifyPassword(String password, String stored) {
        if (password == null || stored == null) return false;
        String[] parts = stored.split("\\$");
        if (parts.length != 4 || !parts[0].equals("pbkdf2")) return false;
        try {
            int iterations = Integer.parseInt(parts[1]);
            byte[] salt = Base64.getDecoder().decode(parts[2]);
            byte[] expected = Base64.getDecoder().decode(parts[3]);
            byte[] actual = pbkdf2(password, salt, iterations);
            return MessageDigest.isEqual(actual, expected);
        } catch (Exception e) {
            return false;
        }
    }

    // ---------- sessions ----------

    private static String sha256Hex(String token) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(token.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : digest) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    public static String createSession(Store store, long userId, int hours) {
        byte[] raw = new byte[32];
        RANDOM.nextBytes(raw);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
        String now = TimeUtil.nowIso();
        store.table("sessions").removeIf(r -> {
            String exp = Vals.str(r.get("expires_at"));
            return exp == null || exp.compareTo(now) < 0;
        });
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("token_hash", sha256Hex(token));
        row.put("user_id", userId);
        row.put("expires_at", TimeUtil.instantIso(Instant.now().plusSeconds(hours * 3600L)));
        store.insertRaw("sessions", row);
        return token;
    }

    public static void destroySession(Store store, String token) {
        if (token == null) return;
        String hash = sha256Hex(token);
        store.table("sessions").removeIf(r -> hash.equals(r.get("token_hash")));
        store.markDirty();
    }

    public static void destroyUserSessions(Store store, long userId) {
        store.table("sessions").removeIf(r -> Vals.lng(r.get("user_id"), -1) == userId);
        store.markDirty();
    }

    /** Returns the signed-in user for a bearer token, or null if missing/expired/inactive. */
    public static AuthUser authenticate(Store store, String token) {
        if (token == null || token.isBlank()) return null;
        String hash = sha256Hex(token);
        String now = TimeUtil.nowIso();
        for (Map<String, Object> s : store.table("sessions")) {
            if (!hash.equals(s.get("token_hash"))) continue;
            String exp = Vals.str(s.get("expires_at"));
            if (exp == null || exp.compareTo(now) <= 0) return null;
            long userId = Vals.lng(s.get("user_id"), -1);
            Map<String, Object> u = store.find("users", userId);
            if (u == null || !Vals.truthy(u.get("active"))) return null;
            return new AuthUser(userId, Vals.getStr(u, "name"), Vals.getStr(u, "email"),
                    Vals.getStr(u, "role"), Vals.lngObj(u.get("employee_id")));
        }
        return null;
    }

    /** Session payload returned by /auth/login and /auth/me. */
    public static Map<String, Object> profile(Store store, long userId) {
        Map<String, Object> u = store.find("users", userId);
        Map<String, Object> user = new LinkedHashMap<>();
        user.put("id", Vals.lng(u.get("id"), userId));
        user.put("name", Vals.getStr(u, "name"));
        user.put("email", Vals.getStr(u, "email"));
        user.put("role", Vals.getStr(u, "role"));
        user.put("roleName", ROLES.get(Vals.getStr(u, "role")));
        user.put("employeeId", u.get("employee_id"));
        Map<String, Object> emp = u.get("employee_id") == null ? null : store.find("employees", u.get("employee_id"));
        user.put("designation", emp == null ? null : emp.get("designation"));
        user.put("empCode", emp == null ? null : emp.get("emp_code"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("user", user);
        out.put("permissions", permissionsFor(Vals.getStr(u, "role")));
        return out;
    }

    /** Small fixed-window limiter; enough for a single-process deployment. */
    public static final class RateLimiter {
        private final int max;
        private final long windowMs;
        private final Map<String, long[]> hits = new LinkedHashMap<>();

        public RateLimiter(int max, long windowMs) {
            this.max = max;
            this.windowMs = windowMs;
        }

        public synchronized boolean tryAcquire(String key) {
            long[] entry = entryFor(key);
            return ++entry[0] <= max;
        }

        /** True when this key has used up its allowance in the current window. */
        public synchronized boolean isLimited(String key) {
            long[] entry = hits.get(key);
            return entry != null && entry[1] >= System.currentTimeMillis() && entry[0] >= max;
        }

        /** Counts one failed attempt (successful sign-ins never count against the limit). */
        public synchronized void recordFailure(String key) {
            entryFor(key)[0]++;
        }

        /** Clears the counter (called after a successful sign-in). */
        public synchronized void reset(String key) {
            hits.remove(key);
        }

        private long[] entryFor(String key) {
            long now = System.currentTimeMillis();
            long[] entry = hits.get(key);
            if (entry == null || entry[1] < now) {
                if (hits.size() > 5000) hits.entrySet().removeIf(e -> e.getValue()[1] < now);
                entry = new long[]{0, now + windowMs};
                hits.put(key, entry);
            }
            return entry;
        }
    }
}
