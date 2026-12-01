package com.fullcourt.nba;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;

final class LiveNbaFeed {
    private static final String BASE = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/";
    private static final TimeZone NBA_ZONE = TimeZone.getTimeZone("America/New_York");

    static final class Game {
        final String id, state, clock, awayCode, homeCode, awayName, homeName, date;
        final int period, awayScore, homeScore;
        final double seconds;

        Game(JSONObject event, JSONObject away, JSONObject home, JSONObject status) {
            id = event.optString("id");
            date = event.optString("date");
            state = status.optJSONObject("type").optString("state");
            clock = status.optString("displayClock");
            seconds = status.optDouble("clock");
            period = status.optInt("period");
            awayCode = away.optJSONObject("team").optString("abbreviation");
            homeCode = home.optJSONObject("team").optString("abbreviation");
            awayName = away.optJSONObject("team").optString("displayName");
            homeName = home.optJSONObject("team").optString("displayName");
            awayScore = away.optInt("score", -1);
            homeScore = home.optInt("score", -1);
        }

        boolean live() { return "in".equals(state); }
        boolean tipOff() { return live() && period == 1 && seconds > 600; }
        boolean closeGame() {
            return live() && period >= 4 && seconds > 0 && seconds <= 300 &&
                awayScore >= 0 && homeScore >= 0 && Math.abs(awayScore - homeScore) <= 5;
        }
        String gameClock() {
            return (period <= 4 ? "Q" + period : period == 5 ? "OT" : (period - 4) + "OT") + " · " + clock;
        }
        String scoreline() {
            return awayCode + " " + (awayScore < 0 ? "–" : awayScore) + "   /   "
                + homeCode + " " + (homeScore < 0 ? "–" : homeScore);
        }
    }

    private static JSONObject fetch(String endpoint) throws IOException, JSONException {
        HttpURLConnection connection = (HttpURLConnection) new URL(BASE + endpoint).openConnection();
        connection.setConnectTimeout(7_000);
        connection.setReadTimeout(7_000);
        connection.setRequestProperty("Accept", "application/json");
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8))) {
            StringBuilder body = new StringBuilder();
            char[] buffer = new char[4096];
            int count;
            while ((count = reader.read(buffer)) != -1) body.append(buffer, 0, count);
            return new JSONObject(body.toString());
        } finally {
            connection.disconnect();
        }
    }

    static List<Game> favoriteGames(Set<String> teams) throws IOException, JSONException {
        Calendar date = Calendar.getInstance(NBA_ZONE);
        SimpleDateFormat format = new SimpleDateFormat("yyyyMMdd", Locale.US);
        format.setTimeZone(NBA_ZONE);
        int days = date.get(Calendar.HOUR_OF_DAY) < 5 ? 2 : 1;
        List<Game> games = new ArrayList<>();
        for (int i = 0; i < days; i++, date.add(Calendar.DATE, -1)) {
            JSONArray events = fetch("scoreboard?dates=" + format.format(date.getTime())).getJSONArray("events");
            for (int index = 0; index < events.length(); index++) {
                JSONObject event = events.getJSONObject(index);
                JSONArray competitions = event.optJSONArray("competitions");
                JSONObject competition = competitions == null ? null : competitions.optJSONObject(0);
                JSONObject status = event.optJSONObject("status");
                if (competition == null || status == null || status.optJSONObject("type") == null) continue;
                JSONArray competitors = competition.optJSONArray("competitors");
                if (competitors == null) continue;
                JSONObject away = null, home = null;
                boolean favorite = false;
                for (int j = 0; j < competitors.length(); j++) {
                    JSONObject competitor = competitors.optJSONObject(j);
                    if (competitor == null || competitor.optJSONObject("team") == null) continue;
                    if (teams.contains(competitor.optJSONObject("team").optString("id"))) favorite = true;
                    if ("away".equals(competitor.optString("homeAway"))) away = competitor;
                    if ("home".equals(competitor.optString("homeAway"))) home = competitor;
                }
                if (favorite && away != null && home != null && event.optString("id").matches("[0-9]+")) {
                    games.add(new Game(event, away, home, status));
                }
            }
        }
        return games;
    }

    static String leaders(String gameId) throws IOException, JSONException {
        JSONObject summary = fetch("summary?event=" + gameId);
        JSONArray teams = summary.optJSONArray("leaders");
        if (teams == null) return "";
        String[] names = { "points", "rebounds", "assists" };
        String[] labels = { "PTS", "REB", "AST" };
        int[] best = { -1, -1, -1 };
        String[] athletes = new String[names.length];
        for (int i = 0; i < teams.length(); i++) {
            JSONArray stats = teams.getJSONObject(i).optJSONArray("leaders");
            if (stats == null) continue;
            for (int j = 0; j < stats.length(); j++) {
                JSONObject stat = stats.getJSONObject(j);
                JSONArray entries = stat.optJSONArray("leaders");
                JSONObject entry = entries == null ? null : entries.optJSONObject(0);
                JSONObject athlete = entry == null ? null : entry.optJSONObject("athlete");
                if (athlete == null) continue;
                int value = entry.optInt("displayValue", -1);
                for (int k = 0; k < names.length; k++) {
                    if (names[k].equals(stat.optString("name")) && value > best[k]) {
                        best[k] = value;
                        athletes[k] = athlete.optString("shortName", athlete.optString("displayName"));
                    }
                }
            }
        }
        StringBuilder text = new StringBuilder();
        for (int i = 0; i < names.length; i++) {
            if (best[i] < 0) continue;
            if (text.length() > 0) text.append('\n');
            text.append(labels[i]).append("   ").append(athletes[i]).append("  ").append(best[i]);
        }
        return text.toString();
    }
}
