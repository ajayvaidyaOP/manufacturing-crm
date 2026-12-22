package com.crm.server;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.List;

/** Business dates are plain YYYY-MM-DD strings in the company time zone (IST by default). */
public final class TimeUtil {
    private static ZoneId zone = ZoneId.of("Asia/Kolkata");

    private TimeUtil() {}

    public static void setZone(String tz) {
        try {
            zone = ZoneId.of(tz);
        } catch (Exception e) {
            System.err.println("Invalid APP_TIMEZONE '" + tz + "', falling back to Asia/Kolkata");
            zone = ZoneId.of("Asia/Kolkata");
        }
    }

    public static ZoneId zone() { return zone; }

    public static String today() {
        return LocalDate.now(zone).toString();
    }

    public static String today(Instant now) {
        return LocalDateTime.ofInstant(now, zone).toLocalDate().toString();
    }

    public static String clockTime() {
        return LocalDateTime.now(zone).format(DateTimeFormatter.ofPattern("HH:mm"));
    }

    public static LocalDate parse(String date) {
        return LocalDate.parse(date);
    }

    public static String addDays(String date, int days) {
        return LocalDate.parse(date).plusDays(days).toString();
    }

    public static String addMonths(String date, int months) {
        return LocalDate.parse(date).plusMonths(months).toString();
    }

    public static int daysBetween(String from, String to) {
        return (int) ChronoUnit.DAYS.between(LocalDate.parse(from), LocalDate.parse(to));
    }

    /** Sunday = 0 … Saturday = 6 (matches the JS Date#getDay convention used in settings). */
    public static int weekday(String date) {
        DayOfWeek dow = LocalDate.parse(date).getDayOfWeek();
        return dow.getValue() % 7;
    }

    public static String nextWorkingDay(String date, List<Integer> offDays) {
        LocalDate d = LocalDate.parse(date).plusDays(1);
        for (int i = 0; i < 7 && offDays.contains(d.getDayOfWeek().getValue() % 7); i++) {
            d = d.plusDays(1);
        }
        return d.toString();
    }

    public static int workingDays(String from, String to, List<Integer> offDays) {
        int count = 0;
        LocalDate end = LocalDate.parse(to);
        for (LocalDate d = LocalDate.parse(from); !d.isAfter(end); d = d.plusDays(1)) {
            if (!offDays.contains(d.getDayOfWeek().getValue() % 7)) count++;
        }
        return count;
    }

    /** Indian financial year (April–March), e.g. "2026-27". */
    public static String financialYear(String date) {
        int year = Integer.parseInt(date.substring(0, 4));
        int month = Integer.parseInt(date.substring(5, 7));
        int start = month >= 4 ? year : year - 1;
        return start + "-" + String.format("%02d", (start + 1) % 100);
    }

    public record FyRange(String start, String end) {}

    public static FyRange fyRange(String fy) {
        int start = Integer.parseInt(fy.substring(0, 4));
        return new FyRange(start + "-04-01", (start + 1) + "-03-31");
    }

    private static final DateTimeFormatter ISO_FMT =
            DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(java.time.ZoneOffset.UTC);

    /** UTC timestamp string like SQLite strftime('%Y-%m-%dT%H:%M:%fZ','now'). */
    public static String nowIso() {
        return ISO_FMT.format(Instant.now());
    }

    public static String instantIso(Instant instant) {
        return ISO_FMT.format(instant);
    }
}
