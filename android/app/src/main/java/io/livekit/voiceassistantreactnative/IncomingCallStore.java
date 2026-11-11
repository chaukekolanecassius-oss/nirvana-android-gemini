package io.livekit.voiceassistantreactnative;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

/** One atomically committed state record, shared by alarms, notification actions and the bridge. */
public final class IncomingCallStore {
    static final Object LOCK = new Object();
    static final int MAX_RECORDS = 1024;
    static final int MAX_EVENTS = 256;
    static final long VOICE_LEASE_MILLIS = 60_000L;
    static final long ANSWER_DELIVERY_MILLIS = 120_000L;
    private static final long RECORD_RETENTION_MILLIS = 30L * 24 * 60 * 60 * 1000;
    private static final int MAX_BYTES = 4 * 1024 * 1024;
    private static IncomingCallStore instance;

    interface Backend { String read(); boolean write(String value); }
    private final Backend backend;
    private final Runnable changed;
    private State state;
    private String storageError;
    private boolean corrupt;

    public static IncomingCallStore get(Context context) {
        synchronized (LOCK) {
            if (instance == null) {
                Context app = context.getApplicationContext();
                SharedPreferences preferences = app.getSharedPreferences("nirvana-native-incoming-v1", Context.MODE_PRIVATE);
                instance = new IncomingCallStore(new Backend() {
                    public String read() { return preferences.getString("state", null); }
                    public boolean write(String value) { return preferences.edit().putString("state", value).commit(); }
                }, () -> app.sendBroadcast(new Intent(IncomingCallReceiver.ACTION_CALL_STATE_CHANGED).setPackage(app.getPackageName())));
            }
            return instance;
        }
    }

    IncomingCallStore(Backend backend, Runnable changed) {
        this.backend = backend;
        this.changed = changed;
        try {
            String saved = backend.read();
            state = saved == null ? new State() : decode(saved);
        } catch (Exception ignored) {
            state = new State();
            corrupt = true;
            storageError = "Native call storage could not be read";
        }
    }

    public IncomingCall getCall(String id) {
        synchronized (LOCK) { Entry entry = state.records.get(id); return entry == null ? null : entry.call; }
    }

    public IncomingCall getActiveCall(long now) {
        synchronized (LOCK) {
            Entry entry = state.records.get(state.activeId);
            if (entry == null || !"ringing".equals(entry.status)) return null;
            if (now >= entry.call.expiresAtMillis()) { finish(entry.call.id, "missed", now); return null; }
            return entry.call;
        }
    }

    public boolean hasVoiceBusy(long now) {
        synchronized (LOCK) { return now < state.voiceBusyUntil && state.voiceBusyUntil <= now + VOICE_LEASE_MILLIS; }
    }

    public boolean setVoiceBusy(boolean busy, long now) {
        synchronized (LOCK) {
            State next = state.copy();
            if (busy) {
                next.voiceBusyUntil = now + VOICE_LEASE_MILLIS;
                next.voiceBusyOwner = "web";
            } else if (!hasPendingAnswer(next, now, next.voiceBusyOwner)) {
                // A newly loading web page must not release the native Answer/unlock reservation.
                next.voiceBusyUntil = 0;
                next.voiceBusyOwner = "";
            }
            return commit(next);
        }
    }

    private static boolean hasPendingAnswer(State value, long now, String callId) {
        for (PendingEvent event : value.events.values()) {
            if ("answer".equals(event.action) && (callId == null || event.call.id.equals(callId))
                    && now >= event.createdAtMillis && now - event.createdAtMillis <= ANSWER_DELIVERY_MILLIS) return true;
        }
        return false;
    }

