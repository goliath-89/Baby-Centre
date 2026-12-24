package com.babycentre.preview;

import android.annotation.SuppressLint;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.text.format.DateFormat;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.util.Date;
import java.util.Iterator;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Running timers, partner alerts and the feed reminder. The app hands over a small summary (see src/notify.js), which is
 * kept here so everything still works when the app is closed or the phone restarts.
 *
 * Saved: timers [{id,k,start,base,paused,side,mine}], lf (last milk feed), nx (next feed in the forecast), set {timers,
 * partner, feed, mins, lead}, me, room (address of the shared "live" record or ""), known {timer id: {k,start}}, seen, fired.
 */
final class Notifier {
    static final String TAG = "BabyNotify", TIMERS = "timers", PARTNER = "partner", FEED = "feed", LINK = "link";
    static final int ID_LINK = 1, ID_FEED = 2, ID_TIMER = 10;
    private static final String[] KINDS = { "feed", "sleep", "burp", "tummy" };
    private static final long MIN = 60000L;

    private Notifier() {}

    // ---- saved summary ----
    static synchronized JSONObject load(Context c) {
        try {
            return new JSONObject(c.getSharedPreferences("ntf", Context.MODE_PRIVATE).getString("s", "{}"));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    private static void save(Context c, JSONObject s) {
        c.getSharedPreferences("ntf", Context.MODE_PRIVATE).edit().putString("s", s.toString()).apply();
    }

    private static boolean on(JSONObject s, String k) {
        JSONObject set = s.optJSONObject("set");
        return set != null && set.optBoolean(k);
    }

    static String room(JSONObject s) {
        return on(s, "partner") ? s.optString("room", "") : "";
    }

    /** The app is open and something changed. */
    static synchronized void fromApp(Context c, JSONObject in) throws JSONException {
        JSONObject old = load(c), s = new JSONObject(in.toString());
        boolean same = room(s).equals(room(old)) && !room(s).isEmpty();
        s.put("fired", old.optLong("fired"));
        if (same) {
            s.put("seen", old.optLong("seen"));
            // Changes made on this phone are never news to it.
            if (in.optBoolean("local") && old.has("known")) s.put("known", ids(s.optJSONArray("timers")));
            else if (old.has("known")) s.put("known", old.get("known"));
        }
        save(c, s);
        refresh(c);
    }

    private static JSONObject ids(JSONArray timers) throws JSONException {
        JSONObject o = new JSONObject();
        for (int i = 0; timers != null && i < timers.length(); i++) {
            JSONObject t = timers.getJSONObject(i);
            o.put(t.getString("id"), new JSONObject().put("k", t.optString("k")).put("start", t.optLong("start")));
        }
        return o;
    }

    /** The other phone wrote its running timers to the shared record. */
    static synchronized void fromPartner(Context c, JSONObject m) throws JSONException {
        JSONObject s = load(c);
        if (room(s).isEmpty()) return;
        JSONObject known = s.optJSONObject("known");
        if (m == null || m.optString("by").equals(s.optString("me")) || m.optLong("u") <= s.optLong("seen")) {
            if (known == null) save(c, s.put("known", ids(m == null ? null : m.optJSONArray("timers"))));
            return;
        }
        JSONArray timers = m.optJSONArray("timers");
        if (timers == null) timers = new JSONArray();
        JSONObject now = ids(timers);
        long u = m.optLong("u");
        if (known != null && Math.abs(System.currentTimeMillis() - u) < 15 * MIN) {
            String who = m.optString("name", "").trim();
            if (who.isEmpty()) who = "Your partner";
            for (Iterator<String> it = now.keys(); it.hasNext(); ) {
                String id = it.next();
                if (!known.has(id)) alert(c, id, who + " started " + label(now.getJSONObject(id).optString("k")), "At " + clock(c, now.getJSONObject(id).optLong("start")), now.getJSONObject(id).optString("k"));
            }
            for (Iterator<String> it = known.keys(); it.hasNext(); ) {
                String id = it.next();
                if (now.has(id)) continue;
                JSONObject t = known.getJSONObject(id);
                alert(c, id, who + " stopped " + label(t.optString("k")), "Started " + clock(c, t.optLong("start")) + " · stopped " + clock(c, u), t.optString("k"));
            }
        }
        // Timers this phone started stay marked as its own.
        JSONArray had = s.optJSONArray("timers");
        for (int i = 0; i < timers.length(); i++) {
            JSONObject t = timers.getJSONObject(i).put("mine", false);
            for (int j = 0; had != null && j < had.length(); j++) if (had.getJSONObject(j).optString("id").equals(t.optString("id"))) t.put("mine", had.getJSONObject(j).optBoolean("mine"));
        }
        s.put("known", now).put("seen", u).put("timers", timers);
        if (m.optLong("lf") >= s.optLong("lf")) s.put("lf", m.optLong("lf")).put("nx", m.optLong("nx"));
        save(c, s);
        showTimers(c, s);
        remind(c, s);
    }

    /** Shows everything again from the saved summary: after a change, a restart of the phone or an app update. */
    static synchronized void refresh(Context c) {
        JSONObject s = load(c);
        channels(c);
        showTimers(c, s);
        remind(c, s);
        Intent i = new Intent(c, PartnerService.class);
        if (room(s).isEmpty() || !NotificationManagerCompat.from(c).areNotificationsEnabled()) {
            c.stopService(i);
            return;
        }
        try {
            ContextCompat.startForegroundService(c, i);
        } catch (RuntimeException e) {
            Log.w(TAG, "partner alerts start when the app is next opened", e);
        }
    }

    // ---- showing ----
    static void channels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(channel(TIMERS, "Running timers", NotificationManager.IMPORTANCE_LOW));
        nm.createNotificationChannel(channel(PARTNER, "Partner starts or stops a timer", NotificationManager.IMPORTANCE_DEFAULT));
        nm.createNotificationChannel(channel(FEED, "Feed reminders", NotificationManager.IMPORTANCE_HIGH));
        nm.createNotificationChannel(channel(LINK, "Connection for partner alerts", NotificationManager.IMPORTANCE_MIN));
    }

    private static NotificationChannel channel(String id, String name, int importance) {
        NotificationChannel ch = new NotificationChannel(id, name, importance);
        ch.setShowBadge(false);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        return ch;
    }

    static NotificationCompat.Builder builder(Context c, String channel, String kind) {
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new NotificationCompat.Builder(c, channel)
            .setSmallIcon("feed".equals(kind) ? R.drawable.ic_ntf_feed : "sleep".equals(kind) ? R.drawable.ic_ntf_sleep : R.drawable.ic_ntf_timer)
            .setColor("feed".equals(kind) ? 0xFFB35C00 : 0xFF3F46B8)
            .setContentIntent(open)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);
    }

