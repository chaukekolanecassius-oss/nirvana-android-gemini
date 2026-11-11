package io.livekit.voiceassistantreactnative;

import static org.junit.Assert.*;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;

public class IncomingCallStoreTest {
    private static final long NOW = 1_800_000_000_000L;
    private static final class Memory implements IncomingCallStore.Backend {
        String value;
        boolean fail;
        public String read() { return value; }
        public boolean write(String next) { if (fail) return false; value = next; return true; }
    }
    private IncomingCall call(String id) { return call(id, NOW); }
    private IncomingCall call(String id, long at) {
        return new IncomingCall(id, "reminder", "A private reminder", "task-1", at, "2027-01-15T08:00:00.000Z", "Nirvana");
    }
    private IncomingCallStore store(Memory memory) { return new IncomingCallStore(memory, () -> {}); }

    @Test public void answerSurvivesProcessRestartAndAckPreventsReplay() {
        Memory memory = new Memory(); IncomingCallStore first = store(memory);
        assertTrue(first.beginRinging(call("a"), NOW));
        assertNotNull(first.finish("a", "answer", NOW + 1000));
        assertNull(first.finish("a", "answer", NOW + 1001));
        IncomingCallStore restored = store(memory);
        assertNull(restored.getActiveCall(NOW + 2000));
        assertEquals(1, restored.pendingEventList().size());
        IncomingCallStore.PendingEvent event = restored.pendingEventList().get(0);
        assertEquals("a", event.call.id); assertEquals("answer", event.action);
        assertTrue(restored.ack(event.eventId));
        assertFalse(restored.ack(event.eventId));
        assertTrue(store(memory).pendingEventList().isEmpty());
        assertFalse(restored.beginRinging(call("a", NOW + 5000), NOW + 5000));
    }

    @Test public void answerAndDeclineRaceCommitsOnlyOneOutcome() throws Exception {
        Memory memory = new Memory(); IncomingCallStore store = store(memory);
        assertTrue(store.beginRinging(call("race"), NOW));
        CountDownLatch ready = new CountDownLatch(1); AtomicInteger winners = new AtomicInteger();
        Thread answer = new Thread(() -> { await(ready); if (store.finish("race", "answer", NOW + 1) != null) winners.incrementAndGet(); });
        Thread decline = new Thread(() -> { await(ready); if (store.finish("race", "decline", NOW + 1) != null) winners.incrementAndGet(); });
        answer.start(); decline.start(); ready.countDown(); answer.join(); decline.join();
        assertEquals(1, winners.get()); assertEquals(1, store.pendingEventList().size());
    }

    @Test public void staleCancelOrTimeoutCannotStopNewerCall() {
        IncomingCallStore store = store(new Memory());
        assertTrue(store.beginRinging(call("old"), NOW));
        assertTrue(store.cancel("old"));
        assertTrue(store.beginRinging(call("new", NOW + 1), NOW + 1));
        assertFalse(store.cancel("old"));
        assertNull(store.finish("old", "missed", NOW + 90_000));
        assertEquals("new", store.getActiveCall(NOW + 2).id);
        assertTrue(store.pendingEventList().isEmpty());
    }

    @Test public void earlyTimeoutIsIgnoredAndLateAnswerBecomesMissedOnce() {
        IncomingCallStore store = store(new Memory());
        assertTrue(store.beginRinging(call("late"), NOW));
        String capability = store.actionToken("late");
        assertNull(store.finish("late", "missed", NOW + 44_999));
        assertNotNull(store.getActiveCall(NOW + 44_999));
        assertNull(store.finish("late", "answer", NOW + 45_000));
        assertEquals("missed", store.pendingEventList().get(0).action);
        assertFalse(store.matchesActionToken("late", capability));
        assertNull(store.finish("late", "missed", NOW + 46_000));
        assertEquals(1, store.pendingEventList().size());
    }

    @Test public void perCallCapabilityIsBoundAndConsumed() {
        IncomingCallStore store = store(new Memory());
        assertTrue(store.beginRinging(call("secure"), NOW));
        String token = store.actionToken("secure");
        assertNotNull(token); assertTrue(store.matchesActionToken("secure", token));
        assertFalse(store.matchesActionToken("other", token));
        assertFalse(store.matchesActionToken("secure", "wrong"));
        assertFalse(store.matchesActionToken("secure", null));
        assertNotNull(store.finish("secure", "answer", NOW + 1));
        assertFalse(store.matchesActionToken("secure", token));
    }

