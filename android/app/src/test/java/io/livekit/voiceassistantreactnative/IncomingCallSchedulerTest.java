package io.livekit.voiceassistantreactnative;

import static org.junit.Assert.*;
import org.junit.Test;
import java.util.Arrays;
import java.util.Collections;
import java.util.Map;

public final class IncomingCallSchedulerTest {
    private static final long NOW = 1_800_000_000_000L;

    @Test public void futureReminderRetainsItsOriginalEpoch() {
        assertTrue(IncomingCallScheduler.eligible(NOW + 7 * 24 * 60 * 60 * 1000L, NOW));
    }

    @Test public void smallDeliveryDelayCanStillRingDuringItsRemainingWindow() {
        assertTrue(IncomingCallScheduler.eligible(NOW - 44_999, NOW));
        assertTrue(IncomingCallScheduler.eligible(NOW, NOW));
    }

    @Test public void exactDeadlineIsAlreadyExpired() {
        assertFalse(IncomingCallScheduler.eligible(NOW - 45_000, NOW));
    }

    @Test public void staleAlarmAfterRebootOrDeniedExactAccessCannotRing() {
        assertFalse(IncomingCallScheduler.eligible(NOW - 60 * 60 * 1000L, NOW));
    }

    @Test public void invalidClockAndOverflowAreRejectedInsteadOfWrappingTheDeadline() {
        assertFalse(IncomingCallScheduler.eligible(0, NOW));
        assertFalse(IncomingCallScheduler.eligible(-1, NOW));
        assertFalse(IncomingCallScheduler.eligible(NOW, -1));
        assertFalse(IncomingCallScheduler.eligible(Long.MAX_VALUE, NOW));
        assertFalse(IncomingCallScheduler.eligible(Long.MAX_VALUE - 44_999, NOW));
    }

    private IncomingCall call(String id, String reason, long at) {
        return new IncomingCall(id, reason, "Fixture", null, at, "fixture-iso", "Nirvana");
    }

    @Test public void disablingRemindersPreservesTheUserRequestedTestOnly() {
        IncomingCall test = call("test", "test", NOW + 15_000);
        IncomingCall reminder = call("reminder", "reminder", NOW + 60_000);
        Map<String, IncomingCall> result = IncomingCallScheduler.selectSnapshot(
            Arrays.asList(test, reminder), Arrays.asList(reminder), false, NOW, id -> false);
        assertEquals(Collections.singleton("test"), result.keySet());
    }

    @Test public void canceledTestIsNotRecreatedByTheRecurringSnapshot() {
        IncomingCall test = call("test", "test", NOW + 15_000);
        assertTrue(IncomingCallScheduler.selectSnapshot(Collections.emptyList(),
            Collections.singletonList(test), false, NOW, id -> false).isEmpty());
        assertTrue(IncomingCallScheduler.selectSnapshot(Collections.emptyList(),
            Collections.singletonList(test), true, NOW, id -> false).isEmpty());
    }

    @Test public void completedAndExpiredCallsCannotReturnOnSnapshotSync() {
        IncomingCall expired = call("stale", "test", NOW - 45_000);
        IncomingCall completed = call("done", "reminder", NOW + 60_000);
        assertTrue(IncomingCallScheduler.selectSnapshot(Collections.singletonList(expired),
            Collections.singletonList(completed), true, NOW, id -> id.equals("done")).isEmpty());
    }

    @Test public void replacingSnapshotRemovesDeletedTasksAndDeduplicatesStableIds() {
        IncomingCall removed = call("removed", "reminder", NOW + 60_000);
        IncomingCall retained = call("retained", "check-in", NOW + 120_000);
        Map<String, IncomingCall> result = IncomingCallScheduler.selectSnapshot(
            Collections.singletonList(removed), Arrays.asList(retained, retained), true, NOW, id -> false);
        assertEquals(Collections.singleton("retained"), result.keySet());
        assertEquals(NOW + 120_000, result.get("retained").atMillis);
    }
}