    @SuppressLint("MissingPermission")
    private static void post(Context c, String tag, int id, Notification n) {
        NotificationManagerCompat nm = NotificationManagerCompat.from(c);
        if (nm.areNotificationsEnabled()) nm.notify(tag, id, n);
    }

    private static void showTimers(Context c, JSONObject s) {
        JSONArray timers = s.optJSONArray("timers");
        for (int k = 0; k < KINDS.length; k++) {
            JSONObject t = null;
            for (int i = 0; timers != null && i < timers.length(); i++) {
                JSONObject x = timers.optJSONObject(i);
                if (x != null && KINDS[k].equals(x.optString("k")) && (x.optBoolean("mine") || on(s, "partner"))) t = x;
            }
            if (t == null || !on(s, "timers")) {
                NotificationManagerCompat.from(c).cancel(null, ID_TIMER + k);
                continue;
            }
            boolean paused = t.optBoolean("pause");
            String title = title(t);
            NotificationCompat.Builder b = builder(c, TIMERS, KINDS[k])
                .setContentTitle(paused ? title + " · paused at " + span(t.optLong("paused")) : title)
                .setContentText("Started " + clock(c, t.optLong("start")))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
                // Android 16 and later: a live update, with the running time in the status bar
                .setRequestPromotedOngoing(true);
            if (paused) b.setShowWhen(false).setShortCriticalText("Paused");
            else b.setUsesChronometer(true).setShowWhen(true).setWhen(t.optLong("base"));
            post(c, null, ID_TIMER + k, b.build());
        }
    }

    private static String title(JSONObject t) {
        switch (t.optString("k")) {
            case "feed": return "Feeding on the " + ("R".equals(t.optString("side")) ? "right" : "left");
            case "sleep": return "Sleeping";
            case "burp": return "Burping";
            default: return "Tummy time";
        }
    }

    private static String label(String k) {
        switch (k) {
            case "feed": return "a feed";
            case "sleep": return "the sleep timer";
            case "burp": return "the burp timer";
            default: return "tummy time";
        }
    }

    private static void alert(Context c, String id, String title, String text, String kind) {
        post(c, id, 3, builder(c, PARTNER, kind).setContentTitle(title).setContentText(text).setAutoCancel(true).setTimeoutAfter(6 * 60 * MIN).build());
    }

    static String clock(Context c, long t) {
        return DateFormat.getTimeFormat(c).format(new Date(t));
    }

    private static String span(long ms) {
        long x = ms / 1000;
        return x / 60 + ":" + (x % 60 < 10 ? "0" : "") + x % 60;
    }

    // ---- feed reminder ----
    private static long due(JSONObject s) {
        JSONObject set = s.optJSONObject("set");
        if (set == null || !set.optBoolean("feed") || s.optLong("lf") <= 0) return 0;
        long mins = set.optLong("mins");
        return mins > 0 ? s.optLong("lf") + mins * MIN : s.optLong("nx");
    }

    private static void remind(Context c, JSONObject s) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent pi = PendingIntent.getBroadcast(c, 0, new Intent(c, NotifyReceiver.class).setAction(NotifyReceiver.REMIND), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        am.cancel(pi);
        if (s.optLong("fired") != s.optLong("lf")) NotificationManagerCompat.from(c).cancel(null, ID_FEED); // fed since the last reminder
        long now = System.currentTimeMillis(), at = due(s), when = at - (s.optJSONObject("set") == null ? 0 : s.optJSONObject("set").optLong("lead")) * MIN;
        if (at <= now) return;
        if (when <= now) {
            if (s.optLong("fired") == s.optLong("lf")) return; // already said so for this feed
            when = at;
        }
        if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pi);
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pi);
        Log.i(TAG, "feed reminder set for " + when);
    }

    static synchronized void feedDue(Context c) {
        JSONObject s = load(c);
        long at = due(s), lf = s.optLong("lf"), ago = Math.max(0, System.currentTimeMillis() - lf) / MIN;
        if (at <= 0) return;
        channels(c);
        post(c, null, ID_FEED, builder(c, FEED, "feed").setContentTitle("Next feed about " + clock(c, at)).setContentText("Last feed " + clock(c, lf) + ", " + (ago >= 60 ? ago / 60 + "h " : "") + ago % 60 + "m ago").setCategory(NotificationCompat.CATEGORY_REMINDER).setPriority(NotificationCompat.PRIORITY_HIGH).setAutoCancel(true).build());
        try {
            save(c, s.put("fired", lf));
        } catch (JSONException e) {
            Log.w(TAG, e);
        }
    }
}
