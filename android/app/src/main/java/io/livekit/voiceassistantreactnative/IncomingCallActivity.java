package io.livekit.voiceassistantreactnative;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.view.WindowManager;
import android.widget.TextView;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

/** Private display activity. Only an explicit Answer action may open the voice app. */
public final class IncomingCallActivity extends Activity {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private String callId;
    private boolean leaving;
    private long deadlineElapsed;
    private final Runnable deadline = this::expire;
    private final Runnable checkCall = new Runnable() {
        @Override public void run() {
            if (leaving || isFinishing()) return;
            long now = System.currentTimeMillis();
            if (deadlineElapsed > 0 && SystemClock.elapsedRealtime() >= deadlineElapsed) {
                expire();
                return;
            }
            IncomingCall call = IncomingCallStore.get(IncomingCallActivity.this).getActiveCall(now);
            if (call == null || !call.id.equals(callId)) {
                if (callId != null) IncomingCallNotifier.dismiss(IncomingCallActivity.this, callId);
                finish();
                return;
            }
            if (now >= call.expiresAtMillis()) {
                expire();
                return;
            }
            // Do not show reminder subjects or email content over the lock screen.
            ((TextView) findViewById(R.id.incoming_call_name)).setText(call.name);
            KeyguardManager keyguard = getSystemService(KeyguardManager.class);
            ((TextView) findViewById(R.id.incoming_call_hint)).setText(
                keyguard != null && keyguard.isKeyguardLocked()
                    ? "Answer, then unlock your phone to talk"
                    : "Answer to talk with " + call.name
            );
            handler.postDelayed(this, 500);
        }
    };

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null) deadlineElapsed = state.getLong("deadlineElapsed", 0);
        setContentView(R.layout.activity_incoming_call);
        View root = findViewById(R.id.incoming_call_root);
        int padding = Math.round(24 * getResources().getDisplayMetrics().density);
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            androidx.core.graphics.Insets bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(padding + bars.left, padding + bars.top,
                padding + bars.right, padding + bars.bottom);
            return insets;
        });
        ViewCompat.requestApplyInsets(root);
        View answer = findViewById(R.id.incoming_call_answer);
        View decline = findViewById(R.id.incoming_call_decline);
        answer.setFilterTouchesWhenObscured(true);
        decline.setFilterTouchesWhenObscured(true);
        answer.setOnClickListener(view -> answer());
        decline.setOnClickListener(view -> decline());
        loadIntent(getIntent());
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handler.removeCallbacks(checkCall);
        handler.removeCallbacks(deadline);
        deadlineElapsed = 0;
        leaving = false;
        loadIntent(intent);
    }

    private void loadIntent(Intent intent) {
        callId = intent == null ? null : intent.getStringExtra(IncomingCallReceiver.EXTRA_CALL_ID);
        IncomingCall call = callId == null ? null : IncomingCallStore.get(this).getCall(callId);
        if (call == null || call.expiresAtMillis() <= System.currentTimeMillis()) {
            if (call != null) expire(); else finish();
            return;
        }
        IncomingCall active = IncomingCallStore.get(this).getActiveCall(System.currentTimeMillis());
        if (active == null || !active.id.equals(callId)) { finish(); return; }
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (deadlineElapsed == 0) {
            deadlineElapsed = SystemClock.elapsedRealtime()
                + Math.min(IncomingCall.RING_MILLIS, call.expiresAtMillis() - System.currentTimeMillis());
        }
        handler.postDelayed(deadline, Math.max(0, deadlineElapsed - SystemClock.elapsedRealtime()));
    }

    @Override protected void onResume() {
        super.onResume();
        handler.removeCallbacks(checkCall);
        checkCall.run();
    }

    @Override protected void onPause() {
        handler.removeCallbacks(checkCall);
        super.onPause();
    }

    private boolean isRinging() {
        IncomingCall active = IncomingCallStore.get(this).getActiveCall(System.currentTimeMillis());
        return active != null && active.id.equals(callId)
            && active.expiresAtMillis() > System.currentTimeMillis();
    }

    private void answer() {
        if (leaving) return;
        if (!isRinging()) { finish(); return; }
        leaving = true;
        findViewById(R.id.incoming_call_answer).setEnabled(false);
        findViewById(R.id.incoming_call_decline).setEnabled(false);
        // The receiver creates a private, one-use capability. MainActivity consumes
        // it, stops ringing, and waits for unlock/microphone permission before voice.
        Intent intent = IncomingCallReceiver.answerIntent(this, callId);
        if (intent != null) startActivity(intent);
        finish();
    }

    private void decline() {
        if (leaving) return;
        leaving = true;
        IncomingCallReceiver.decline(this, callId);
        finish();
    }

    private void expire() {
        if (callId != null) {
            IncomingCallNotifier.dismiss(this, callId);
            sendBroadcast(new Intent(this, IncomingCallReceiver.class)
                .setAction(IncomingCallReceiver.ACTION_TIMEOUT)
                .putExtra(IncomingCallReceiver.EXTRA_CALL_ID, callId));
        }
        finish();
    }

    @Override public void finish() {
        leaving = true;
        handler.removeCallbacks(checkCall);
        handler.removeCallbacks(deadline);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(false);
            setTurnScreenOn(false);
        }
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
            | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        super.finish();
    }

    @Override protected void onDestroy() {
        handler.removeCallbacks(checkCall);
        handler.removeCallbacks(deadline);
        super.onDestroy();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        state.putLong("deadlineElapsed", deadlineElapsed);
        super.onSaveInstanceState(state);
    }
}
