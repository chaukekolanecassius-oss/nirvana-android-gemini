package io.livekit.voiceassistantreactnative;

import android.Manifest;
import android.app.KeyguardManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

/** Device-local calls only. No microphone is started by this bridge or a receiver. */
@CapacitorPlugin(name = "NirvanaCalls", permissions = {
    @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
})
public class NirvanaCallsPlugin extends Plugin {
    private BroadcastReceiver changes;

    @Override
    public void load() {
        changes = new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) { signalPending(); }
        };
        ContextCompat.registerReceiver(getContext(), changes,
            new IntentFilter(IncomingCallReceiver.ACTION_CALL_STATE_CHANGED),
            ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    private void owned(PluginCall call, Runnable action) {
        if (getActivity() == null) { call.reject("Please reopen Nirvana."); return; }
        getActivity().runOnUiThread(() -> {
            if (getBridge() == null || !NativeOAuthUrls.isAppOrigin(
                    NativeOAuthUrls.parse(getBridge().getWebView().getUrl()))) {
                call.reject("Open Nirvana before changing call settings.");
                return;
            }
            try { action.run(); }
            catch (Exception ignored) {
                // Payloads can contain personal reminder text. Never log exception contents.
                call.reject("Could not update incoming calls. Check Android call permissions and try again.");
            }
        });
    }

    private JSObject status() {
        Context context = getContext();
        IncomingCallNotifier.ensureChannel(context);
        NotificationManager notifications = context.getSystemService(NotificationManager.class);
        boolean allowed = notifications != null && notifications.areNotificationsEnabled();
        if (Build.VERSION.SDK_INT >= 33)
            allowed &= getPermissionState("notifications") == PermissionState.GRANTED;
        boolean channelEnabled = true;
        boolean systemRingtone = true;
        if (Build.VERSION.SDK_INT >= 26 && notifications != null) {
            NotificationChannel channel = notifications.getNotificationChannel(IncomingCallNotifier.CHANNEL_ID);
            channelEnabled = channel != null && channel.getImportance() >= NotificationManager.IMPORTANCE_HIGH;
            systemRingtone = channel != null && Settings.System.DEFAULT_RINGTONE_URI.equals(channel.getSound());
        }
        JSObject result = new JSObject();
        result.put("notificationsGranted", allowed);
        result.put("fullScreenAllowed", Build.VERSION.SDK_INT < 34 ||
            (notifications != null && notifications.canUseFullScreenIntent()));
        result.put("exactAlarmsAllowed", IncomingCallScheduler.isExactAlarmAllowed(context));
        result.put("channelEnabled", channelEnabled);
        result.put("systemRingtone", systemRingtone);
        result.put("scheduledCount", IncomingCallScheduler.getScheduledCalls(context).size());
        result.put("schedulingEnabled", IncomingCallScheduler.isEnabled(context));
        result.put("native", true);
        return result;
    }

    @PluginMethod public void getStatus(PluginCall call) { owned(call, () -> call.resolve(status())); }

    @PluginMethod
    public void requestCallPermissions(PluginCall call) {
        owned(call, () -> {
            if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED)
                requestPermissionForAlias("notifications", call, "notificationPermissionResult");
            else call.resolve(status());
        });
    }

    @PermissionCallback
    private void notificationPermissionResult(PluginCall call) { owned(call, () -> call.resolve(status())); }

    @PluginMethod
    public void openSettings(PluginCall call) {
        owned(call, () -> {
            String section = call.getString("section", "");
            if (!(getActivity() instanceof MainActivity) || !((MainActivity) getActivity()).isIncomingUiReady()) {
                call.reject("Unlock your phone and return to Nirvana to open call settings."); return;
            }
            Intent intent;
            if ("exactAlarms".equals(section)) {
                if (!IncomingCallScheduler.isExactAlarmAllowed(getContext()) &&
                    !IncomingCallScheduler.requestExactAlarmAccess(getActivity())) {
                    call.reject("Open Android settings for Nirvana and allow alarms and reminders."); return;
                }
                call.resolve(status()); return;
            } else if ("fullScreen".equals(section)) {
                if (Build.VERSION.SDK_INT < 34) { call.resolve(status()); return; }
                intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
                    Uri.parse("package:" + getContext().getPackageName()));
            } else if ("notifications".equals(section)) {
                if (Build.VERSION.SDK_INT >= 26) {
                    intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName())
                        .putExtra(Settings.EXTRA_CHANNEL_ID, IncomingCallNotifier.CHANNEL_ID);
                } else intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getContext().getPackageName()));
            } else { call.reject("Choose a valid Android call setting."); return; }
            getActivity().startActivity(intent);
            call.resolve();
        });
    }

    @PluginMethod
    public void presentIncomingCall(PluginCall call) {
        owned(call, () -> {
            JSObject current = status();
            if (!current.optBoolean("notificationsGranted") || !current.optBoolean("channelEnabled")) {
                call.reject("Allow Nirvana call notifications and popups in Android settings first."); return;
            }
            JSObject input = call.getObject("call");
            if (input != null && !input.has("atMillis")) input.put("atMillis", System.currentTimeMillis());
            IncomingCall incoming = IncomingCall.fromJson(input);
            long now = System.currentTimeMillis();
            if (incoming.atMillis > now + 5_000 || incoming.expiresAtMillis() <= now) {
                call.reject("This incoming call has expired."); return;
            }
            JSObject result = new JSObject();
            result.put("presented", IncomingCallReceiver.present(getContext(), incoming));
            call.resolve(result);
        });
    }

    @PluginMethod
    public void replaceSchedule(PluginCall call) {
        owned(call, () -> {
            Object enabledValue = call.getData().opt("enabled");
            JSONArray inputs = call.getData().optJSONArray("calls");
            if (!(enabledValue instanceof Boolean) || inputs == null || inputs.length() > 256) {
                call.reject("Invalid reminder schedule."); return;
            }
            List<IncomingCall> calls = new ArrayList<>();
            Set<String> ids = new HashSet<>();
            long now = System.currentTimeMillis();
            for (int i = 0; i < inputs.length(); i++) {
                IncomingCall incoming = IncomingCall.fromJson(inputs.optJSONObject(i));
                if (!ids.add(incoming.id)) {
                    call.reject("Invalid reminder schedule."); return;
                }
                calls.add(incoming);
            }
            boolean enabled = (Boolean) enabledValue;
            int count = IncomingCallScheduler.replaceSchedule(getContext(), calls, enabled);
            IncomingCall active = IncomingCallStore.get(getContext()).getActiveCall(now);
            if (active != null && !"test".equals(active.reason) &&
                (!enabled || (("reminder".equals(active.reason) || "check-in".equals(active.reason)) && !ids.contains(active.id))))
                cancelCall(active.id);
            JSObject result = new JSObject(); result.put("scheduledCount", count);
            result.put("exactAlarmsAllowed", IncomingCallScheduler.isExactAlarmAllowed(getContext()));
            call.resolve(result);
        });
    }

    @PluginMethod
    public void scheduleTestCall(PluginCall call) {
        owned(call, () -> {
            JSObject current = status();
            if (!current.optBoolean("notificationsGranted") || !current.optBoolean("channelEnabled")) {
                call.reject("Allow Nirvana call notifications and popups first."); return;
            }
            if (!current.optBoolean("exactAlarmsAllowed")) {
                call.reject("Allow precise reminders before scheduling the 15-second test."); return;
            }
            Object delayValue = call.getData().opt("delaySeconds");
            if (delayValue != null && (!(delayValue instanceof Number) ||
                    ((Number) delayValue).doubleValue() != ((Number) delayValue).intValue())) {
                call.reject("Choose a test delay between 10 and 120 seconds."); return;
            }
            int delay = delayValue == null ? 15 : ((Number) delayValue).intValue();
            if (delay < 10 || delay > 120) { call.reject("Choose a test delay between 10 and 120 seconds."); return; }
            long at = System.currentTimeMillis() + delay * 1000L;
            IncomingCall incoming = new IncomingCall("test:" + UUID.randomUUID(), "test",
                "A quick hello from Nirvana. The user scheduled this incoming call test.", null,
                at, null, call.getString("name", "Nirvana"));
            if (!IncomingCallScheduler.scheduleTest(getContext(), incoming)) {
                call.reject("The incoming call test could not be scheduled."); return;
            }
            JSObject result = new JSObject(); result.put("scheduled", true);
            result.put("callId", incoming.id); result.put("atMillis", at); call.resolve(result);
        });
    }

    @PluginMethod
    public void getPendingActions(PluginCall call) {
        owned(call, () -> {
            IncomingCallStore store = IncomingCallStore.get(getContext());
            store.getActiveCall(System.currentTimeMillis()); // Durably record an expired missed call.
            JSObject result = new JSObject();
            boolean ready = getActivity() instanceof MainActivity && ((MainActivity) getActivity()).isIncomingUiReady();
            result.put("events", ready ? store.pendingEvents() : new JSONArray());
            call.resolve(result);
        });
    }

    @PluginMethod
    public void ackAction(PluginCall call) {
        owned(call, () -> {
            String id = call.getString("eventId");
            if (id == null || id.length() > 200) { call.reject("Invalid call action."); return; }
            JSObject result = new JSObject(); result.put("acknowledged", IncomingCallStore.get(getContext()).ack(id));
            call.resolve(result);
        });
    }

    @PluginMethod
    public void cancelIncomingCall(PluginCall call) {
        owned(call, () -> {
            String id = call.getString("callId");
            if (id == null || id.length() > 200) { call.reject("Invalid incoming call."); return; }
            cancelCall(id);
            IncomingCallScheduler.cancel(getContext(), id);
            call.resolve();
        });
    }

    private void cancelCall(String id) {
        IncomingCallReceiver.cancel(getContext(), id);
    }

    @PluginMethod
    public void setVoiceBusy(PluginCall call) {
        owned(call, () -> {
            Object value = call.getData().opt("busy");
            if (!(value instanceof Boolean)) { call.reject("Invalid call state."); return; }
            IncomingCallStore store = IncomingCallStore.get(getContext());
            boolean busy = (Boolean) value;
            store.setVoiceBusy(busy, System.currentTimeMillis());
            if (busy) {
                IncomingCall active = store.getActiveCall(System.currentTimeMillis());
                if (active != null && store.missBusy(active.id, System.currentTimeMillis()) != null)
                    IncomingCallNotifier.dismiss(getContext(), active.id);
            }
            call.resolve();
        });
    }

    public void signalPending() { notifyListeners("callAction", new JSObject(), false); }

    @Override protected void handleOnResume() { signalPending(); }
    @Override protected void handleOnDestroy() {
        if (changes != null) {
            try { getContext().unregisterReceiver(changes); } catch (IllegalArgumentException ignored) {}
            changes = null;
        }
    }
}
