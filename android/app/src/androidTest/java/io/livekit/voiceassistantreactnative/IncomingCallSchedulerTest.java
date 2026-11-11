package io.livekit.voiceassistantreactnative;

import static org.junit.Assert.*;
import static org.junit.Assume.assumeTrue;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import org.json.JSONArray;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * Real Android persistence/PendingIntent checks. Run only on a fresh emulator install.
 * Every alarm is at least an hour away and is canceled in teardown. No notification,
 * full-screen activity, ringtone or voice session is started by this suite.
 */
@RunWith(AndroidJUnit4.class)
public final class IncomingCallSchedulerTest {
    private Context context;
    private SharedPreferences preferences;
    private final List<String> ownedIds = new ArrayList<>();
    private boolean originalEnabled;
    private boolean initialized;

    @Before public void setUp() {
        boolean emulator = Build.FINGERPRINT.contains("generic")
            || Build.MODEL.contains("sdk_gphone") || Build.HARDWARE.contains("ranchu")
            || Build.HARDWARE.contains("goldfish");
        assumeTrue("This suite never schedules calls on a physical device", emulator);
        context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals("io.livekit.voiceassistantreactnative", context.getPackageName());
        preferences = context.getSharedPreferences("nirvana_native_call_schedule_v1", Context.MODE_PRIVATE);
        assumeTrue("Use a fresh emulator install with no existing user schedules",
            IncomingCallScheduler.getScheduledCalls(context).isEmpty());
        assumeTrue("Do not run while a call is ringing",
            IncomingCallStore.get(context).getActiveCall(System.currentTimeMillis()) == null);
        originalEnabled = IncomingCallScheduler.isEnabled(context);
        initialized = true;
        IncomingCallScheduler.replaceSchedule(context, Collections.emptyList(), false);
    }

    @After public void tearDown() {
        if (!initialized) return;
        for (String id : ownedIds) {
            IncomingCallScheduler.cancel(context, id);
            IncomingCallScheduler.cancelTimeout(context, id);
        }
        IncomingCallScheduler.replaceSchedule(context, Collections.emptyList(), originalEnabled);
    }

    private IncomingCall call(String reason, long delayMillis) {
        String id = "instrumentation-" + UUID.randomUUID();
        ownedIds.add(id);
        long at = System.currentTimeMillis() + delayMillis;
        return new IncomingCall(id, reason, "Emulator-only schedule fixture", null, at, null, "Nirvana");
    }