    @Test public void voiceBusyLeaseExpiresAfterProcessDeath() {
        Memory memory = new Memory(); IncomingCallStore store = store(memory);
        assertTrue(store.setVoiceBusy(true, NOW));
        assertTrue(store.hasVoiceBusy(NOW + 59_999));
        assertFalse(store.beginRinging(call("busy"), NOW + 1));
        assertEquals("busy", store.pendingEventList().get(0).cause);
        assertEquals("missed", store.pendingEventList().get(0).action);
        IncomingCallStore restored = store(memory);
        assertFalse(restored.hasVoiceBusy(NOW + 60_000));
        assertTrue(restored.beginRinging(call("after", NOW + 60_000), NOW + 60_000));
        assertTrue(restored.setVoiceBusy(false, NOW + 60_001));
        assertFalse(restored.hasVoiceBusy(NOW + 60_001));
    }

    @Test public void failedPersistenceNeverClaimsOrLosesAnAction() {
        Memory memory = new Memory(); IncomingCallStore store = store(memory);
        memory.fail = true;
        assertFalse(store.beginRinging(call("disk"), NOW));
        assertNull(store.getCall("disk")); assertNotNull(store.getStorageError());
        memory.fail = false;
        assertTrue(store.beginRinging(call("disk"), NOW));
        memory.fail = true;
        assertNull(store.finish("disk", "answer", NOW + 1));
        assertEquals("disk", store.getActiveCall(NOW + 1).id);
        assertTrue(store.pendingEventList().isEmpty());
        memory.fail = false;
        assertNotNull(store.finish("disk", "answer", NOW + 2));
        String eventId = store.pendingEventList().get(0).eventId;
        memory.fail = true;
        assertFalse(store.ack(eventId)); assertEquals(1, store.pendingEventList().size());
    }

    @Test public void corruptPrivateStorageFailsClosed() {
        Memory memory = new Memory(); memory.value = "not valid storage";
        IncomingCallStore store = store(memory);
        assertNotNull(store.getStorageError());
        assertFalse(store.beginRinging(call("corrupt"), NOW));
        assertFalse(store.setVoiceBusy(true, NOW));
        assertTrue(store.pendingEventList().isEmpty());
    }

    @Test public void cancelUnlockProducesDeclineAndRemovesPendingAnswerDurably() {
        Memory memory = new Memory(); IncomingCallStore store = store(memory);
        assertTrue(store.beginRinging(call("unlock"), NOW));
        assertNotNull(store.finish("unlock", "answer", NOW + 1));
        assertTrue(store.cancelPendingAnswer("unlock", NOW + 2));
        assertFalse(store.cancelPendingAnswer("unlock", NOW + 3));
        IncomingCallStore restored = store(memory);
        assertEquals(1, restored.pendingEventList().size());
        assertEquals("decline", restored.pendingEventList().get(0).action);
        assertEquals("unlock_cancelled", restored.pendingEventList().get(0).cause);
        assertFalse(restored.beginRinging(call("unlock"), NOW + 3));
    }

    @Test public void expiredKnownCallRecordsMissedWithoutRingingAndDeduplicates() {
        IncomingCallStore store = store(new Memory());
        assertFalse(store.beginRinging(call("expired", NOW - 45_000), NOW));
        assertNull(store.getActiveCall(NOW));
        assertEquals(1, store.pendingEventList().size());
        assertEquals("expired", store.pendingEventList().get(0).cause);
        assertFalse(store.beginRinging(call("expired"), NOW));
        assertEquals(1, store.pendingEventList().size());
    }

    @Test public void expiredActiveCallIsSweptBeforeNewCallAndFutureCallsDoNotRingEarly() {
        IncomingCallStore store = store(new Memory());
        assertTrue(store.beginRinging(call("old"), NOW));
        assertFalse(store.beginRinging(call("future", NOW + 60_000), NOW));
        assertTrue(store.beginRinging(call("new", NOW + 45_001), NOW + 45_001));
        assertEquals("old", store.pendingEventList().get(0).call.id);
        assertEquals("missed", store.pendingEventList().get(0).action);
        assertEquals("new", store.getActiveCall(NOW + 45_002).id);
    }

    @Test public void simultaneousDueCallIsMissedWithoutReplacingRingingCall() {
        IncomingCallStore store = store(new Memory());
        assertTrue(store.beginRinging(call("first"), NOW));
        assertFalse(store.beginRinging(call("second"), NOW + 1));
        assertEquals("first", store.getActiveCall(NOW + 2).id);
        assertEquals("second", store.pendingEventList().get(0).call.id);
        assertEquals("busy", store.pendingEventList().get(0).cause);
        assertFalse(store.beginRinging(call("second"), NOW + 2));
    }

    @Test public void stateBroadcastFailureCannotUndoSuccessfulCommit() {
        Memory memory = new Memory();
        IncomingCallStore store = new IncomingCallStore(memory, () -> { throw new IllegalStateException("unavailable observer"); });
        assertTrue(store.beginRinging(call("observer"), NOW));
        assertNotNull(store(memory).getActiveCall(NOW));
    }

