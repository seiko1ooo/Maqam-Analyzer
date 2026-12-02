# Maqam Studio (static site)

Single static page, no server code. Microphone recording needs https, which GitHub Pages provides.

Deploy:
1. New GitHub repository (public, or private on a paid plan), upload every file in this folder to the repository root (`index.html` must be at the root).
2. Settings → Pages → Source: "Deploy from a branch", Branch: `main`, folder `/ (root)` → Save.
3. After a minute the page is at `https://<user>.github.io/<repo>/`. Open it on the phone, tap "Record with microphone", allow the microphone.
4. Optional: in Chrome (Android) menu → "Add to Home screen / Install app"; Safari (iPhone) Share → "Add to Home Screen". It then opens like an app and works offline after the first visit.

Notes: allow the mic once per site; on iPhone use Safari (other iOS browsers can lack recording). Do not open the page inside another app's in-app browser (Telegram, Instagram, etc.): they often block the microphone — use "Open in browser".
