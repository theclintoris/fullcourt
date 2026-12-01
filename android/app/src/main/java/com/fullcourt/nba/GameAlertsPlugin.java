package com.fullcourt.nba;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

@CapacitorPlugin(name = "GameAlerts", permissions = {
    @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
})
public class GameAlertsPlugin extends Plugin {
    static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("game-alerts", Context.MODE_PRIVATE);
    }

    static Set<String> teams(Context context) {
        return preferences(context).getStringSet("teams", Collections.emptySet());
    }

    static boolean alertsEnabled(SharedPreferences preferences) {
        return preferences.getBoolean("tipOff", true) || preferences.getBoolean("closeGame", true);
    }

    @PluginMethod
    public void settings(PluginCall call) {
        SharedPreferences prefs = preferences(getContext());
        JSObject result = new JSObject();
        result.put("teams", new JSArray(teams(getContext())));
        result.put("tipOff", prefs.getBoolean("tipOff", true));
        result.put("closeGame", prefs.getBoolean("closeGame", true));
        result.put("allowed", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        call.resolve(result);
    }

    @PluginMethod
    public void save(PluginCall call) {
        Set<String> teams = new HashSet<>();
        JSArray selections = call.getArray("teams", new JSArray());
        for (int i = 0; i < selections.length(); i++) {
            String id = selections.optString(i);
            if (id.matches("[1-9]|[12][0-9]|30")) teams.add(id);
        }
        boolean tipOff = Boolean.TRUE.equals(call.getBoolean("tipOff", true));
        boolean closeGame = Boolean.TRUE.equals(call.getBoolean("closeGame", true));
        SharedPreferences prefs = preferences(getContext());
        boolean teamsChanged = !teams.equals(teams(getContext()));
        prefs.edit().putStringSet("teams", teams).putBoolean("tipOff", tipOff).putBoolean("closeGame", closeGame).apply();
        getActivity().runOnUiThread(() -> {
            GameUpdatesService.sync(getContext());
            if (teamsChanged) GameWidget.clear(getContext());
            PermissionState permission = getPermissionState("notifications");
            if (Build.VERSION.SDK_INT >= 33 && !teams.isEmpty() && (tipOff || closeGame)
                && (permission == PermissionState.PROMPT || permission == PermissionState.PROMPT_WITH_RATIONALE)) {
                requestPermissionForAlias("notifications", call, "permissionResult");
            } else {
                settings(call);
            }
        });
    }

    @PermissionCallback
    private void permissionResult(PluginCall call) {
        GameUpdatesService.sync(getContext());
        settings(call);
    }
}
