// Copies the web app into www/ for the native shells, with the native glue added.
const fs = require('fs'), path = require('path'), esbuild = require('esbuild');
const root = path.join(__dirname, '..', '..'), www = path.join(__dirname, '..', 'www');
const version = require(path.join(root, 'package.json')).version;
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
// Stops the build if the web app changes under one of these edits.
const once = (from, to) => { if (html.split(from).length !== 2) throw new Error('expected exactly one: ' + from); html = html.replace(from, () => to); };
once('<script id="core">', '<script src="native.js"></script>\n<script id="core">');
// The app's inner address means nothing on another phone, so invites send the code instead of a link.
once("link = /^https?:$/.test(location.protocol) ? location.origin", "link = false ? location.origin");
once('Open this link on your phone and tap Join:', "In the app, go to More → Share with partner → I have an invite, and paste this code:");
// The files ship inside the app, so the offline cache is not needed and could serve an old version after an update.
once("if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol))", 'if (false)');
// Notifications (src/notify.js, Android): told after every redraw and every change made on this phone; adds its own settings.
once("' : '<span class=\"ic\">' + icon(n) + '</span>') + '<span>' + lab + '</span></button>';\n    }).join('') + '</div>';\n", "' : '<span class=\"ic\">' + icon(n) + '</span>') + '<span>' + lab + '</span></button>';\n    }).join('') + '</div>';\n    if (window.BCNotify) BCNotify.drawn({ state: state, C: C, forecast: fcData, now: now, sync: Sync.config(), status: Sync.status(), draw: render });\n");
once('persist(); render(); Sync.mark(dirty);', 'if (window.BCNotify && dirty.length) BCNotify.changed(); persist(); render(); Sync.mark(dirty);');
once("'<section class=\"sec\" id=\"units\">", "(window.BCNotify ? BCNotify.settings(seg) : '') + '<section class=\"sec\" id=\"units\">");
fs.rmSync(www, { recursive: true, force: true }); fs.mkdirSync(www, { recursive: true });
fs.writeFileSync(path.join(www, 'index.html'), html);
for (const f of ['kkm-immunisation-schedule.webp', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png']) fs.copyFileSync(path.join(root, f), path.join(www, f));
esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', 'src', 'native.js')], bundle: true, minify: true, format: 'iife', target: ['safari15', 'chrome90'], outfile: path.join(www, 'native.js') });
// Same version on every platform: 1.21.3 is build 12103.
const [a, b, c] = version.split('.').map(Number), code = a * 10000 + b * 100 + c;
const set = (file, pairs) => { const p = path.join(__dirname, '..', file); if (!fs.existsSync(p)) return; let s = fs.readFileSync(p, 'utf8'); for (const [re, to] of pairs) { if (!re.test(s)) throw new Error('no ' + re + ' in ' + file); s = s.replace(re, to); } fs.writeFileSync(p, s); };
set('android/app/build.gradle', [[/versionCode \d+/, 'versionCode ' + code], [/versionName "[^"]*"/, `versionName "${version}"`]]);
set('ios/App/App.xcodeproj/project.pbxproj', [[/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${code};`], [/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`]]);
console.log('www ready, version', version, 'build', code);