    public boolean beginRinging(IncomingCall call, long now) {
        synchronized (LOCK) {
            if (call == null || corrupt || state.records.containsKey(call.id) || call.atMillis > now + 1000
                    || now - call.atMillis > RECORD_RETENTION_MILLIS) return false;
            State next = state.copy();
            prune(next, now);
            if (next.records.size() >= MAX_RECORDS || next.events.size() >= MAX_EVENTS) return false;
            Entry previous = next.records.get(next.activeId);
            if (previous != null && "ringing".equals(previous.status)) {
                if (now < previous.call.expiresAtMillis()) {
                    // Keep one durable event slot reserved for the call the user can answer.
                    if (next.events.size() >= MAX_EVENTS - 1) return false;
                    Entry blocked = new Entry(call, "ringing", "");
                    next.records.put(call.id, blocked);
                    complete(next, blocked, "missed", now >= call.expiresAtMillis() ? "expired" : "busy", now);
                    commit(next);
                    return false;
                }
                complete(next, previous, "missed", "timeout", now);
            }
            if (next.events.size() >= MAX_EVENTS) return false;
            Entry entry = new Entry(call, "ringing", UUID.randomUUID().toString());
            next.records.put(call.id, entry);
            if (now >= call.expiresAtMillis() || hasVoiceBusy(now) || hasPendingAnswer(state, now, null)) {
                if (next.events.size() >= MAX_EVENTS) return false;
                complete(next, entry, "missed", now >= call.expiresAtMillis() ? "expired" : "busy", now);
                commit(next);
                return false;
            }
            next.activeId = call.id;
            return commit(next);
        }
    }

    public IncomingCall finish(String id, String action, long now) {
        synchronized (LOCK) {
            if (!("answer".equals(action) || "decline".equals(action) || "missed".equals(action))) return null;
            Entry current = state.records.get(id);
            if (current == null || !id.equals(state.activeId) || !"ringing".equals(current.status)
                    || state.events.size() >= MAX_EVENTS) return null;
            if ("missed".equals(action) && now < current.call.expiresAtMillis()) return null;
            String outcome = now >= current.call.expiresAtMillis() ? "missed" : action;
            State next = state.copy();
            complete(next, next.records.get(id), outcome, "missed".equals(outcome) ? "timeout" : "user", now);
            if ("answer".equals(outcome)) {
                next.voiceBusyUntil = now + VOICE_LEASE_MILLIS;
                next.voiceBusyOwner = id;
            }
            if (!commit(next)) return null;
            return outcome.equals(action) ? current.call : null;
        }
    }

    public boolean cancel(String id) {
        synchronized (LOCK) {
            Entry current = state.records.get(id);
            if (current == null || !"ringing".equals(current.status)) return false;
            State next = state.copy();
            Entry entry = next.records.get(id);
            entry.status = "cancelled";
            entry.token = "";
            if (id.equals(next.activeId)) next.activeId = "";
            return commit(next);
        }
    }

    public IncomingCall missBusy(String id, long now) {
        synchronized (LOCK) {
            Entry current = state.records.get(id);
            if (current == null || !id.equals(state.activeId) || !"ringing".equals(current.status)
                    || state.events.size() >= MAX_EVENTS) return null;
            State next = state.copy();
            complete(next, next.records.get(id), "missed", "busy", now);
            return commit(next) ? current.call : null;
        }
    }

    String actionToken(String id) {
        synchronized (LOCK) {
            Entry entry = state.records.get(id);
            return entry != null && "ringing".equals(entry.status) && id.equals(state.activeId) ? entry.token : null;
        }
    }

