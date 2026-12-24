package com.babycentre.preview;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** The feed reminder's alarm, and the moments when Android has forgotten what was showing (restart, app update). */
public class NotifyReceiver extends BroadcastReceiver {
    static final String REMIND = "com.babycentre.REMIND";

    @Override
    public void onReceive(Context c, Intent i) {
        if (REMIND.equals(i.getAction())) Notifier.feedDue(c);
        else Notifier.refresh(c);
    }
}