    @Test public void startingOtherVoiceCallRecordsBusyMissBeforeRingTimeout() {
        IncomingCallStore store = store(new Memory());
        assertTrue(store.beginRinging(call("manual"), NOW));
        assertNotNull(store.missBusy("manual", NOW + 1));
        assertNull(store.getActiveCall(NOW + 1));
        assertEquals("missed", store.pendingEventList().get(0).action);
        assertEquals("busy", store.pendingEventList().get(0).cause);
        assertNull(store.missBusy("manual", NOW + 2));
    }

    @Test public void modelRejectsUnsafeIdsOversizedFieldsAndInvalidTime() {
        for (String id : new String[] {"", "spaces not allowed", "../escape", "a/b"}) {
            try { call(id); fail("Accepted unsafe call ID"); } catch (IllegalArgumentException expected) { }
        }
        try { new IncomingCall("safe", "unknown", "message", null, NOW, null, null); fail(); }
        catch (IllegalArgumentException expected) { }
        try { call("zero", 0); fail(); } catch (IllegalArgumentException expected) { }
        IncomingCall defaultName = new IncomingCall("safe", "test", "message", null, NOW, null, null);
        assertEquals("Nirvana", defaultName.name);
        assertEquals(NOW + 45_000, defaultName.expiresAtMillis());
        assertTrue(defaultName.atISO.endsWith("Z"));
    }

    @Test public void fullBusyQueueKeepsRoomForActiveCallAnswer() {
        IncomingCallStore store = store(new Memory());
        for (int i = 0; i < IncomingCallStore.MAX_EVENTS - 1; i++) {
            String id = "previous-" + i;
            assertTrue(store.beginRinging(call(id), NOW));
            assertNotNull(store.finish(id, "decline", NOW + 1));
        }
        assertTrue(store.beginRinging(call("answerable"), NOW));
        assertFalse(store.beginRinging(call("overflow"), NOW));
        assertNotNull(store.finish("answerable", "answer", NOW + 1));
        assertEquals(IncomingCallStore.MAX_EVENTS, store.pendingEventList().size());
    }

    @Test public void pendingAnswerBlocksAnotherAlarmEvenAfterBrowserClearsBusyAndLeaseExpires() {
        Memory memory = new Memory(); IncomingCallStore store = store(memory);
        assertTrue(store.beginRinging(call("unlock-wait"), NOW));
        assertNotNull(store.finish("unlock-wait", "answer", NOW + 1));
        assertTrue(store.hasVoiceBusy(NOW + 2));
        assertTrue(store.setVoiceBusy(false, NOW + 2));
        assertTrue(store.hasVoiceBusy(NOW + 2));
        IncomingCallStore restored = store(memory);
        assertFalse(restored.hasVoiceBusy(NOW + 61_000));
        assertFalse(restored.beginRinging(call("second-alarm", NOW + 61_000), NOW + 61_000));
        assertEquals("busy", restored.pendingEventList().get(1).cause);
        assertNull(restored.getActiveCall(NOW + 61_000));
    }

    @Test public void acknowledgingAnswerStillKeepsNativeLeaseUntilVoiceOrTimeout() {
        IncomingCallStore store = store(new Memory());
        assertTrue(store.beginRinging(call("accepted"), NOW));
        assertNotNull(store.finish("accepted", "answer", NOW + 1));
        assertTrue(store.ack(store.pendingEventList().get(0).eventId));
        assertFalse(store.beginRinging(call("too-soon", NOW + 2), NOW + 2));
        assertTrue(store.beginRinging(call("after-lease", NOW + 60_002), NOW + 60_002));
    }

    @Test public void unlockCancelReleasesOnlyItsOwnNativeLease() {
        IncomingCallStore store = store(new Memory());
        assertTrue(store.beginRinging(call("cancelled-answer"), NOW));
        assertNotNull(store.finish("cancelled-answer", "answer", NOW + 1));
        assertTrue(store.cancelPendingAnswer("cancelled-answer", NOW + 2));
        assertFalse(store.hasVoiceBusy(NOW + 2));
        assertTrue(store.beginRinging(call("new-call", NOW + 3), NOW + 3));
        assertNotNull(store.finish("new-call", "answer", NOW + 4));
        assertTrue(store.setVoiceBusy(true, NOW + 5));
        assertTrue(store.cancelPendingAnswer("new-call", NOW + 6));
        assertTrue(store.hasVoiceBusy(NOW + 6));
    }

    private static void await(CountDownLatch ready) {
        try { ready.await(); } catch (InterruptedException error) { throw new AssertionError(error); }
    }
}