    boolean matchesActionToken(String id, String candidate) {
        synchronized (LOCK) {
            String expected = actionToken(id);
            return expected != null && candidate != null && candidate.length() <= 100
                && MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), candidate.getBytes(StandardCharsets.UTF_8));
        }
    }

    public JSONArray pendingEvents() {
        JSONArray events = new JSONArray();
        for (PendingEvent event : pendingEventList()) events.put(event.toJson(System.currentTimeMillis()));
        return events;
    }

    List<PendingEvent> pendingEventList() {
        synchronized (LOCK) { return new ArrayList<>(state.events.values()); }
    }

    public boolean ack(String eventId) {
        synchronized (LOCK) {
            if (!state.events.containsKey(eventId)) return false;
            State next = state.copy();
            next.events.remove(eventId);
            return commit(next);
        }
    }

    public boolean cancelPendingAnswer(String callId, long now) {
        synchronized (LOCK) {
            Entry current = state.records.get(callId);
            if (current == null || !"answer".equals(current.status)) return false;
            State next = state.copy();
            boolean removed = next.events.entrySet().removeIf(event -> event.getValue().call.id.equals(callId)
                && "answer".equals(event.getValue().action));
            if (!removed) return false;
            complete(next, next.records.get(callId), "decline", "unlock_cancelled", now);
            if (callId.equals(next.voiceBusyOwner)) {
                next.voiceBusyUntil = 0;
                next.voiceBusyOwner = "";
            }
            return commit(next);
        }
    }

    public String getStorageError() { synchronized (LOCK) { return storageError; } }

    private boolean commit(State next) {
        if (corrupt) return false;
        try {
            if (!backend.write(encode(next))) { storageError = "Native call storage could not be saved"; return false; }
            state = next;
            storageError = null;
            try { if (changed != null) changed.run(); } catch (RuntimeException ignored) { /* Durable state remains committed. */ }
            return true;
        } catch (Exception ignored) { storageError = "Native call storage could not be saved"; return false; }
    }

    private static void complete(State target, Entry entry, String action, String cause, long now) {
        entry.status = action;
        entry.token = "";
        if (entry.call.id.equals(target.activeId)) target.activeId = "";
        String eventId = UUID.nameUUIDFromBytes((entry.call.id + ":" + action).getBytes(StandardCharsets.UTF_8)).toString();
        target.events.put(eventId, new PendingEvent(eventId, entry.call, action, cause, now));
    }

    private static void prune(State target, long now) {
        target.records.entrySet().removeIf(record -> !"ringing".equals(record.getValue().status)
            && now - record.getValue().call.atMillis > RECORD_RETENTION_MILLIS
            && target.events.values().stream().noneMatch(event -> event.call.id.equals(record.getKey())));
    }

    static final class PendingEvent {
        final String eventId;
        final IncomingCall call;
        final String action;
        final String cause;
        final long createdAtMillis;
        PendingEvent(String eventId, IncomingCall call, String action, String cause, long time) {
            this.eventId = eventId; this.call = call; this.action = action; this.cause = cause; this.createdAtMillis = time;
        }
        JSONObject toJson(long now) {
            try {
                return new JSONObject().put("eventId", eventId).put("callId", call.id).put("call", call.toJson())
                    .put("action", action).put("cause", cause).put("createdAtMillis", createdAtMillis)
                    .put("canStartVoice", "answer".equals(action) && now >= createdAtMillis
                        && now - createdAtMillis <= ANSWER_DELIVERY_MILLIS);
            } catch (Exception ignored) { throw new IllegalStateException("Cannot encode call action"); }
        }
    }

    private static final class Entry {
        final IncomingCall call;
        String status;
        String token;
        Entry(IncomingCall call, String status, String token) { this.call = call; this.status = status; this.token = token; }
        Entry copy() { return new Entry(call, status, token); }
    }

    private static final class State {
        String activeId = "";
        long voiceBusyUntil;
        String voiceBusyOwner = "";
        final LinkedHashMap<String, Entry> records = new LinkedHashMap<>();
        final LinkedHashMap<String, PendingEvent> events = new LinkedHashMap<>();
        State copy() {
            State copy = new State(); copy.activeId = activeId; copy.voiceBusyUntil = voiceBusyUntil; copy.voiceBusyOwner = voiceBusyOwner;
            for (Map.Entry<String, Entry> entry : records.entrySet()) copy.records.put(entry.getKey(), entry.getValue().copy());
            copy.events.putAll(events);
            return copy;
        }
    }

    private static void writeCall(DataOutputStream out, IncomingCall call) throws Exception {
        out.writeUTF(call.id); out.writeUTF(call.reason); out.writeUTF(call.message); out.writeUTF(call.taskId == null ? "" : call.taskId);
        out.writeLong(call.atMillis); out.writeUTF(call.atISO); out.writeUTF(call.name);
    }

    private static IncomingCall readCall(DataInputStream in) throws Exception {
        String id = in.readUTF(), reason = in.readUTF(), message = in.readUTF(), taskId = in.readUTF();
        return new IncomingCall(id, reason, message, taskId.isEmpty() ? null : taskId, in.readLong(), in.readUTF(), in.readUTF());
    }

    private static String encode(State value) throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        DataOutputStream out = new DataOutputStream(bytes);
        out.writeInt(2); out.writeUTF(value.activeId); out.writeLong(value.voiceBusyUntil); out.writeUTF(value.voiceBusyOwner); out.writeInt(value.records.size());
        for (Entry entry : value.records.values()) { writeCall(out, entry.call); out.writeUTF(entry.status); out.writeUTF(entry.token); }
        out.writeInt(value.events.size());
        for (PendingEvent event : value.events.values()) {
            out.writeUTF(event.eventId); writeCall(out, event.call); out.writeUTF(event.action); out.writeUTF(event.cause); out.writeLong(event.createdAtMillis);
        }
        out.flush();
        if (bytes.size() > MAX_BYTES) throw new IllegalStateException("Call storage limit reached");
        char[] hex = "0123456789abcdef".toCharArray(), result = new char[bytes.size() * 2];
        byte[] raw = bytes.toByteArray();
        for (int i = 0; i < raw.length; i++) { result[i * 2] = hex[(raw[i] & 255) >>> 4]; result[i * 2 + 1] = hex[raw[i] & 15]; }
        return new String(result);
    }

    private static State decode(String value) throws Exception {
        if (value.length() > MAX_BYTES * 2 || value.length() % 2 != 0) throw new IllegalArgumentException();
        byte[] raw = new byte[value.length() / 2];
        for (int i = 0; i < raw.length; i++) {
            int high = Character.digit(value.charAt(i * 2), 16), low = Character.digit(value.charAt(i * 2 + 1), 16);
            if (high < 0 || low < 0) throw new IllegalArgumentException();
            raw[i] = (byte) ((high << 4) | low);
        }
        DataInputStream in = new DataInputStream(new ByteArrayInputStream(raw));
        int version = in.readInt();
        if (version != 1 && version != 2) throw new IllegalArgumentException();
        State state = new State(); state.activeId = in.readUTF(); state.voiceBusyUntil = in.readLong();
        state.voiceBusyOwner = version >= 2 ? in.readUTF() : "legacy";
        int count = in.readInt(); if (count < 0 || count > MAX_RECORDS) throw new IllegalArgumentException();
        for (int i = 0; i < count; i++) {
            IncomingCall call = readCall(in);
            String status = in.readUTF(), token = in.readUTF();
            if (!status.matches("ringing|answer|decline|missed|cancelled") || token.length() > 100 || state.records.containsKey(call.id)) throw new IllegalArgumentException();
            state.records.put(call.id, new Entry(call, status, token));
        }
        count = in.readInt(); if (count < 0 || count > MAX_EVENTS) throw new IllegalArgumentException();
        for (int i = 0; i < count; i++) {
            String id = in.readUTF(); IncomingCall call = readCall(in); String action = in.readUTF(), cause = in.readUTF(); long createdAt = in.readLong();
            if (!action.matches("answer|decline|missed") || state.events.containsKey(id)) throw new IllegalArgumentException();
            state.events.put(id, new PendingEvent(id, call, action, cause, createdAt));
        }
        if (in.available() != 0 || (!state.activeId.isEmpty() && !state.records.containsKey(state.activeId))) throw new IllegalArgumentException();
        return state;
    }
}
