package io.livekit.voiceassistantreactnative;

import static org.junit.Assert.*;
import static org.junit.Assume.*;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Real OS notification tests. Intentionally skipped on every physical phone. */
@RunWith(AndroidJUnit4.class)
public class IncomingCallNotificationTest {
    private Context context;
    private NotificationManager notifications;
    private IncomingCallStore store;
    private final List<String> ownedIds = new ArrayList<>();

    @Before public void emulatorOnlySetup() throws Exception {
        String hardware = Build.HARDWARE.toLowerCase(Locale.ROOT);
        assumeTrue("These ringing tests run only on an Android emulator",
            hardware.equals("ranchu") || hardware.equals("goldfish"));
        assumeTrue("Native CallStyle assertions require Android 12 or newer", Build.VERSION.SDK_INT >= 31);
        context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        notifications = context.getSystemService(NotificationManager.class);
        store = IncomingCallStore.get(context);
        assertNotNull(notifications);
        // Permission changes happen only after the emulator guard, never on Samsung.
        if (Build.VERSION.SDK_INT >= 33) {
            String packageName = context.getPackageName();
            assertTrue(packageName.matches("[A-Za-z0-9_.]+"));
            shell("pm grant " + packageName + " android.permission.POST_NOTIFICATIONS");
        }
        await("Notification permission was not granted", () -> notifications.areNotificationsEnabled(), 3000);
        assumeTrue("Another test is currently ringing", store.getActiveCall(System.currentTimeMillis()) == null);
        assumeFalse("An existing voice lease must not be interrupted", store.hasVoiceBusy(System.currentTimeMillis()));
        JSONArray existing = store.pendingEvents();
        for (int i = 0; i < existing.length(); i++) {
            JSONObject event = existing.getJSONObject(i);
            assumeFalse("An unrelated Answer is waiting for foreground delivery",
                "answer".equals(event.optString("action")) && event.optBoolean("canStartVoice"));
        }
    }

    @After public void cleanupOnlyOwnedCallsAndEvents() throws Exception {
        if (context == null || store == null || notifications == null) return;
        for (String id : ownedIds) {
            // If a test accepted Answer, release only that call's native unlock reservation.
            store.cancelPendingAnswer(id, System.currentTimeMillis());
            IncomingCallReceiver.cancel(context, id);
            IncomingCallNotifier.dismiss(context, id);
        }
        JSONArray pending = store.pendingEvents();
        for (int i = 0; i < pending.length(); i++) {
            JSONObject event = pending.getJSONObject(i);
            if (ownedIds.contains(event.optString("callId"))) store.ack(event.getString("eventId"));
        }
        for (StatusBarNotification posted : notifications.getActiveNotifications()) {
            for (String id : ownedIds) {
                if (("nirvana-incoming:" + id).equals(posted.getTag())
                        || ("nirvana-missed:" + id).equals(posted.getTag())) {
                    notifications.cancel(posted.getTag(), posted.getId());
                }
            }
        }
    }

