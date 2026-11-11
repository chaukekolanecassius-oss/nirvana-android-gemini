package io.livekit.voiceassistantreactnative;

import android.app.Activity;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Predicate;
import org.json.JSONArray;
import org.json.JSONException;

/** Durable one-shot alarms only. Dates and opt-in are supplied by the ZIP app. */
public final class IncomingCallScheduler {
    private static final String PREFS = "nirvana_native_call_schedule_v1";
    private static final int MAX_CALLS = 256;
    private static final long RING_TTL_MS = 45_000;

    private IncomingCallScheduler() {}

    static boolean eligible(long atMillis, long nowMillis) {
        return atMillis > 0 && nowMillis >= 0
            && atMillis <= Long.MAX_VALUE - RING_TTL_MS
            && atMillis + RING_TTL_MS > nowMillis;
    }

    private static boolean sameCall(IncomingCall a, IncomingCall b) {
        return a.atMillis == b.atMillis && Objects.equals(a.id, b.id)
            && Objects.equals(a.reason, b.reason) && Objects.equals(a.message, b.message)
            && Objects.equals(a.taskId, b.taskId) && Objects.equals(a.atISO, b.atISO)
            && Objects.equals(a.name, b.name);
    }

    /** The recurring snapshot cannot opt a device in or erase a separately requested test. */
    static Map<String, IncomingCall> selectSnapshot(List<IncomingCall> previous,
                                                    List<IncomingCall> proposed,
                                                    boolean enabled, long now,
                                                    Predicate<String> completed) {
        Map<String, IncomingCall> next = new LinkedHashMap<>();
        if (previous != null) {
            for (IncomingCall call : previous) {
                if (next.size() >= MAX_CALLS) break;
                if (call != null && "test".equals(call.reason) && eligible(call.atMillis, now)
                    && !completed.test(call.id)) next.putIfAbsent(call.id, call);
            }
        }
        if (enabled && proposed != null) {
            for (IncomingCall call : proposed) {
                if (next.size() >= MAX_CALLS) break;
                if (call != null && !"test".equals(call.reason) && eligible(call.atMillis, now)
                    && !completed.test(call.id)) next.putIfAbsent(call.id, call);
            }
        }
        return next;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static Map<String, IncomingCall> read(Context context) {
        Map<String, IncomingCall> result = new LinkedHashMap<>();
        String raw = prefs(context).getString("calls", "[]");
        if (raw == null || raw.length() > 1_048_576) return result;
        try {
            JSONArray array = new JSONArray(raw);
            for (int i = 0; i < Math.min(array.length(), MAX_CALLS); i++) {
                try {
                    IncomingCall call = IncomingCall.fromJson(array.getJSONObject(i));
                    if (call != null) result.put(call.id, call);
                } catch (IllegalArgumentException | JSONException ignored) {
                    // A corrupt record cannot launch a call or erase other valid records.
                }
            }
        } catch (JSONException ignored) { /* Fail closed if private state is corrupt. */ }
        return result;
    }

    private static void write(Context context, Map<String, IncomingCall> calls, boolean enabled) {
        JSONArray array = new JSONArray();
        for (IncomingCall call : calls.values()) array.put(call.toJson());
        if (!prefs(context).edit().putString("calls", array.toString())
            .putBoolean("enabled", enabled).commit()) {
            throw new IllegalStateException("Could not save scheduled Nirvana calls");
        }
    }

    public static boolean isEnabled(Context context) {
        return prefs(context).getBoolean("enabled", false);
    }

    public static synchronized List<IncomingCall> getScheduledCalls(Context context) {
        return new ArrayList<>(read(context).values());
    }

    /** Replace the known snapshot; removed tasks are canceled rather than left behind. */
    public static synchronized int replaceSchedule(Context context, List<IncomingCall> proposed,
                                                   boolean enabled) {
        long now = System.currentTimeMillis();
        Map<String, IncomingCall> previous = read(context);
        IncomingCallStore store = IncomingCallStore.get(context);
        Map<String, IncomingCall> next = selectSnapshot(new ArrayList<>(previous.values()),
            proposed, enabled, now, id -> store.getCall(id) != null);
        for (IncomingCall old : previous.values()) {
            if ((enabled || "test".equals(old.reason)) && !eligible(old.atMillis, now)) {
                store.beginRinging(old, now); // Expired known calls become a single missed outcome.
            }
        }
        // Persist first, so a stale pending broadcast can validate its current record.
        write(context, next, enabled);
        for (IncomingCall old : previous.values()) {
            IncomingCall current = next.get(old.id);
            if (current == null || !sameCall(old, current)) {
                cancelRingAlarm(context, old.id);
            }
        }
        for (IncomingCall call : next.values()) {
            IncomingCall old = previous.get(call.id);
            if (old == null || !sameCall(old, call)) arm(context, call);
        }
        return next.size();
    }

    public static synchronized boolean schedule(Context context, IncomingCall call) {
        if (call != null && "test".equals(call.reason)) return scheduleTest(context, call);
        if (!isEnabled(context)) return false;
        return persistAndSchedule(context, call);
    }

    /** An explicit one-shot test never switches recurring reminder preferences on. */
    public static synchronized boolean scheduleTest(Context context, IncomingCall call) {
        if (call == null || !"test".equals(call.reason)) return false;
        return persistAndSchedule(context, call);
    }

    private static boolean persistAndSchedule(Context context, IncomingCall call) {
        if (call == null || !eligible(call.atMillis, System.currentTimeMillis())
            || IncomingCallStore.get(context).getCall(call.id) != null) return false;
        Map<String, IncomingCall> calls = read(context);
        IncomingCall old = calls.get(call.id);
        if (old != null && sameCall(old, call)) return true;
        if (old == null && calls.size() >= MAX_CALLS) return false;
        calls.put(call.id, call);
        write(context, calls, isEnabled(context));
        if (old != null) cancelRingAlarm(context, call.id);
        arm(context, call);
        return true;
    }

    public static synchronized void cancel(Context context, String callId) {
        Map<String, IncomingCall> calls = read(context);
        calls.remove(callId);
        write(context, calls, isEnabled(context));
        cancelRingAlarm(context, callId);
    }

    /** Receiver claims the persisted record before ringing; canceled/replaced intents fail closed. */
    public static synchronized boolean markDelivered(Context context, String callId) {
        Map<String, IncomingCall> calls = read(context);
        IncomingCall call = calls.remove(callId);
        if (call == null || (!isEnabled(context) && !"test".equals(call.reason))) return false;
        write(context, calls, isEnabled(context));
        cancelRingAlarm(context, callId);
        return eligible(call.atMillis, System.currentTimeMillis());
    }

    /** An already queued old Intent cannot consume a newer call with the same ID. */
    public static synchronized boolean claimScheduled(Context context, IncomingCall proposed) {
        if (proposed == null) return false;
        Map<String, IncomingCall> calls = read(context);
        IncomingCall current = calls.get(proposed.id);
        if (current == null || !sameCall(current, proposed)
            || (!isEnabled(context) && !"test".equals(current.reason))) return false;
        calls.remove(proposed.id);
        write(context, calls, isEnabled(context));
        cancelRingAlarm(context, proposed.id);
        // Receiver/store validates time and records a late canonical delivery as missed.
        return true;
    }

    public static synchronized void reschedule(Context context) {
        Map<String, IncomingCall> previous = read(context);
        Map<String, IncomingCall> valid = new LinkedHashMap<>();
        long now = System.currentTimeMillis();
        boolean enabled = isEnabled(context);
        for (IncomingCall call : previous.values()) {
            boolean allowed = enabled || "test".equals(call.reason);
            if (allowed && eligible(call.atMillis, now)
                && IncomingCallStore.get(context).getCall(call.id) == null) valid.put(call.id, call);
            else {
                cancelRingAlarm(context, call.id);
                if (allowed && !eligible(call.atMillis, now)) IncomingCallStore.get(context).beginRinging(call, now);
            }
        }
        write(context, valid, enabled);
        for (IncomingCall call : valid.values()) arm(context, call);
        IncomingCall active = IncomingCallStore.get(context).getActiveCall(now);
        if (active != null) scheduleTimeout(context, active.id, active.expiresAtMillis());
    }

    public static boolean isExactAlarmAllowed(Context context) {
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        return manager != null && (Build.VERSION.SDK_INT < 31 || manager.canScheduleExactAlarms());
    }

    /** Only called from a visible, explicit settings action, never automatically at launch. */
    public static boolean requestExactAlarmAccess(Activity activity) {
        if (Build.VERSION.SDK_INT < 31 || isExactAlarmAllowed(activity)) return false;
        Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
            Uri.parse("package:" + activity.getPackageName()));
        try { activity.startActivity(intent); return true; }
        catch (android.content.ActivityNotFoundException | SecurityException unavailable) { return false; }
    }

