package com.fullcourt.nba;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.text.format.DateFormat;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.Date;

public class GameWidget extends AppWidgetProvider {
    private static final String NEXT = "com.fullcourt.nba.NEXT_WIDGET_GAME";

    private static SharedPreferences store(Context context) {
        return context.getSharedPreferences("game-widget", Context.MODE_PRIVATE);
    }

    private static int[] ids(Context context) {
        return AppWidgetManager.getInstance(context).getAppWidgetIds(new ComponentName(context, GameWidget.class));
    }

    static boolean isInstalled(Context context) { return ids(context).length > 0; }

    static void save(Context context, JSONArray games, long time) {
        store(context).edit().putString("games", games.toString()).putLong("updatedAt", time).apply();
        redraw(context);
    }

    static void clear(Context context) {
        store(context).edit().remove("games").remove("updatedAt").apply();
        redraw(context);
    }

    static void redraw(Context context) {
        for (int id : ids(context)) draw(context, id);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        for (int id : appWidgetIds) draw(context, id);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (!NEXT.equals(intent.getAction())) return;
        int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        for (int owned : ids(context)) {
            if (owned != id) continue;
            SharedPreferences prefs = store(context);
            prefs.edit().putInt("index-" + id, prefs.getInt("index-" + id, 0) + 1).apply();
            draw(context, id);
        }
    }

    @Override
    public void onDeleted(Context context, int[] appWidgetIds) {
        SharedPreferences.Editor editor = store(context).edit();
        for (int id : appWidgetIds) editor.remove("index-" + id);
        editor.apply();
    }

    private static void draw(Context context, int id) {
        SharedPreferences prefs = store(context);
        RemoteViews view = new RemoteViews(context.getPackageName(), R.layout.game_widget);
        Intent launch = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        view.setOnClickPendingIntent(R.id.widget_game_body, PendingIntent.getActivity(context, 0, launch, flags));

        JSONArray games;
        try {
            games = new JSONArray(prefs.getString("games", "[]"));
        } catch (JSONException error) {
            games = new JSONArray();
        }
        long updatedAt = prefs.getLong("updatedAt", 0);
        boolean stale = updatedAt > 0 && System.currentTimeMillis() - updatedAt > 90_000;
        int count = games.length();
        int index = count == 0 ? 0 : Math.max(0, prefs.getInt("index-" + id, 0)) % count;
        JSONObject game = games.optJSONObject(index);
        boolean favorites = !GameAlertsPlugin.teams(context).isEmpty();
        view.setViewVisibility(R.id.widget_next, count > 1 && favorites ? View.VISIBLE : View.GONE);
        if (count > 1 && favorites) {
            Intent next = new Intent(context, GameWidget.class).setAction(NEXT).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
            view.setOnClickPendingIntent(R.id.widget_next, PendingIntent.getBroadcast(context, id, next, flags));
            view.setTextViewText(R.id.widget_next, (index + 1) + "/" + count + "  ›");
        }

        if (game != null && favorites) {
            view.setTextViewText(R.id.widget_score, game.optString("score"));
            String updated = DateFormat.getTimeFormat(context).format(new Date(updatedAt));
            view.setTextViewText(R.id.widget_status, game.optString("clock") + " · " + (stale ? "Last seen " : "Updated ") + updated);
            String leaders = game.optString("leaders");
            view.setTextViewText(R.id.widget_leaders, leaders.isEmpty() ? "Waiting for stat leaders" : leaders);
        } else {
            view.setTextViewText(R.id.widget_score, favorites && updatedAt > 0 && !stale ? "No favorite teams live" : "Open FullCourt");
            view.setTextViewText(R.id.widget_status, !favorites ? "Choose favorite teams in Game alerts"
                : updatedAt == 0 || stale ? "Tap to start live updates" : "Scores and leaders appear at tip-off");
            view.setTextViewText(R.id.widget_leaders, "");
        }
        AppWidgetManager.getInstance(context).updateAppWidget(id, view);
    }
}