    @Test public void callStyleUsesSystemRingtoneAndBoundedPrivateNotification() throws Exception {
        IncomingCall call = call("private-fixture-never-visible", System.currentTimeMillis());
        assertTrue(IncomingCallReceiver.present(context, call));
        StatusBarNotification posted = awaitNotification(call.id);
        Notification notification = posted.getNotification();
        NotificationChannel channel = notifications.getNotificationChannel(IncomingCallNotifier.CHANNEL_ID);
        assertNotNull(channel);
        assertEquals(NotificationManager.IMPORTANCE_HIGH, channel.getImportance());
        assertEquals(Settings.System.DEFAULT_RINGTONE_URI, channel.getSound());
        assertNotNull(channel.getAudioAttributes());
        assertEquals(AudioAttributes.USAGE_NOTIFICATION_RINGTONE, channel.getAudioAttributes().getUsage());
        assertEquals(AudioAttributes.CONTENT_TYPE_SONIFICATION, channel.getAudioAttributes().getContentType());
        assertEquals("nirvana-incoming-system-ringtone-v1", notification.getChannelId());
        assertEquals(Notification.CallStyle.class.getName(), notification.extras.getString(Notification.EXTRA_TEMPLATE));
        assertEquals(Notification.CATEGORY_CALL, notification.category);
        assertTrue((notification.flags & Notification.FLAG_INSISTENT) != 0);
        assertTrue((notification.flags & Notification.FLAG_ONGOING_EVENT) != 0);
        assertTrue((notification.flags & Notification.FLAG_LOCAL_ONLY) != 0);
        assertTrue(notification.getTimeoutAfter() > 0);
        assertTrue(notification.getTimeoutAfter() <= IncomingCall.RING_MILLIS);
        assertEquals(Notification.VISIBILITY_PRIVATE, notification.visibility);
        assertNotNull(notification.publicVersion);
        assertFalse(notification.extras.toString().contains(call.message));
        assertFalse(notification.publicVersion.extras.toString().contains(call.message));
        assertNotNull(notification.contentIntent);
        assertTrue(notification.contentIntent.isActivity());
        assertTrue(notification.contentIntent.isImmutable());
        if (Build.VERSION.SDK_INT < 34 || notifications.canUseFullScreenIntent()) {
            assertNotNull(notification.fullScreenIntent);
            assertTrue(notification.fullScreenIntent.isActivity());
            assertTrue(notification.fullScreenIntent.isImmutable());
        }
        assertNotNull(notification.actions);
        assertEquals(2, notification.actions.length);
        int activityActions = 0, broadcastActions = 0;
        for (Notification.Action action : notification.actions) {
            assertTrue(action.actionIntent.isImmutable());
            assertEquals(context.getPackageName(), action.actionIntent.getCreatorPackage());
            if (action.actionIntent.isActivity()) activityActions++;
            if (action.actionIntent.isBroadcast()) broadcastActions++;
        }
        assertEquals("Answer must open MainActivity directly", 1, activityActions);
        assertEquals("Decline must stay in the private receiver", 1, broadcastActions);
    }

    @Test public void realDeclinePendingIntentStopsNotificationAndRecordsExactlyOnce() throws Exception {
        IncomingCall call = call("Decline fixture", System.currentTimeMillis());
        assertTrue(IncomingCallReceiver.present(context, call));
        Notification notification = awaitNotification(call.id).getNotification();
        PendingIntent decline = null;
        for (Notification.Action action : notification.actions) {
            if (action.actionIntent.isBroadcast()) decline = action.actionIntent;
        }
        assertNotNull(decline);
        decline.send();
        await("Decline did not remove ringing notification", () -> active(call.id) == null, 5000);
        await("Decline outcome was not persisted", () -> eventCount(call.id, "decline") == 1, 5000);
        decline.send();
        InstrumentationRegistry.getInstrumentation().waitForIdleSync();
        assertEquals(1, eventCount(call.id, "decline"));
        assertNull(store.getActiveCall(System.currentTimeMillis()));
    }

    @Test public void forgedAndReplayedAnswerCannotCreateAnotherVoiceAction() throws Exception {
        IncomingCall call = call("Answer fixture", System.currentTimeMillis());
        assertTrue(IncomingCallReceiver.present(context, call));
        awaitNotification(call.id);
        Intent forged = new Intent(context, MainActivity.class).setAction(IncomingCallReceiver.ACTION_ANSWER)
            .putExtra(IncomingCallReceiver.EXTRA_CALL_ID, call.id);
        assertFalse(IncomingCallReceiver.handleAnswer(context, forged));
        assertNotNull(active(call.id));
        assertEquals(0, eventCount(call.id, "answer"));
        Intent valid = IncomingCallReceiver.answerIntent(context, call.id);
        // Exercise the native handoff gate without launching MainActivity, voice, network or microphone.
        assertTrue(IncomingCallReceiver.handleAnswer(context, valid));
        await("Answer did not stop Android ringing", () -> active(call.id) == null, 5000);
        assertEquals(1, eventCount(call.id, "answer"));
        assertFalse(IncomingCallReceiver.handleAnswer(context, valid));
        assertFalse(IncomingCallReceiver.handleAnswer(context, forged));
        assertEquals(1, eventCount(call.id, "answer"));
    }

