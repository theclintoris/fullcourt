package com.fullcourt.nba;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.app.Instrumentation;
import android.appwidget.AppWidgetHost;
import android.appwidget.AppWidgetHostView;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;
import android.widget.TextView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.Collections;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class GameAlertsInstrumentedTest {
    @Test
    public void liveAlertBoundaries() throws Exception {
        LiveNbaFeed.Game tip = game("in", 1, 720, 0, 0);
        assertTrue(tip.tipOff());
        assertFalse(game("pre", 1, 720, 0, 0).tipOff());
        assertFalse(game("in", 1, 600, 5, 2).tipOff());
        assertTrue(game("in", 4, 300, 101, 106).closeGame());
        assertTrue(game("in", 5, 15, 114, 114).closeGame());
        assertFalse(game("in", 4, 301, 101, 106).closeGame());
        assertFalse(game("in", 4, 290, 101, 107).closeGame());
        assertFalse(game("in", 4, 290, -1, -1).closeGame());
        assertFalse(game("post", 4, 0, 111, 112).closeGame());
    }

    private LiveNbaFeed.Game game(String state, int period, int clock, int awayScore, int homeScore) throws Exception {
        JSONObject event = new JSONObject().put("id", "123");
        JSONObject away = new JSONObject().put("team", new JSONObject().put("abbreviation", "LAL")).put("score", awayScore);
        JSONObject home = new JSONObject().put("team", new JSONObject().put("abbreviation", "BOS")).put("score", homeScore);
        JSONObject status = new JSONObject().put("clock", clock).put("period", period)
            .put("type", new JSONObject().put("state", state));
        return new LiveNbaFeed.Game(event, away, home, status);
    }

    @Test
    public void widgetShowsScoreLeadersAndCanSwitchGames() throws Exception {
        Instrumentation test = InstrumentationRegistry.getInstrumentation();
        Context context = test.getTargetContext();
        SharedPreferences prefs = GameAlertsPlugin.preferences(context);
        Set<String> favorites = GameAlertsPlugin.teams(context);
        prefs.edit().putStringSet("teams", Collections.singleton("13")).commit();

        AppWidgetHost host = new AppWidgetHost(context, 16001);
        int id = host.allocateAppWidgetId();
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        try {
            assertTrue("Grant widget binding with adb shell appwidget grantbind --package com.fullcourt.nba",
                manager.bindAppWidgetIdIfAllowed(id, new ComponentName(context, GameWidget.class)));
            AtomicReference<AppWidgetHostView> result = new AtomicReference<>();
            test.runOnMainSync(() -> {
                host.startListening();
                result.set(host.createView(context, id, manager.getAppWidgetInfo(id)));
            });
            JSONArray games = new JSONArray()
                .put(new JSONObject().put("score", "LAL 101 / BOS 106").put("clock", "Q4 · 4:50")
                    .put("leaders", "PTS   L. Dončić  32\nREB   J. Tatum  11\nAST   L. Dončić  9"))
                .put(new JSONObject().put("score", "DEN 91 / PHX 90").put("clock", "Q4 · 1:32")
                    .put("leaders", "PTS   N. Jokić  25"));
            GameWidget.save(context, games, System.currentTimeMillis());
            AppWidgetHostView widget = result.get();
            assertEquals("LAL 101 / BOS 106", awaitText(test, widget, R.id.widget_score, "LAL 101 / BOS 106"));
            assertTrue(awaitText(test, widget, R.id.widget_leaders, "AST   L. Dončić  9").contains("REB   J. Tatum  11"));
            test.runOnMainSync(() -> widget.findViewById(R.id.widget_next).performClick());
            assertEquals("DEN 91 / PHX 90", awaitText(test, widget, R.id.widget_score, "DEN 91 / PHX 90"));
        } finally {
            test.runOnMainSync(host::stopListening);
            host.deleteAppWidgetId(id);
            prefs.edit().putStringSet("teams", favorites).commit();
            GameWidget.clear(context);
        }
    }

    private String awaitText(Instrumentation test, AppWidgetHostView widget, int viewId, String expected) {
        AtomicReference<String> text = new AtomicReference<>("");
        long until = SystemClock.elapsedRealtime() + 5_000;
        do {
            test.runOnMainSync(() -> {
                TextView view = widget.findViewById(viewId);
                if (view != null) text.set(view.getText().toString());
            });
            if (text.get().contains(expected)) break;
            SystemClock.sleep(100);
        } while (SystemClock.elapsedRealtime() < until);
        return text.get();
    }
}
