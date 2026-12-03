/* ui_test.js — اختبار الواجهة في Chrome بدون رأس عبر CDP (Node 22 + google-chrome). يتحقق من التشغيل والمزامنة والنقر فعليًا.
   usage: node ui_test.js [path/to/maqam_app.html] [shots-dir] */
const { spawn } = require("child_process"), fs = require("fs"), path = require("path");
const file = path.resolve(process.argv[2] || "maqam_app.html"), shots = process.argv[3] || "shots"; fs.mkdirSync(shots, { recursive: true });
// real-upload path: synthetic demo → 44.1 kHz stereo MP3 (so decodeAudioData must decode + resample), loaded exactly like a user's file
const SY = require("./maqam_synth.js"), { execFileSync } = require("child_process"); const wavp = "/tmp/ui_demo.wav", mp3p = "/tmp/ui_demo.mp3";
fs.writeFileSync(wavp, Buffer.from(SY.toWav(SY.synth(SY.presets.modulation(7)).x))); execFileSync("ffmpeg", ["-y", "-v", "error", "-i", wavp, "-ar", "44100", "-ac", "2", "-b:a", "128k", mp3p]);
const PORT = 9333, sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn("google-chrome", ["--headless=new", `--remote-debugging-port=${PORT}`, "--no-sandbox", "--disable-gpu", "--autoplay-policy=no-user-gesture-required", "--allow-file-access-from-files", "--user-data-dir=/tmp/chr_ui_test", "--window-size=1300,1500", "about:blank"], { stdio: "ignore" });
let ws, id = 0; const pend = new Map(), logs = [];
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
let pass = 0, fail = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); c ? pass++ : fail++; };
const shot = async n => { const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(shots, n + ".png"), Buffer.from(r.result.data, "base64")); };
(async () => {
  let targets; for (let i = 0; i < 40; i++) { try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (targets.length) break; } catch (e) {} await sleep(250); }
  ws = new WebSocket(targets.find(t => t.type === "page").webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } else if (d.method === "Runtime.exceptionThrown") logs.push("EXC " + JSON.stringify(d.params.exceptionDetails).slice(0, 300)); else if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") logs.push("ERR " + JSON.stringify(d.params.args.map(a => a.value || a.description)).slice(0, 300)); };
  await send("Runtime.enable"); await send("Page.enable"); await send("Emulation.setDeviceMetricsOverride", { width: 1300, height: 1500, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "file://" + file + "?demo=1&lang=en" });
  for (let i = 0; i < 120; i++) { await sleep(500); if (await ev("!!(window.__app && window.__app.S.lanes.length)").catch(() => false)) break; }
  const nPh = await ev("__app.S.lanes[0].res.phrases.length"), nSec = await ev("__app.S.lanes[0].res.sections.length");
  ok(nPh >= 10, `analysis finished: ${nPh} phrases, ${nSec} sections`);
  ok(await ev("document.querySelectorAll('#ln_phr .seg').length") === nPh, "one DOM segment per phrase on the phrase lane");
  ok(await ev("document.querySelectorAll('#ln_sec .seg').length") === nSec, "one DOM segment per section on the section lane");
  ok(await ev("!!document.querySelector('#ln_truth .seg')"), "truth lane is shown in demo mode");
  ok(await ev("document.querySelector('#ln_wave canvas').width > 500"), "waveform canvas exists");
  ok(await ev("(()=>{const c=document.querySelector('#ln_wave canvas').getContext('2d');const d=c.getImageData(0,0,c.canvas.width,c.canvas.height).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i+2]>150)n++;return n})()") > 500, "waveform actually has drawn pixels");
  console.log("  labels:", await ev("[...document.querySelectorAll('#ln_phr .seg')].slice(0,6).map(b=>b.textContent.trim()).join(' | ')"));
  await shot("1_en_overview");
  // click phrase 5 → jumps there and plays
  const t5 = await ev("__app.S.lanes[0].res.phrases[4].start");
  await ev("document.querySelectorAll('#ln_phr .seg')[4].click()"); await sleep(1800);
  const cur = await ev("document.getElementById('au').currentTime"), paused = await ev("document.getElementById('au').paused");
  ok(!paused && cur >= t5 - 0.2 && cur < t5 + 4, `click phrase 5 → playback jumped to ${t5.toFixed(2)}s and is playing (currentTime=${cur.toFixed(2)})`);
  const headPx = await ev("parseFloat(document.getElementById('head').style.left)"), pps = await ev("__app.S.pps");
  ok(Math.abs(headPx - cur * pps) < 30, `playhead position matches playback time (${headPx.toFixed(0)}px vs ${(cur * pps).toFixed(0)}px)`);
  const act = await ev("[...document.querySelectorAll('#ln_phr .seg')].findIndex(b=>b.classList.contains('act'))");
  ok(act === 4, `active-phrase highlight = phrase 5 while playing there (got ${act + 1})`);
  console.log("  now-strip:", (await ev("document.getElementById('now').textContent")).trim());
  // advance through a phrase boundary: highlight must move to the next phrase
  const e5 = await ev("__app.S.lanes[0].res.phrases[4].end"), s6 = await ev("__app.S.lanes[0].res.phrases[5].start");
  await ev(`(()=>{document.getElementById('au').currentTime=${s6 + 0.3};})()`); await sleep(500);
  ok(await ev("[...document.querySelectorAll('#ln_phr .seg')].findIndex(b=>b.classList.contains('act'))") === 5, "seeking past a boundary moves the highlight to phrase 6");
  // play-phrase button auto-stops at the phrase end
  await ev("document.querySelectorAll('#ln_phr .seg')[2].click()"); await sleep(300);
  const p3 = await ev("__app.S.lanes[0].res.phrases[2]"); await ev("document.getElementById('pp').click()"); await sleep(600);
  ok(!(await ev("document.getElementById('au').paused")), "Play-phrase starts playback");
  await sleep((p3.end - p3.start) * 1000 + 1500);
  const c3 = await ev("document.getElementById('au').currentTime");
  ok(await ev("document.getElementById('au').paused") && c3 < p3.end + 0.6, `Play-phrase stops at the phrase end (stopped at ${c3.toFixed(2)}s, end ${p3.end.toFixed(2)}s)`);
  // loop
  await ev("document.getElementById('pl').click()"); await sleep((p3.end - p3.start) * 1000 + 2500);
  const c3b = await ev("document.getElementById('au').currentTime"), pl = await ev("!document.getElementById('au').paused");
  ok(pl && c3b >= p3.start - 0.4 && c3b <= p3.end + 0.4, `Loop keeps playback inside the phrase (t=${c3b.toFixed(2)}, phrase ${p3.start.toFixed(2)}–${p3.end.toFixed(2)})`);
  await ev("document.getElementById('au').pause(); document.getElementById('loop').click()");
  // click on the waveform seeks
  await ev("(()=>{const c=document.querySelector('#ln_wave canvas');const r=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent('click',{clientX:r.left+r.width*0.5,clientY:r.top+10,bubbles:true}));})()"); await sleep(400);
  const dur = await ev("__app.S.lanes[0].res.dur"), cw = await ev("document.getElementById('au').currentTime");
  ok(Math.abs(cw - dur * 0.5) < 1.5, `click on waveform seeks to the clicked time (${cw.toFixed(1)}s vs ${(dur * .5).toFixed(1)}s)`);
  // zoom
  const w0 = await ev("document.getElementById('inner').offsetWidth"); await ev("document.getElementById('zin').click()"); await sleep(200);
  ok(await ev("document.getElementById('inner').offsetWidth") > w0 * 1.2, "zoom + widens the timeline");
  await shot("2_en_zoomed");
  // panel content
  await ev("__app.selectPhrase(6,false)"); await sleep(200);
  ok((await ev("document.getElementById('panel').textContent")).length > 150, "phrase panel is populated");
  await shot("3_en_panel");
  // language toggle → Arabic, RTL
  await ev("document.getElementById('lang').click()"); await sleep(400);
  ok(await ev("document.documentElement.dir") === "rtl" && (await ev("document.getElementById('ttl').textContent")).includes("المقامات"), "language toggle switches to Arabic / RTL");
  ok(await ev("document.getElementById('scroller').parentElement.dir || getComputedStyle(document.querySelector('.tlw')).direction") === "ltr", "timeline stays left-to-right in Arabic");
  console.log("  AR labels:", await ev("[...document.querySelectorAll('#ln_sec .seg')].map(b=>b.textContent.trim()).join(' | ')"));
  await shot("4_ar_overview");
  // ---- real file upload path (MP3, 44.1 kHz stereo) ----
  const b64 = fs.readFileSync(mp3p).toString("base64");
  await ev(`(async()=>{const bin=atob("${b64}");const u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);await __app.loadBuffer(u.buffer,'upload.mp3');})()`);
  const up = await ev("({n:__app.S.lanes[0].res.phrases.length,secs:__app.S.lanes[0].res.sections.map(s=>__app.E.nameOf(__app.E.TPL[s.ti],s.tb,'en')+' '+s.role),truth:!!__app.S.truth,src:document.getElementById('au').src.slice(0,5),main:__app.E.nameOf(__app.E.TPL[__app.S.lanes[0].res.main.ti],__app.S.lanes[0].res.main.tb,'en')})");
  console.log("  uploaded MP3 →", JSON.stringify(up));
  ok(up.n >= 10 && up.secs.length === 4 && up.main === "Rast" && !up.truth && up.src === "blob:", "uploaded MP3 (44.1k stereo) decodes, analyses (4 sections, main Rast) and has no demo-truth lane");
  await ev("document.getElementById('au').play()"); await sleep(1200); ok(await ev("document.getElementById('au').currentTime") > 0.5, "uploaded file plays in the audio element");
  await ev("document.getElementById('au').pause()"); await shot("5_upload_mp3");
  ok(logs.length === 0, "no console errors / exceptions" + (logs.length ? ": " + logs.join(" // ") : ""));
  console.log(`\n${pass} passed, ${fail} failed`); chrome.kill(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error("TEST ERROR", e); chrome.kill(); process.exit(2); });
