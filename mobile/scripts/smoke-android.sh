# Installs and opens the app on the running emulator, then looks for the app's own words on the screen.
set -e
ID=com.babycentre.preview
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -W -n $ID/.MainActivity
for i in $(seq 1 20); do
  sleep 4
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true
  if adb shell cat /sdcard/ui.xml 2>/dev/null | grep -q "Sample baby"; then
    adb exec-out screencap -p > screen-android.png
    echo "::notice title=Android::Home screen shown on the emulator"
    exit 0
  fi
done
adb exec-out screencap -p > screen-android.png
adb logcat -d -t 200 | grep -iE "capacitor|chromium|AndroidRuntime" | tail -30 || true
echo "::error title=Android::The app did not reach the Home screen"
exit 1
