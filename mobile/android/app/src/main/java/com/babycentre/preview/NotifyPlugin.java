package com.babycentre.preview;

import android.Manifest;
import android.app.AlarmManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONException;

/** What src/notify.js can ask of Android. */
@CapacitorPlugin(name = "BabyNotify", permissions = @Permission(alias = "ntf", strings = { Manifest.permission.POST_NOTIFICATIONS }))
public class NotifyPlugin extends Plugin {

    @PluginMethod
    public void update(PluginCall call) {
        try {
            Notifier.fromApp(getContext(), call.getData());
            call.resolve();
        } catch (JSONException e) {
            call.reject("Bad notification data", e);
        }
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(now());
    }

    /** Asks once in the usual way; if Android will not ask again, opens the phone's settings for this app. */
    @PluginMethod
    public void allow(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("ntf") != PermissionState.GRANTED && getPermissionState("ntf") != PermissionState.DENIED) {
            requestPermissionForAlias("ntf", call, "allowed");
            return;
        }
        if (!enabled() && Boolean.TRUE.equals(call.getBoolean("settings", false))) {
            open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName())));
        }
        call.resolve(now());
    }

    @PermissionCallback
    private void allowed(PluginCall call) {
        Notifier.refresh(getContext());
        call.resolve(now());
    }

    @PluginMethod
    public void openExact(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 31) open(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getContext().getPackageName())));
        call.resolve();
    }

    @PluginMethod
    public void openBattery(PluginCall call) {
        open(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
        call.resolve();
    }

    private boolean enabled() {
        return NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
    }

    private JSObject now() {
        Context c = getContext();
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
        JSObject o = new JSObject();
        o.put("on", enabled());
        o.put("exact", Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms());
        o.put("battery", pm.isIgnoringBatteryOptimizations(c.getPackageName()));
        return o;
    }

    private void open(Intent i) {
        try {
            getActivity().startActivity(i);
        } catch (Exception e) {
            getActivity().startActivity(new Intent(Settings.ACTION_SETTINGS));
        }
    }
}
