package com.crm.server;

import java.util.Map;

/** Error carrying an HTTP status (and optional per-field details), like the old HttpError. */
public class HttpError extends RuntimeException {
    public final int status;
    public final Map<String, String> details;

    public HttpError(int status, String message) {
        this(status, message, null);
    }

    public HttpError(int status, String message, Map<String, String> details) {
        super(message);
        this.status = status;
        this.details = details;
    }

    public static HttpError badRequest(String message) { return new HttpError(400, message); }
    public static HttpError badRequest(String message, Map<String, String> details) { return new HttpError(400, message, details); }
    public static HttpError unauthorized() { return new HttpError(401, "Please sign in"); }
    public static HttpError unauthorized(String message) { return new HttpError(401, message); }
    public static HttpError forbidden() { return new HttpError(403, "You don't have permission to do this"); }
    public static HttpError forbidden(String message) { return new HttpError(403, message); }
    public static HttpError notFound() { return new HttpError(404, "Record not found"); }
    public static HttpError notFound(String what) { return new HttpError(404, what + " not found"); }
    public static HttpError conflict(String message) { return new HttpError(409, message); }
}
