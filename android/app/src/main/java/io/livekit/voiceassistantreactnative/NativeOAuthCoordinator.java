package io.livekit.voiceassistantreactnative;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.os.SystemClock;
import android.util.Base64;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.net.URI;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;

/** Browser-only authorization with memory-only, one-use callback bindings. */
final class NativeOAuthCoordinator {
    private static final long ATTEMPT_TIMEOUT_MS = 5 * 60 * 1000L;
    private static final long CALLBACK_TIMEOUT_MS = 10 * 1000L;
    private enum Attempt { NONE, AUTH, GMAIL, COMPLETING }

    private final MainActivity activity;
    private final Bridge bridge;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final SecureRandom random = new SecureRandom();
    private final List<WebView> closingPopups = new ArrayList<>();
    private Attempt attempt = Attempt.NONE;
    private String expectedBinding;
    private long expiresAt;
    private WebView popup;
    private boolean browserOpened;
    private volatile String acceptedChildCallback;
    private Runnable timeout;

    NativeOAuthCoordinator(MainActivity activity, Bridge bridge) {
        this.activity = activity;
        this.bridge = bridge;
    }

    void install() {
        WebView main = bridge.getWebView();
        main.getSettings().setSupportMultipleWindows(true);
        // Retain Capacitor's media permissions, JavaScript confirmations, and file chooser.
        main.setWebChromeClient(new BridgeWebChromeClient(bridge) {
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message result) {
                return createPopup(view, result);
            }
        });
        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (NativeOAuthUrls.isAppOrigin(NativeOAuthUrls.parse(url))) {
                    // Hosting editor controls are not part of the owner's Android app.
                    view.evaluateJavascript("(function(){if(document.getElementById('nirvana-native-hosting'))return;var s=document.createElement('style');s.id='nirvana-native-hosting';s.textContent='#lovable-badge{display:none!important}';document.head.appendChild(s)})()", null);
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (request.isForMainFrame() && NativeOAuthUrls.isAuthStart(NativeOAuthUrls.parse(request.getUrl().toString()))) {
                    if (!"GET".equals(request.getMethod())) {
                        notice("Sign-in could not start safely. Please try again.");
                        return true;
                    }
                    return interceptAuthStart(request.getUrl().toString());
                }
                return super.shouldOverrideUrlLoading(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (interceptAuthStart(url)) return true;
                return bridge.launchIntent(Uri.parse(url));
            }
        });
    }

    String prepareGmail() {
        if (!NativeOAuthUrls.isAppOrigin(NativeOAuthUrls.parse(bridge.getWebView().getUrl()))) return null;
        clearAttempt();
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        expectedBinding = Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
        attempt = Attempt.GMAIL;
        expiresAt = SystemClock.elapsedRealtime() + ATTEMPT_TIMEOUT_MS;
        scheduleTimeout(ATTEMPT_TIMEOUT_MS);
        return expectedBinding;
    }

    private boolean interceptAuthStart(String rawUrl) {
        URI uri = NativeOAuthUrls.parse(rawUrl);
        if (!NativeOAuthUrls.isAuthStart(uri)) return false;
        String state = NativeOAuthUrls.authStartState(uri);
        clearAttempt();
        if (state == null) {
            notice("Sign-in could not start safely. Please try again or sign in with email.");
            return true;
        }
        attempt = Attempt.AUTH;
        expectedBinding = state;
        expiresAt = SystemClock.elapsedRealtime() + ATTEMPT_TIMEOUT_MS;
        scheduleTimeout(ATTEMPT_TIMEOUT_MS);
        if (!openBrowser(rawUrl)) clearAttempt();
        return true;
    }

    /** Called only for ACTION_VIEW intents, never forwards a raw callback to plugin events. */
    void handleCallback(String rawUrl) {
        URI uri = NativeOAuthUrls.parse(rawUrl);
        if (NativeOAuthUrls.pathIs(uri, NativeOAuthUrls.AUTH_PATH)) {
            if (!isFresh(Attempt.AUTH) ||
                !NativeOAuthUrls.secretMatches(expectedBinding, NativeOAuthUrls.authReturnState(uri))) {
                notice("Sign-in return could not be verified. Please return to Sign in and try again.");
                return;
            }
            clearAttempt();
            bridge.getWebView().loadUrl(rawUrl);
        } else if (NativeOAuthUrls.pathIs(uri, NativeOAuthUrls.GMAIL_PATH)) {
            if (!isFresh(Attempt.GMAIL) || popup == null ||
                !NativeOAuthUrls.secretMatches(expectedBinding, NativeOAuthUrls.gmailReturnNonce(uri))) {
                notice("Gmail return could not be verified. Please connect Gmail again in Nirvana.");
                return;
            }
            // Consume BEFORE loading the HTML; its real opener and WindowProxy remain intact.
            expectedBinding = null;
            attempt = Attempt.COMPLETING;
            expiresAt = 0;
            acceptedChildCallback = rawUrl;
            scheduleTimeout(CALLBACK_TIMEOUT_MS);
            popup.loadUrl(rawUrl);
        }
    }

    private boolean createPopup(WebView source, Message result) {
        if (source != bridge.getWebView() || !isFresh(Attempt.GMAIL) || popup != null ||
            !NativeOAuthUrls.isAppOrigin(NativeOAuthUrls.parse(source.getUrl())) ||
            result == null || !(result.obj instanceof WebView.WebViewTransport)) {
            notice("Please start Gmail connection from Connections in Nirvana.");
            return false;
        }
        WebView child = new WebView(activity);
        WebSettings settings = child.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // No Capacitor bridge or JavaScript interface is installed in the child.
        child.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onCloseWindow(WebView window) {
                if (window == popup) clearAttempt();
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                request.deny();
            }
        });
        child.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return true;
                if (!"GET".equals(request.getMethod())) {
                    notice("Gmail authorization could not start safely. Please try again.");
                    clearAttempt();
                    return true;
                }
                return childNavigation(request.getUrl().toString());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return childNavigation(url);
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (request.isForMainFrame() && "GET".equals(request.getMethod()) && url.equals(acceptedChildCallback)) return null;
                if (request.isForMainFrame() && "GET".equals(request.getMethod()) && !"about:blank".equals(url)) {
                    handler.post(() -> childNavigation(url));
                }
                // Authorization pages are never rendered inside a WebView, even on fallback paths.
                return new WebResourceResponse("text/plain", "UTF-8", new ByteArrayInputStream(new byte[0]));
            }
        });
        popup = child;
        ((WebView.WebViewTransport) result.obj).setWebView(child);
        result.sendToTarget();
        return true;
    }

    private boolean childNavigation(String url) {
        if ("about:blank".equals(url)) return false;
        if (url.equals(acceptedChildCallback) && attempt == Attempt.COMPLETING) return false;
        URI uri = NativeOAuthUrls.parse(url);
        if (!isFresh(Attempt.GMAIL) || !NativeOAuthUrls.isHttps(uri) ||
            NativeOAuthUrls.pathIs(uri, NativeOAuthUrls.GMAIL_PATH)) {
            if (!browserOpened) {
                notice("Gmail authorization could not start safely. Please try again.");
                clearAttempt();
            }
            return true;
        }
        if (!browserOpened) {
            browserOpened = true;
            if (!openBrowser(url)) clearAttempt();
        }
        return true;
    }

    private boolean openBrowser(String url) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            activity.startActivity(intent);
            return true;
        } catch (ActivityNotFoundException | SecurityException ignored) {
            notice("A browser is needed to connect your account. Please enable Chrome and try again.");
            return false;
        }
    }

    private boolean isFresh(Attempt expected) {
        return attempt == expected && expectedBinding != null && SystemClock.elapsedRealtime() < expiresAt;
    }

    boolean cancelPending() {
        if (attempt == Attempt.NONE && popup == null) return false;
        clearAttempt();
        return true;
    }

    private void scheduleTimeout(long duration) {
        if (timeout != null) handler.removeCallbacks(timeout);
        timeout = () -> {
            boolean showNotice = attempt == Attempt.AUTH || attempt == Attempt.GMAIL;
            clearAttempt();
            if (showNotice) notice("Account connection timed out. Please try again.");
        };
        handler.postDelayed(timeout, duration);
    }

    private void clearAttempt() {
        if (timeout != null) handler.removeCallbacks(timeout);
        timeout = null;
        expectedBinding = null;
        expiresAt = 0;
        attempt = Attempt.NONE;
        browserOpened = false;
        acceptedChildCallback = null;
        WebView old = popup;
        popup = null;
        if (old != null) {
            old.stopLoading();
            closingPopups.add(old);
            // Give the opener its normal closed-window signal, but bound renderer cleanup.
            old.evaluateJavascript("window.close()", ignored -> destroyClosingPopup(old));
            handler.postDelayed(() -> destroyClosingPopup(old), 500);
        }
    }

    private void destroyClosingPopup(WebView view) {
        if (closingPopups.remove(view)) view.destroy();
    }

    void destroy() {
        clearAttempt();
        handler.removeCallbacksAndMessages(null);
        for (WebView view : new ArrayList<>(closingPopups)) destroyClosingPopup(view);
    }

    private void notice(String message) {
        Toast.makeText(activity, message, Toast.LENGTH_LONG).show();
    }
}
