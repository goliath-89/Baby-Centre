# Opens the app on an iPhone simulator, checks it is still running, and saves a picture of the screen.
set -e
ID=com.babycentre.preview
UDID=$(xcrun simctl list devices available -j | python3 -c "import json,sys; print([d['udid'] for v in json.load(sys.stdin)['devices'].values() for d in v if d['name'].startswith('iPhone')][-1])")
xcrun simctl boot "$UDID"
xcrun simctl bootstatus "$UDID" -b
xcrun simctl install "$UDID" build/Build/Products/Debug-iphonesimulator/App.app
xcrun simctl launch "$UDID" $ID
sleep 20
xcrun simctl io "$UDID" screenshot screen-ios.png
xcrun simctl spawn "$UDID" launchctl list | grep -q "$ID" || { echo "::error title=iOS::The app stopped after opening"; exit 1; }
echo "::notice title=iOS::App opened and stayed running on the simulator"
