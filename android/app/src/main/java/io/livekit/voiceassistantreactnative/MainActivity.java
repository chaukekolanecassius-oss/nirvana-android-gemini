package io.livekit.voiceassistantreactnative;

import android.content.Intent;
import android.app.KeyguardManager;
import android.os.Bundle;
import android.os.Build;
import android.os.PowerManager;
import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private NativeOAuthCoordinator oauth;
    private boolean incomingResumed;
    private boolean dismissingKeyguard;
    private String pendingIncomingAnswerId;
    private FrameLayout incomingPrivacyCurtain;
    private int incomingWebVisibility;
    private int incomingWebAccessibility;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        Intent launchIntent = getIntent();
        // Bridge construction must never see an unverified cold-start callback.
        if (isBrowserReturn(launchIntent) || isIncomingAnswer(launchIntent)) setIntent(neutralIntent());
        registerPlugin(NirvanaOAuthPlugin.class);
        registerPlugin(NirvanaCallsPlugin.class);
        super.onCreate(savedInstanceState);
        if (getBridge() == null) return;
        oauth = new NativeOAuthCoordinator(this, getBridge());
        oauth.install();
        handleBrowserReturn(launchIntent);
        handleIncomingAnswer(launchIntent);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (pendingIncomingAnswerId != null) {
                    abandonIncomingAnswer();
                    moveTaskToBack(true);
                    return;
                }
                if (oauth != null && oauth.cancelPending()) return;
                if (getBridge().getWebView().canGoBack()) {
                    getBridge().getWebView().goBack();
                    return;
                }
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
    }

    String prepareGmail() {
        return oauth == null ? null : oauth.prepareGmail();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        // Callback URLs can contain credentials. Do not forward them to plugin events.
        super.onNewIntent(isBrowserReturn(intent) || isIncomingAnswer(intent) ? neutralIntent() : intent);
        if (oauth != null) handleBrowserReturn(intent);
        handleIncomingAnswer(intent);
    }

    private boolean isBrowserReturn(Intent intent) {
        return intent != null && Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null;
    }

    private void handleBrowserReturn(Intent intent) {
        if (isBrowserReturn(intent)) {
            oauth.handleCallback(intent.getData().toString());
            setIntent(neutralIntent());
        }
    }

    private Intent neutralIntent() {
        return new Intent(Intent.ACTION_MAIN).setClass(this, MainActivity.class);
    }

    private boolean isIncomingAnswer(Intent intent) {
        return intent != null && IncomingCallReceiver.ACTION_ANSWER.equals(intent.getAction());
    }

    private void handleIncomingAnswer(Intent intent) {
        if (!isIncomingAnswer(intent)) return;
        if (!IncomingCallReceiver.handleAnswer(this, intent)) return;
        pendingIncomingAnswerId = intent.getStringExtra(IncomingCallReceiver.EXTRA_CALL_ID);
        dismissingKeyguard = false;
        setIntent(neutralIntent());
        // Mask private chat/Gmail content before making the app visible over keyguard.
        showIncomingPrivacyCurtainIfLocked();
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
            WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        completeIncomingUnlock();
    }

    private void completeIncomingUnlock() {
        if (pendingIncomingAnswerId == null || !incomingResumed || dismissingKeyguard) return;
        KeyguardManager keyguard = getSystemService(KeyguardManager.class);
        if (keyguard == null || !keyguard.isKeyguardLocked()) {
            pendingIncomingAnswerId = null;
            clearIncomingWindowFlags();
            restoreIncomingContentIfUnlocked();
            signalIncomingActions();
            return;
        }
        if (Build.VERSION.SDK_INT >= 26) {
            dismissingKeyguard = true;
            final String requestedCallId = pendingIncomingAnswerId;
            keyguard.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
                @Override public void onDismissSucceeded() {
                    if (!requestedCallId.equals(pendingIncomingAnswerId)) return;
                    dismissingKeyguard = false;
                    pendingIncomingAnswerId = null;
                    clearIncomingWindowFlags();
                    restoreIncomingContentIfUnlocked();
                    signalIncomingActions();
                }
                @Override public void onDismissCancelled() {
                    if (requestedCallId.equals(pendingIncomingAnswerId)) abandonIncomingAnswer();
                }
                @Override public void onDismissError() {
                    if (requestedCallId.equals(pendingIncomingAnswerId)) abandonIncomingAnswer();
                }
            });
        } else Toast.makeText(this, "Unlock your phone to answer Nirvana.", Toast.LENGTH_LONG).show();
    }

    private void abandonIncomingAnswer() {
        if (pendingIncomingAnswerId != null)
            IncomingCallStore.get(this).cancelPendingAnswer(pendingIncomingAnswerId, System.currentTimeMillis());
        pendingIncomingAnswerId = null;
        dismissingKeyguard = false;
        clearIncomingWindowFlags();
        // Clearing show-when-locked is asynchronous. Keep private content hidden
        // until keyguard actually reports unlocked, including after cancellation.
        restoreIncomingContentIfUnlocked();
        signalIncomingActions();
    }

    private void showIncomingPrivacyCurtainIfLocked() {
        KeyguardManager keyguard = getSystemService(KeyguardManager.class);
        if (keyguard == null || !keyguard.isKeyguardLocked() || incomingPrivacyCurtain != null) return;
        ViewGroup content = findViewById(android.R.id.content);
        if (content == null || getBridge() == null) return;
        View web = getBridge().getWebView();
        incomingWebVisibility = web.getVisibility();
        incomingWebAccessibility = web.getImportantForAccessibility();
        web.setVisibility(View.INVISIBLE);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        incomingPrivacyCurtain = new FrameLayout(this);
        incomingPrivacyCurtain.setTag("nirvana-incoming-privacy-curtain");
        incomingPrivacyCurtain.setBackgroundColor(Color.rgb(244, 242, 238));
        incomingPrivacyCurtain.setClickable(true);
        incomingPrivacyCurtain.setFocusableInTouchMode(true);
        TextView label = new TextView(this);
        label.setText("Nirvana\nUnlock your phone to answer");
        label.setTextColor(Color.rgb(31, 35, 40));
        label.setTextSize(22);
        label.setGravity(Gravity.CENTER);
        int padding = Math.round(32 * getResources().getDisplayMetrics().density);
        label.setPadding(padding, padding, padding, padding);
        incomingPrivacyCurtain.addView(label, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        content.addView(incomingPrivacyCurtain, new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        incomingPrivacyCurtain.bringToFront();
        incomingPrivacyCurtain.requestFocus();
    }

    private void restoreIncomingContentIfUnlocked() {
        if (incomingPrivacyCurtain == null || getBridge() == null) return;
        KeyguardManager keyguard = getSystemService(KeyguardManager.class);
        if (keyguard != null && keyguard.isKeyguardLocked()) return;
        View web = getBridge().getWebView();
        web.setVisibility(incomingWebVisibility);
        web.setImportantForAccessibility(incomingWebAccessibility);
        ViewGroup parent = (ViewGroup) incomingPrivacyCurtain.getParent();
        if (parent != null) parent.removeView(incomingPrivacyCurtain);
        incomingPrivacyCurtain = null;
        // Native Answer has no DOM click: return focus so the web readiness check
        // can connect automatically after unlock, without an extra tap on the page.
        if (incomingWebVisibility == View.VISIBLE) web.requestFocus();
    }

    private void clearIncomingWindowFlags() {
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(false);
            setTurnScreenOn(false);
        }
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
            WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
    }

    boolean isIncomingUiReady() {
        KeyguardManager keyguard = getSystemService(KeyguardManager.class);
        PowerManager power = getSystemService(PowerManager.class);
        return incomingResumed && pendingIncomingAnswerId == null && incomingPrivacyCurtain == null && hasWindowFocus() &&
            (keyguard == null || !keyguard.isKeyguardLocked()) &&
            (power == null || power.isInteractive());
    }

    private void signalIncomingActions() {
        if (getBridge() == null) return;
        com.getcapacitor.PluginHandle handle = getBridge().getPlugin("NirvanaCalls");
        if (handle != null && handle.getInstance() instanceof NirvanaCallsPlugin)
            ((NirvanaCallsPlugin) handle.getInstance()).signalPending();
    }

    @Override public void onResume() {
        super.onResume();
        incomingResumed = true;
        completeIncomingUnlock();
        restoreIncomingContentIfUnlocked();
        signalIncomingActions();
    }

    @Override public void onPause() {
        incomingResumed = false;
        super.onPause();
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            completeIncomingUnlock();
            restoreIncomingContentIfUnlocked();
            signalIncomingActions();
        }
    }

    @Override
    public void onDestroy() {
        if (oauth != null) oauth.destroy();
        super.onDestroy();
    }
}