    private PendingIntent ringIntent(String id) {
        Intent intent = new Intent(context, IncomingCallReceiver.class)
            .setAction(IncomingCallReceiver.ACTION_RING)
            .setData(new Uri.Builder().scheme("nirvana-incoming").authority("alarm")
                .appendPath("ring").appendPath(id).build());
        return PendingIntent.getBroadcast(context, 0, intent,
            PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
    }

    private IncomingCall onlySavedCall() {
        List<IncomingCall> calls = IncomingCallScheduler.getScheduledCalls(context);
        assertEquals(1, calls.size());
        return calls.get(0);
    }

    @Test public void disabledSnapshotKeepsExplicitTestPersistedWithoutOptingIn() throws Exception {
        IncomingCall test = call("test", 3_600_000);
        assertTrue(IncomingCallScheduler.scheduleTest(context, test));
        assertFalse(IncomingCallScheduler.isEnabled(context));
        assertNotNull(ringIntent(test.id));

        IncomingCallScheduler.replaceSchedule(context, Collections.emptyList(), false);

        assertEquals(test.id, onlySavedCall().id);
        assertFalse(IncomingCallScheduler.isEnabled(context));
        assertNotNull(ringIntent(test.id));
        JSONArray saved = new JSONArray(preferences.getString("calls", "[]"));
        assertEquals(1, saved.length());
        assertEquals(test.id, saved.getJSONObject(0).getString("id"));
        assertEquals(test.atMillis, saved.getJSONObject(0).getLong("atMillis"));
    }

    @Test public void explicitCancelRemovesBothSavedTestAndPendingAlarm() {
        IncomingCall test = call("test", 3_600_000);
        assertTrue(IncomingCallScheduler.scheduleTest(context, test));
        IncomingCallScheduler.replaceSchedule(context, Collections.emptyList(), false);
        assertNotNull(ringIntent(test.id));

        IncomingCallScheduler.cancel(context, test.id);

        assertTrue(IncomingCallScheduler.getScheduledCalls(context).isEmpty());
        assertNull(ringIntent(test.id));
        assertFalse(IncomingCallScheduler.isEnabled(context));
        // A later reschedule cannot recreate a deliberately canceled one-shot test.
        IncomingCallScheduler.reschedule(context);
        assertTrue(IncomingCallScheduler.getScheduledCalls(context).isEmpty());
        assertNull(ringIntent(test.id));
    }

    @Test public void deletingTaskCancelsItsAlarmAndDoesNotChangeOptIn() {
        IncomingCall reminder = call("reminder", 3_600_000);
        IncomingCallScheduler.replaceSchedule(context, Collections.singletonList(reminder), true);
        assertNotNull(ringIntent(reminder.id));

        IncomingCallScheduler.replaceSchedule(context, Collections.emptyList(), true);

        assertTrue(IncomingCallScheduler.getScheduledCalls(context).isEmpty());
        assertNull(ringIntent(reminder.id));
        assertTrue(IncomingCallScheduler.isEnabled(context));
        IncomingCallScheduler.replaceSchedule(context, Collections.emptyList(), false);
        IncomingCallScheduler.reschedule(context);
        assertFalse(IncomingCallScheduler.isEnabled(context));
        assertTrue(IncomingCallScheduler.getScheduledCalls(context).isEmpty());
    }

    @Test public void disabledRecurringCallsCannotBeScheduledOrCreatedByReschedule() {
        IncomingCall reminder = call("reminder", 3_600_000);
        assertFalse(IncomingCallScheduler.schedule(context, reminder));
        IncomingCallScheduler.reschedule(context);
        assertTrue(IncomingCallScheduler.getScheduledCalls(context).isEmpty());
        assertFalse(IncomingCallScheduler.isEnabled(context));
        assertNull(ringIntent(reminder.id));
    }

    @Test public void persistedEpochAndIdSurviveRearmWithoutExtendingDeadline() throws Exception {
        IncomingCall test = call("test", 3_600_000);
        assertTrue(IncomingCallScheduler.scheduleTest(context, test));
        Context reopened = context.createPackageContext(context.getPackageName(), 0);

        IncomingCallScheduler.reschedule(reopened);

        IncomingCall saved = onlySavedCall();
        assertEquals(test.id, saved.id);
        assertEquals(test.atMillis, saved.atMillis);
        assertEquals(test.atISO, saved.atISO);
        assertEquals(test.atMillis + 45_000, saved.expiresAtMillis());
        assertNotNull(ringIntent(test.id));
        assertFalse(IncomingCallScheduler.isEnabled(reopened));
    }

    @Test public void staleAlarmCannotConsumeTheReplacementWithTheSameId() {
        IncomingCall first = call("test", 3_600_000);
        assertTrue(IncomingCallScheduler.scheduleTest(context, first));
        IncomingCall replacement = new IncomingCall(first.id, first.reason, first.message,
            first.taskId, first.atMillis + 1_800_000, null, first.name);
        assertTrue(IncomingCallScheduler.scheduleTest(context, replacement));

        assertFalse(IncomingCallScheduler.claimScheduled(context, first));

        assertEquals(replacement.atMillis, onlySavedCall().atMillis);
        assertNotNull(ringIntent(first.id));
        assertFalse(IncomingCallScheduler.isEnabled(context));
    }

    @Test public void alarmPermissionStatusMatchesAndroidAndDeniedAccessHasSafeFallback() {
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        assertNotNull(manager);
        boolean allowed = Build.VERSION.SDK_INT < 31 || manager.canScheduleExactAlarms();
        assertEquals(allowed, IncomingCallScheduler.isExactAlarmAllowed(context));

        IncomingCall test = call("test", 3_600_000);
        // On denied Android 12+ access, this must use the inexact API without a
        // SecurityException or silently enabling recurring reminder preferences.
        assertTrue(IncomingCallScheduler.scheduleTest(context, test));
        assertEquals(test.id, onlySavedCall().id);
        assertNotNull(ringIntent(test.id));
        assertFalse(IncomingCallScheduler.isEnabled(context));
        assertEquals(allowed, IncomingCallScheduler.isExactAlarmAllowed(context));
    }
}