    @Test public void staleAnswerAndCancelCannotStopAnotherCall() throws Exception {
        IncomingCall first = call("Older fixture", System.currentTimeMillis());
        assertTrue(IncomingCallReceiver.present(context, first));
        awaitNotification(first.id);
        Intent staleAnswer = IncomingCallReceiver.answerIntent(context, first.id);
        assertTrue(IncomingCallReceiver.cancel(context, first.id));
        IncomingCall second = call("Newer fixture", System.currentTimeMillis());
        assertTrue(IncomingCallReceiver.present(context, second));
        awaitNotification(second.id);
        assertFalse(IncomingCallReceiver.handleAnswer(context, staleAnswer));
        assertFalse(IncomingCallReceiver.cancel(context, first.id));
        assertEquals(second.id, store.getActiveCall(System.currentTimeMillis()).id);
        assertNotNull(active(second.id));
        assertEquals(0, eventCount(first.id, "answer"));
    }

    @Test public void shortSystemTimeoutRemovesNotificationAndMissedOutcomeIsIdempotent() throws Exception {
        IncomingCall call = call("Timeout fixture", System.currentTimeMillis() - 44_000);
        assertTrue(IncomingCallReceiver.present(context, call));
        StatusBarNotification posted = awaitNotification(call.id);
        assertTrue(posted.getNotification().getTimeoutAfter() > 0);
        assertTrue(posted.getNotification().getTimeoutAfter() <= 1000);
        IncomingCallScheduler.cancelTimeout(context, call.id);
        await("System timeout left the looping ringtone notification active", () -> active(call.id) == null, 6000);
        IncomingCallReceiver.timeout(context, call.id);
        IncomingCallReceiver.timeout(context, call.id);
        assertEquals(1, eventCount(call.id, "missed"));
        assertNull(store.getActiveCall(System.currentTimeMillis()));
    }

    @Test public void incomingReceiverAndFullScreenActivityAreNotExported() throws Exception {
        assertFalse(context.getPackageManager().getReceiverInfo(
            new ComponentName(context, IncomingCallReceiver.class), 0).exported);
        assertFalse(context.getPackageManager().getActivityInfo(
            new ComponentName(context, IncomingCallActivity.class), 0).exported);
    }

    private IncomingCall call(String message, long atMillis) {
        String id = "instrumentation-" + UUID.randomUUID();
        ownedIds.add(id);
        return new IncomingCall(id, "test", message, null, atMillis, null, "Nirvana");
    }

    private StatusBarNotification active(String callId) {
        for (StatusBarNotification posted : notifications.getActiveNotifications()) {
            if (("nirvana-incoming:" + callId).equals(posted.getTag())) return posted;
        }
        return null;
    }

    private StatusBarNotification awaitNotification(String id) throws Exception {
        await("Incoming notification was not posted", () -> active(id) != null, 5000);
        StatusBarNotification result = active(id);
        assertNotNull(result);
        return result;
    }

    private int eventCount(String id, String action) throws Exception {
        int count = 0;
        JSONArray events = store.pendingEvents();
        for (int i = 0; i < events.length(); i++) {
            JSONObject event = events.getJSONObject(i);
            if (id.equals(event.optString("callId")) && action.equals(event.optString("action"))) count++;
        }
        return count;
    }

    private interface Condition { boolean ready() throws Exception; }
    private static void await(String message, Condition condition, long timeout) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeout;
        while (!condition.ready() && SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(25);
        assertTrue(message, condition.ready());
    }

    private static void shell(String command) throws Exception {
        try (ParcelFileDescriptor result = InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(command);
             InputStream input = new ParcelFileDescriptor.AutoCloseInputStream(result);
             ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[1024];
            int read;
            while ((read = input.read(buffer)) >= 0) bytes.write(buffer, 0, read);
            String output = bytes.toString("UTF-8");
            assertFalse("Emulator notification permission grant failed", output.contains("Exception") || output.contains("Error"));
        }
    }
}
