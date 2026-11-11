package io.livekit.voiceassistantreactnative;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONObject;

/** A device-local reminder call; contains no voice-session credentials. */
public final class IncomingCall {
    public static final long RING_MILLIS = 45_000L;
    public final String id;
    public final String reason;
    public final String message;
    public final String taskId;
    public final long atMillis;
    public final String atISO;
    public final String name;

    public IncomingCall(String id, String reason, String message, String taskId,
                        long atMillis, String atISO, String name) {
        this.id = text(id, 200, false);
        if (!this.id.matches("[A-Za-z0-9_.:@-]+")) throw new IllegalArgumentException("Invalid call ID");
        if (!("reminder".equals(reason) || "check-in".equals(reason) || "test".equals(reason)
                || "email".equals(reason))) throw new IllegalArgumentException("Invalid call reason");
        this.reason = reason;
        this.message = text(message, 1000, false);
        this.taskId = taskId == null ? null : text(taskId, 200, false);
        if (atMillis <= 0 || atMillis > 8_640_000_000_000_000L - RING_MILLIS)
            throw new IllegalArgumentException("Invalid call time");
        this.atMillis = atMillis;
        this.atISO = atISO == null || atISO.isEmpty() ? iso(atMillis) : text(atISO, 64, false);
        this.name = name == null || name.trim().isEmpty() ? "Nirvana" : text(name, 80, false);
    }

    public long expiresAtMillis() { return atMillis + RING_MILLIS; }

    public JSONObject toJson() {
        try {
            JSONObject json = new JSONObject().put("id", id).put("reason", reason)
                .put("message", message).put("atMillis", atMillis).put("atISO", atISO)
                .put("at", atISO).put("name", name);
            if (taskId != null) json.put("taskId", taskId);
            return json;
        } catch (Exception ignored) { throw new IllegalStateException("Cannot encode incoming call"); }
    }

    public static IncomingCall fromJson(JSONObject json) {
        if (json == null) throw new IllegalArgumentException("Missing incoming call");
        Object time = json.opt("atMillis");
        if (!(time instanceof Number) || !Double.isFinite(((Number) time).doubleValue())
                || ((Number) time).doubleValue() != ((Number) time).longValue())
            throw new IllegalArgumentException("Invalid call time");
        String original = nullableString(json, "atISO");
        if (original == null) original = nullableString(json, "at");
        return new IncomingCall(requiredString(json, "id"), requiredString(json, "reason"),
            requiredString(json, "message"), nullableString(json, "taskId"),
            ((Number) time).longValue(), original, nullableString(json, "name"));
    }

    private static String requiredString(JSONObject json, String key) {
        String value = nullableString(json, key);
        if (value == null) throw new IllegalArgumentException("Missing call field");
        return value;
    }

    private static String nullableString(JSONObject json, String key) {
        Object value = json.opt(key);
        if (value == null || value == JSONObject.NULL) return null;
        if (!(value instanceof String)) throw new IllegalArgumentException("Invalid call field");
        return (String) value;
    }

    private static String text(String value, int limit, boolean allowEmpty) {
        if (value == null || value.length() > limit || (!allowEmpty && value.trim().isEmpty())
                || value.indexOf('\0') >= 0) throw new IllegalArgumentException("Invalid call field");
        return value;
    }

    private static String iso(long time) {
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        format.setTimeZone(TimeZone.getTimeZone("UTC"));
        return format.format(new Date(time));
    }
}
