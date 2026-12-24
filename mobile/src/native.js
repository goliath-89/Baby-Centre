// Runs before the app inside the iOS and Android shells. It supplies what a browser gives the web app and a
// native web view does not: saving files, the share sheet and the Android back button. ../index.html is not changed.
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Share } from '@capacitor/share';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { startNotify } from './notify.js';

if (Capacitor.isNativePlatform()) {
  if (Capacitor.getPlatform() === 'android') startNotify();
  const base64 = blob => new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => no(r.error); r.readAsDataURL(blob);
  });

  // Excel, backups and calendar files: write the file, then let the parent choose where it goes.
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!this.download || !/^blob:/.test(this.href)) return click.call(this);
    const name = this.download.replace(/[\\/:*?"<>|]/g, '-');
    fetch(this.href).then(r => r.blob()).then(base64)
      .then(data => Filesystem.writeFile({ path: name, data, directory: Directory.Cache }))
      .then(f => Share.share({ title: name, files: [f.uri] }))
      .catch(e => { if (!/cancel/i.test(String(e && e.message))) window.alert('The file could not be saved. Please try again.'); });
  };

  const share = d => Share.share({ title: d.title, text: [d.text, d.url].filter(Boolean).join('\n\n') });
  Object.defineProperty(navigator, 'share', { configurable: true, value: share });

  // Android back: close what is open, then step back a page, then Home, then leave the app.
  App.addListener('backButton', () => {
    const photo = document.getElementById('pview'), press = s => { const b = document.querySelector(s); if (b) b.click(); return !!b; };
    if (photo && !photo.hidden) return void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    if (press('.sheet .sheethead .x')) return;
    if (press('#top .back')) return;
    if (!document.getElementById('top-age') && press('#nav [data-action="nav:home"]')) return;
    App.minimizeApp();
  });
}