    private static void arm(Context context, IncomingCall call) {
        Intent intent = new Intent(context, IncomingCallReceiver.class)
            .setAction(IncomingCallReceiver.ACTION_RING)
            .setData(alarmUri("ring", call.id))
            .putExtra(IncomingCallReceiver.EXTRA_CALL_ID, call.id)
            .putExtra(IncomingCallReceiver.EXTRA_CALL_JSON, call.toJson().toString());
        PendingIntent pending = PendingIntent.getBroadcast(context, 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        setAlarm(context, AlarmManager.RTC_WAKEUP, Math.max(System.currentTimeMillis(), call.atMillis), pending);
    }

    public static void scheduleTimeout(Context context, String callId, long expiresAtMillis) {
        Intent intent = new Intent(context, IncomingCallReceiver.class)
            .setAction(IncomingCallReceiver.ACTION_TIMEOUT)
            .setData(alarmUri("timeout", callId))
            .putExtra(IncomingCallReceiver.EXTRA_CALL_ID, callId);
        PendingIntent pending = PendingIntent.getBroadcast(context, 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        // The notification's own setTimeoutAfter is the independent hard ring deadline.
        long remaining = Math.max(0, Math.min(RING_TTL_MS, expiresAtMillis - System.currentTimeMillis()));
        setAlarm(context, AlarmManager.ELAPSED_REALTIME_WAKEUP,
            SystemClock.elapsedRealtime() + remaining, pending);
    }

    public static void cancelTimeout(Context context, String callId) {
        cancelAlarm(context, "timeout", callId, IncomingCallReceiver.ACTION_TIMEOUT);
    }

    private static Uri alarmUri(String kind, String id) {
        return new Uri.Builder().scheme("nirvana-incoming").authority("alarm")
            .appendPath(kind).appendPath(id).build();
    }

    private static void setAlarm(Context context, int clockType, long time, PendingIntent pending) {
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        if (manager == null) throw new IllegalStateException("Android alarm service is unavailable");
        if (isExactAlarmAllowed(context)) {
            try { manager.setExactAndAllowWhileIdle(clockType, time, pending); return; }
            catch (SecurityException revoked) { /* Access may change between check and call. */ }
        }
        // The UI reports this as inexact. A late broadcast is dropped after its TTL.
        manager.setAndAllowWhileIdle(clockType, time, pending);
    }

    private static void cancelRingAlarm(Context context, String callId) {
        cancelAlarm(context, "ring", callId, IncomingCallReceiver.ACTION_RING);
    }

    private static void cancelAlarm(Context context, String kind, String callId, String action) {
        Intent intent = new Intent(context, IncomingCallReceiver.class).setAction(action)
            .setData(alarmUri(kind, callId));
        PendingIntent pending = PendingIntent.getBroadcast(context, 0, intent,
            PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
        if (pending != null) {
            AlarmManager manager = context.getSystemService(AlarmManager.class);
            if (manager != null) manager.cancel(pending);
            pending.cancel();
        }
    }
}
