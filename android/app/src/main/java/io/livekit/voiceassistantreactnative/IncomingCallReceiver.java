package io.livekit.voiceassistantreactnative;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import org.json.JSONObject;

/** Private explicit alarm/decline receiver. Answer always goes directly to MainActivity. */
public final class IncomingCallReceiver extends BroadcastReceiver {
    private static final String PREFIX = "io.livekit.voiceassistantreactnative.action.";
    public static final String ACTION_RING = PREFIX + "RING_INCOMING_CALL";
    public static final String ACTION_TIMEOUT = PREFIX + "TIMEOUT_INCOMING_CALL";
    public static final String ACTION_DECLINE = PREFIX + "DECLINE_INCOMING_CALL";
    public static final String ACTION_ANSWER = PREFIX + "ANSWER_INCOMING_CALL";
    public static final String ACTION_CALL_STATE_CHANGED = PREFIX + "INCOMING_CALL_STATE_CHANGED";
    public static final String EXTRA_CALL_ID = "nirvana_call_id";
    public static final String EXTRA_CALL_JSON = "nirvana_call_json";
    private static final String EXTRA_ACTION_TOKEN = "nirvana_call_action_token";

    @Override public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        try {
            String action = intent.getAction();
            String id = intent.getStringExtra(EXTRA_CALL_ID);
            if (ACTION_RING.equals(action)) {
                String encoded = intent.getStringExtra(EXTRA_CALL_JSON);
                if (encoded == null || encoded.length() > 8000) return;
                IncomingCall call = IncomingCall.fromJson(new JSONObject(encoded));
                if (!call.id.equals(id)) return;
                if (call.atMillis > System.currentTimeMillis() + 1000) return;
                Uri data = intent.getData();
                if (data == null || !"nirvana-incoming".equals(data.getScheme()) || !"alarm".equals(data.getHost())
                        || !data.getPath().equals("/ring/" + call.id)) return;
                if (IncomingCallScheduler.claimScheduled(context, call)) ring(context, call);
            } else if (ACTION_TIMEOUT.equals(action)) {
                timeout(context, id);
            } else if (ACTION_DECLINE.equals(action)) {
                synchronized (IncomingCallStore.LOCK) {
                    if (IncomingCallStore.get(context).matchesActionToken(id, intent.getStringExtra(EXTRA_ACTION_TOKEN))) decline(context, id);
                }
            }
        } catch (Exception ignored) { /* Malformed/stale external data must never create a call. */ }
    }

    public static boolean ring(Context context, IncomingCall call) { return IncomingCallNotifier.show(context, call); }
    public static boolean present(Context context, IncomingCall call) { return ring(context, call); }

    public static Intent answerIntent(Context context, String callId) {
        Intent intent = new Intent(context, MainActivity.class).setAction(ACTION_ANSWER)
            .setData(IncomingCallNotifier.callUri("answer", callId)).putExtra(EXTRA_CALL_ID, callId)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        String token = IncomingCallStore.get(context).actionToken(callId);
        if (token != null) intent.putExtra(EXTRA_ACTION_TOKEN, token);
        return intent;
    }

    static Intent actionIntent(Context context, String action, String callId) {
        Intent intent = new Intent(context, IncomingCallReceiver.class).setAction(action)
            .setData(IncomingCallNotifier.callUri(action, callId)).putExtra(EXTRA_CALL_ID, callId);
        String token = IncomingCallStore.get(context).actionToken(callId);
        if (token != null) intent.putExtra(EXTRA_ACTION_TOKEN, token);
        return intent;
    }

    public static boolean handleAnswer(Context context, Intent intent) {
        if (intent == null || !ACTION_ANSWER.equals(intent.getAction())) return false;
        synchronized (IncomingCallStore.LOCK) {
            IncomingCallStore store = IncomingCallStore.get(context);
            String id = intent.getStringExtra(EXTRA_CALL_ID);
            if (!store.matchesActionToken(id, intent.getStringExtra(EXTRA_ACTION_TOKEN))) return false;
            IncomingCall call = store.finish(id, "answer", System.currentTimeMillis());
            // Stop Android-owned sound before any unlock prompt, bridge load or microphone access.
            IncomingCallNotifier.dismiss(context, id);
            return call != null;
        }
    }

    public static boolean decline(Context context, String callId) {
        synchronized (IncomingCallStore.LOCK) {
            IncomingCall call = IncomingCallStore.get(context).finish(callId, "decline", System.currentTimeMillis());
            if (call == null) return false;
            IncomingCallNotifier.dismiss(context, callId);
            return true;
        }
    }

    public static boolean cancel(Context context, String callId) {
        synchronized (IncomingCallStore.LOCK) {
            boolean cancelled = IncomingCallStore.get(context).cancel(callId);
            if (cancelled) IncomingCallNotifier.dismiss(context, callId);
            return cancelled;
        }
    }

    public static void timeout(Context context, String callId) {
        synchronized (IncomingCallStore.LOCK) {
            IncomingCallStore store = IncomingCallStore.get(context);
            IncomingCall known = store.getCall(callId);
            if (known == null) return;
            // This private alarm uses elapsedRealtime; clock rollback must not extend its deadline.
            IncomingCall call = store.finish(callId, "missed", Math.max(System.currentTimeMillis(), known.expiresAtMillis()));
            if (call == null) return;
            IncomingCallNotifier.dismiss(context, callId);
            IncomingCallNotifier.showMissed(context, call);
        }
    }
}
