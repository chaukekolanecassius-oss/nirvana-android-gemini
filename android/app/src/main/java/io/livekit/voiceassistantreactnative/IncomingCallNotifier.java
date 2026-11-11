package io.livekit.voiceassistantreactnative;

import android.app.ActivityOptions;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

/** Android owns ringing and presentation; no hidden microphone or playback service. */
public final class IncomingCallNotifier {
    public static final String CHANNEL_ID = "nirvana-incoming-system-ringtone-v1";
    public static final String MISSED_CHANNEL_ID = "nirvana-native-missed-calls-v1";
    private static final int INCOMING_ID = 7101;
    private static final int MISSED_ID = 7102;

    private IncomingCallNotifier() { }

    public static void ensureChannel(Context context) { ensureChannels(context); }
    public static boolean cancel(Context context, String callId) { return IncomingCallReceiver.cancel(context, callId); }

    public static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        AudioAttributes sound = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
        NotificationChannel incoming = new NotificationChannel(CHANNEL_ID, "Incoming Nirvana calls", NotificationManager.IMPORTANCE_HIGH);
        incoming.setDescription("Calls from your enabled reminders and check-ins");
        incoming.setSound(Settings.System.DEFAULT_RINGTONE_URI, sound);
        incoming.enableVibration(true);
        incoming.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        manager.createNotificationChannel(incoming);
        NotificationChannel missed = new NotificationChannel(MISSED_CHANNEL_ID, "Missed Nirvana calls", NotificationManager.IMPORTANCE_LOW);
        missed.setSound(null, null);
        missed.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        manager.createNotificationChannel(missed);
    }

    public static boolean show(Context context, IncomingCall call) {
        synchronized (IncomingCallStore.LOCK) {
            ensureChannels(context);
            if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false;
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            if (manager == null) return false;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel channel = manager.getNotificationChannel(CHANNEL_ID);
                if (channel == null || channel.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
            }
            long now = System.currentTimeMillis();
            IncomingCallStore store = IncomingCallStore.get(context);
            if (!store.beginRinging(call, now)) return false;
            long remaining = Math.max(1L, Math.min(IncomingCall.RING_MILLIS, call.expiresAtMillis() - now));
            try {
                PendingIntent answer = PendingIntent.getActivity(context, 0, IncomingCallReceiver.answerIntent(context, call.id),
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                PendingIntent decline = PendingIntent.getBroadcast(context, 0,
                    IncomingCallReceiver.actionIntent(context, IncomingCallReceiver.ACTION_DECLINE, call.id),
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                Intent screen = new Intent(context, IncomingCallActivity.class)
                    .setAction(context.getPackageName() + ".action.SHOW_INCOMING_CALL")
                    .setData(callUri("screen", call.id)).putExtra(IncomingCallReceiver.EXTRA_CALL_ID, call.id)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                PendingIntent fullScreen = fullScreenIntent(context, screen);
                boolean allowFullScreen = Build.VERSION.SDK_INT < 34 || manager.canUseFullScreenIntent();
                Notification notification;
                if (Build.VERSION.SDK_INT >= 31) {
                    android.app.Person caller = new android.app.Person.Builder().setName(call.name).setImportant(true).build();
                    Notification.Builder builder = new Notification.Builder(context, CHANNEL_ID)
                        .setSmallIcon(R.drawable.ic_nirvana_call).setContentTitle(call.name).setContentText("Incoming voice call")
                        .setCategory(Notification.CATEGORY_CALL).setVisibility(Notification.VISIBILITY_PRIVATE)
                        .setPublicVersion(publicVersion(context, call.name)).setOngoing(true).setLocalOnly(true)
                        .setContentIntent(fullScreen).setOnlyAlertOnce(true).setTimeoutAfter(remaining)
                        .setStyle(Notification.CallStyle.forIncomingCall(caller, decline, answer));
                    if (allowFullScreen) builder.setFullScreenIntent(fullScreen, true);
                    notification = builder.build();
                } else {
                    androidx.core.app.Person caller = new androidx.core.app.Person.Builder().setName(call.name).setImportant(true).build();
                    NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                        .setSmallIcon(R.drawable.ic_nirvana_call).setContentTitle(call.name).setContentText("Incoming voice call")
                        .setCategory(NotificationCompat.CATEGORY_CALL).setPriority(NotificationCompat.PRIORITY_MAX)
                        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setPublicVersion(publicVersion(context, call.name))
                        .setOngoing(true).setLocalOnly(true).setContentIntent(fullScreen).setOnlyAlertOnce(true)
                        .setTimeoutAfter(remaining).setSound(Settings.System.DEFAULT_RINGTONE_URI, AudioManager.STREAM_RING)
                        .setStyle(NotificationCompat.CallStyle.forIncomingCall(caller, decline, answer));
                    if (allowFullScreen) builder.setFullScreenIntent(fullScreen, true);
                    notification = builder.build();
                }
                // API 24/25 lack system notification timeout: use one alert, never unbounded looping.
                if (Build.VERSION.SDK_INT >= 26) notification.flags |= Notification.FLAG_INSISTENT;
                IncomingCallScheduler.scheduleTimeout(context, call.id, call.expiresAtMillis());
                manager.cancel(missedTag(call.id), MISSED_ID);
                manager.notify(incomingTag(call.id), INCOMING_ID, notification);
                return true;
            } catch (RuntimeException ignored) {
                store.cancel(call.id);
                dismiss(context, call.id);
                return false;
            }
        }
    }

    public static void dismiss(Context context, String callId) {
        if (callId == null) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager != null) manager.cancel(incomingTag(callId), INCOMING_ID);
        IncomingCallScheduler.cancelTimeout(context, callId);
    }

    public static void showMissed(Context context, IncomingCall call) {
        ensureChannels(context);
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return;
        Intent open = new Intent(context, MainActivity.class).setAction(Intent.ACTION_MAIN)
            .setData(callUri("missed", call.id)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent content = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new NotificationCompat.Builder(context, MISSED_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_nirvana_call).setContentTitle("Missed call from " + call.name)
            .setContentText("Open Nirvana to view your call history").setCategory(NotificationCompat.CATEGORY_MISSED_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setLocalOnly(true).setSilent(true)
            .setContentIntent(content).setAutoCancel(true).build();
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager != null) manager.notify(missedTag(call.id), MISSED_ID, notification);
    }

    private static Notification publicVersion(Context context, String name) {
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_nirvana_call).setContentTitle(name).setContentText("Voice call")
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setLocalOnly(true);
        return builder.build();
    }

    private static PendingIntent fullScreenIntent(Context context, Intent intent) {
        if (Build.VERSION.SDK_INT >= 35) {
            ActivityOptions options = ActivityOptions.makeBasic();
            options.setPendingIntentCreatorBackgroundActivityStartMode(Build.VERSION.SDK_INT >= 36
                ? ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOW_ALWAYS : ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED);
            return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE, options.toBundle());
        }
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static Uri callUri(String action, String id) { return new Uri.Builder().scheme("nirvana-incoming").authority(action).appendPath(id).build(); }
    private static String incomingTag(String id) { return "nirvana-incoming:" + id; }
    private static String missedTag(String id) { return "nirvana-missed:" + id; }
}
