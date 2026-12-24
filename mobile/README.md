# Baby Centre for iOS and Android

Native shells around `../index.html`, built with Capacitor. The web app stays the single source: change it there, then run `npm run sync` here.

| Task | Command (in this folder) |
|---|---|
| Set up once | `npm ci` |
| Test the native layer in a browser | `npm test` |
| Build the Android preview | `npm run android:debug` (needs the Android SDK and Java 21) |
| Build iOS | GitHub → Actions → Mobile apps, or Xcode on a Mac |

`src/native.js` adds what a web view lacks: saving files, the share sheet and the Android back button. `scripts/build-web.js` copies the web app in and sets the version (1.21.3 becomes build 12103).

## Preview builds are not store builds
- `com.babycentre.preview` is a temporary app ID. Choose the final ID with the final name: it cannot change after the first store upload.
- `android/app/preview.keystore` is public on purpose, for test installs only. The store needs a private key that never enters this repository.
- The log lives on the phone. Sharing between native apps uses the user's own Firebase database; the hosted Claude page's shared log is not reachable from here.
- An app update comes from installing a new build. The in-app "reload" prompt cannot update it.
- Not built yet: push reminders, lock-screen timer, widgets, accounts, SQLite storage.
