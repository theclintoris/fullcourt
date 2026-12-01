package com.fullcourt.nba;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import org.json.JSONArray;
import org.json.JSONObject;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

public class GameUpdatesService extends Service {
    private static final String SERVICE_CHANNEL = "fullcourt-live-updates";
    private static final String ALERT_CHANNEL = "fullcourt-game-alerts";
    private static final int SERVICE_ID = 127;
    private static final long THREE_DAYS = 259_200_000;
    private final ScheduledExecutorService queue = Executors.newSingleThreadScheduledExecutor();
    private final Map<String, String> gameLeaders = new HashMap<>();
    private ScheduledFuture<?> task;
    private int revision;
    private long lastLeadersUpdate;

    static void sync(Context context) {
        SharedPreferences prefs = GameAlertsPlugin.preferences(context);
        boolean enabled = !GameAlertsPlugin.teams(context).isEmpty()
            && (GameAlertsPlugin.alertsEnabled(prefs) || GameWidget.isInstalled(context));
        Intent intent = new Intent(context, GameUpdatesService.class);
        if (!enabled) {
            context.stopService(intent);
            return;
        }
        try {
            ContextCompat.startForegroundService(context, intent);
        } catch (IllegalStateException | SecurityException error) {
            Log.w("FullCourt", "Live updates could not start", error);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            manager.createNotificationChannel(new NotificationChannel(SERVICE_CHANNEL, "Live score updates", NotificationManager.IMPORTANCE_LOW));
            manager.createNotificationChannel(new NotificationChannel(ALERT_CHANNEL, "Favorite team game alerts", NotificationManager.IMPORTANCE_HIGH));
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startForeground(SERVICE_ID, notification(SERVICE_CHANNEL, "FullCourt live updates",
            "Following your favorite teams").setOngoing(true).build());
        synchronized (this) {
            revision++;
            if (task != null) task.cancel(false);
            schedule(revision, 0);
        }
        return START_NOT_STICKY;
    }

    private synchronized void schedule(int run, int seconds) {
        if (revision == run && !queue.isShutdown()) {
            task = queue.schedule(() -> poll(run), seconds, TimeUnit.SECONDS);
        }
    }

    private void poll(int run) {
        int next = 60;
        try {
            Set<String> favorites = GameAlertsPlugin.teams(this);
            boolean widget = GameWidget.isInstalled(this);
            long now = System.currentTimeMillis();
            boolean refreshLeaders = now - lastLeadersUpdate >= 28_000;
            SharedPreferences prefs = GameAlertsPlugin.preferences(this);
            JSONArray widgetGames = new JSONArray();
            for (LiveNbaFeed.Game game : LiveNbaFeed.favoriteGames(favorites)) {
                synchronized (this) {
                    if (run != revision) return;
                    if (game.tipOff() && prefs.getBoolean("tipOff", true)) {
                        sendOnce("tip-" + game.id, "Tip-off", game.awayName + " at " + game.homeName + " is underway.", now);
                    }
                    if (game.closeGame() && prefs.getBoolean("closeGame", true)) {
                        sendOnce("close-" + game.id, "Close game", game.scoreline() + " · " + game.gameClock(), now);
                    }
                }
                if (game.live() || ("pre".equals(game.state) && isUpcoming(game.date, now))) next = 15;
                if (!widget || !game.live()) continue;
                if (refreshLeaders || !gameLeaders.containsKey(game.id)) {
                    try {
                        String leaders = LiveNbaFeed.leaders(game.id);
                        if (!leaders.isEmpty()) gameLeaders.put(game.id, leaders);
                    } catch (Exception error) {
                        Log.d("FullCourt", "Game leaders unavailable");
                    }
                }
                widgetGames.put(new JSONObject().put("score", game.scoreline()).put("clock", game.gameClock())
                    .put("leaders", gameLeaders.get(game.id)));
            }
            if (widget) {
                synchronized (this) {
                    if (run != revision) return;
                    GameWidget.save(this, widgetGames, now);
                }
                if (refreshLeaders) lastLeadersUpdate = now;
                if (widgetGames.length() == 0) gameLeaders.clear();
            } else if (favorites.isEmpty() || !GameAlertsPlugin.alertsEnabled(prefs)) {
                stopSelf();
                return;
            }
        } catch (Exception error) {
            Log.d("FullCourt", "Could not refresh favorite games", error);
        } finally {
            schedule(run, next);
        }
    }

    private boolean isUpcoming(String gameDate, long now) {
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm", Locale.US);
        format.setTimeZone(TimeZone.getTimeZone("UTC"));
        try {
            long time = format.parse(gameDate).getTime();
            return time >= now - 60 * 60_000 && time <= now + 10 * 60_000;
        } catch (ParseException error) {
            return false;
        }
    }

    private NotificationCompat.Builder notification(String channel, String title, String message) {
        Intent launch = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open = PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new NotificationCompat.Builder(this, channel)
            .setSmallIcon(R.drawable.ic_fullcourt_notification).setContentTitle(title).setContentText(message)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(message)).setContentIntent(open);
    }

    private void sendOnce(String key, String title, String message, long now) {
        NotificationManagerCompat manager = NotificationManagerCompat.from(this);
        if (!manager.areNotificationsEnabled()) return;
        if (Build.VERSION.SDK_INT >= 26 &&
            getSystemService(NotificationManager.class).getNotificationChannel(ALERT_CHANNEL).getImportance() == NotificationManager.IMPORTANCE_NONE) return;

        SharedPreferences sent = getSharedPreferences("sent-game-alerts", MODE_PRIVATE);
        if (sent.contains(key)) return;
        manager.notify(key, 128, notification(ALERT_CHANNEL, title, message).setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH).build());
        SharedPreferences.Editor editor = sent.edit().putLong(key, now);
        for (Map.Entry<String, ?> row : sent.getAll().entrySet()) {
            if (row.getValue() instanceof Long && now - (Long) row.getValue() > THREE_DAYS) editor.remove(row.getKey());
        }
        editor.apply();
    }

    @Override
    public void onTimeout(int startId, int foregroundServiceType) {
        stopSelf();
    }

    @Override
    public synchronized void onDestroy() {
        revision++;
        queue.shutdownNow();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
