package com.babycentre.preview;

import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Keeps one quiet connection open to the small "live" record of the shared log, so this phone hears about the partner's
 * timers while the app is closed. No server of ours is involved. Runs only while sharing and the setting are both on.
 */
public class PartnerService extends Service {
    private final Object lock = new Object();
    private volatile boolean stopped;
    private volatile String room = "";
    private volatile HttpURLConnection conn;
    private Thread thread;
    private final ConnectivityManager.NetworkCallback net = new ConnectivityManager.NetworkCallback() {
        @Override
        public void onAvailable(Network n) {
            reconnect();
        }
    };

    @Override
    public IBinder onBind(Intent i) {
        return null;
    }

    @Override
    public int onStartCommand(Intent i, int flags, int id) {
        Notifier.channels(this);
        ServiceCompat.startForeground(this, Notifier.ID_LINK,
            Notifier.builder(this, Notifier.LINK, "").setContentTitle("Partner alerts are on").setContentText("Turn off in More → Settings → Notifications").setOngoing(true).setPriority(NotificationCompat.PRIORITY_MIN).setShowWhen(false).build(),
            Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0);
        String r = Notifier.room(Notifier.load(this));
        if (r.isEmpty()) {
            stopSelf();
            return START_NOT_STICKY;
        }
        boolean moved = !r.equals(room);
        room = r;
        if (thread == null) {
            thread = new Thread(this::listen, "partner-alerts");
            thread.start();
            getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(net);
        } else if (moved) {
            new Thread(this::reconnect).start();
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        stopped = true;
        if (thread != null) getSystemService(ConnectivityManager.class).unregisterNetworkCallback(net);
        new Thread(this::reconnect).start();
        super.onDestroy();
    }

    private void reconnect() {
        HttpURLConnection c = conn;
        if (c != null) c.disconnect();
        synchronized (lock) {
            lock.notifyAll();
        }
    }

    private void listen() {
        long wait = 5000;
        while (!stopped) {
            long began = System.currentTimeMillis();
            try {
                read(room);
            } catch (IOException | RuntimeException e) {
                Log.i(Notifier.TAG, "partner connection lost: " + e);
            } finally {
                HttpURLConnection c = conn;
                conn = null;
                if (c != null) c.disconnect();
            }
            if (stopped) return;
            wait = System.currentTimeMillis() - began > 60000 ? 5000 : Math.min(wait * 2, 300000);
            synchronized (lock) {
                try {
                    lock.wait(wait);
                } catch (InterruptedException e) {
                    return;
                }
            }
        }
    }

    // Firebase sends "event:" and "data:" lines, and a keep-alive every 30 seconds.
    private void read(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        conn = c;
        c.setRequestProperty("Accept", "text/event-stream");
        c.setConnectTimeout(15000);
        c.setReadTimeout(90000);
        if (c.getResponseCode() != 200) throw new IOException("answer " + c.getResponseCode());
        try (BufferedReader in = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
            String line, event = "";
            while (!stopped && (line = in.readLine()) != null) {
                if (line.startsWith("event:")) event = line.substring(6).trim();
                else if (line.startsWith("data:") && "put".equals(event)) {
                    try {
                        JSONObject d = new JSONObject(line.substring(5));
                        if ("/".equals(d.optString("path"))) Notifier.fromPartner(this, d.optJSONObject("data"));
                    } catch (JSONException e) {
                        Log.w(Notifier.TAG, e);
                    }
                } else if (line.startsWith("data:") && ("cancel".equals(event) || "auth_revoked".equals(event))) throw new IOException(event);
            }
        }
    }
}
