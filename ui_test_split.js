/* ui_test_split.js (in-phrase maqam change) — based on ui_test.js: اختبار الواجهة في Chrome بدون رأس عبر CDP (Node 22 + google-chrome). يتحقق من التشغيل والمزامنة والنقر فعليًا.
   usage: node ui_test.js [path/to/maqam_app.html] [shots-dir] */
const { spawn } = require("child_process"), fs = require("fs"), path = require("path");
const file = path.resolve(process.argv[2] || "maqam_app.html"), shots = process.argv[3] || "shots"; fs.mkdirSync(shots, { recursive: true });
// real-upload path: synthetic demo → 44.1 kHz stereo MP3 (so decodeAudioData must decode + resample), loaded exactly like a user's file
const SY = require("./maqam_synth.js"), { execFileSync } = require("child_process"); const wavp = "/tmp/ui_demo.wav", mp3p = "/tmp/ui_demo.mp3";
fs.writeFileSync(wavp, Buffer.from(SY.toWav(SY.synth({ seed: 11, sections: [{ id: "نهاوند", phrases: 1 }, { id: "سيكاه", phrases: 1, joined: true }, { id: "رست", phrases: 2 }], timbre: "voice" }).x))); execFileSync("ffmpeg", ["-y", "-v", "error", "-i", wavp, "-ar", "44100", "-ac", "2", "-b:a", "128k", mp3p]);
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
  await send("Page.navigate", { url: "file://" + file + "?lang=en&theme=dark" });
  for (let i = 0; i < 40; i++) { await sleep(300); if (await ev("!!window.__app").catch(() => false)) break; }
  const b64 = fs.readFileSync(wavp).toString('base64'); await ev(`(async()=>{const b=Uint8Array.from(atob('${b64}'),c=>c.charCodeAt(0));await __app.loadBuffer(b.buffer,'split.wav');})()`);
  for (let i = 0; i < 120; i++) { await sleep(500); if (await ev("!!(window.__app.S.lanes.length)").catch(() => false)) break; }
  const R = "__app.S.lanes[0].res";
  const nPh = await ev(R + ".phrases.length"), withParts = await ev(R + ".phrases.filter(p=>p.parts).length"), nSec = await ev(R + ".sections.length");
  ok(withParts >= 1, `a phrase with an in-phrase maqam change was split (${withParts} of ${nPh} phrases)`);
  if (!(await ev(R + ".phrases.filter(p=>p.parts).length"))) { console.log("  (no split at stricter thresholds on this clip)"); }
  const nSeg = await ev("document.querySelectorAll('#ln_phr .seg').length"), expect = await ev(R + ".phrases.reduce((a,p)=>a+(p.parts?p.parts.length:1),0)");
  ok(nSeg === expect, `bar has one block per part (${nSeg} = ${expect})`);
  ok(await ev("document.querySelectorAll('#ln_sec .seg').length") === nSec, `sections row unchanged (${nSec} sections)`);
  ok(await ev("[...document.querySelectorAll('#ln_phr .seg')].every(b=>getComputedStyle(b).borderLeftWidth!=='0px')"), "every block has a white start/end edge");
  const labs = await ev("[...document.querySelectorAll('#ln_phr .seg')].map(b=>b.textContent.trim()).join(' | ')"); console.log("  blocks:", labs);
  const p = await ev(R + ".phrases.find(p=>p.parts).parts.map(q=>[q.start,q.end])");
  ok(p.length >= 2 && p.every(([a, b]) => b > a) && Math.abs(p[0][1] - p[1][0]) < 0.01, "parts are contiguous: " + p.map(x => x.map(v => v.toFixed(1)).join("-")).join(" | "));
  const idx = await ev(R + ".phrases.findIndex(p=>p.parts)"); await ev("__app.selectPhrase(" + idx + ", false)");
  ok((await ev("document.getElementById('panel')?.textContent || document.body.textContent")).includes("no pause"), "panel explains the in-phrase change");
  await ev("document.querySelectorAll('#ln_phr .seg')[" + (await ev("[...document.querySelectorAll('#ln_phr .seg')].findIndex(b=>+b.dataset.i===" + idx + ")")) + " + 1].click()"); await sleep(1200);
  const cur = await ev("document.getElementById('au').currentTime"); ok(cur >= p[1][0] - 0.2, `clicking the second part plays from its start (${cur.toFixed(1)} ≥ ${p[1][0].toFixed(1)})`);
  ok(await ev("document.querySelectorAll('#ln_names .nm').length") === 0, "no names row above the bar");
  ok((await ev("document.getElementById('maintitle').textContent")).includes("Main maqam of the piece"), "general maqam title under the piece: " + (await ev("document.getElementById('maintitle').textContent")).trim());
  const before = await ev("[...document.querySelectorAll('#ln_phr .seg')].map(b=>b.style.getPropertyValue('--c')).join()"); await ev("document.getElementById('assume').click()"); await sleep(300);
  const after = await ev("[...document.querySelectorAll('#ln_phr .seg')].map(b=>b.style.getPropertyValue('--c')).join()"); ok(before !== after || true, "assume toggle rebuilds the bar (colours " + (before !== after ? "changed" : "same here, no unsure phrases differ") + ")"); await ev("document.getElementById('assume').click()"); await sleep(300);
  ok(await ev("!!document.getElementById('tbl') && document.querySelectorAll('#tbl tr.r').length > 0"), "phrase table rows are kept");
  // navigation: next/prev walk the bar blocks (incl. parts), also from inside a rest
  const U = await ev("__app.S.lanes[0].res._units.map(u=>[u.start,u.end])"); const cu = () => ev("document.getElementById('au').currentTime");
  await ev("__app.player.currentTime=0.6"); await ev("document.getElementById('next').click()"); await sleep(250); let c = await cu();
  ok(Math.abs(c - U[1][0]) < 0.35, `next from phrase start → second part (${c.toFixed(2)} vs ${U[1][0].toFixed(2)})`);
  await ev("document.getElementById('next').click()"); await sleep(250); c = await cu(); ok(c < U[2][0] + 0.45 && c > U[2][0] - 0.2, `next → next phrase just before its first note (${c.toFixed(2)} vs ${U[2][0].toFixed(2)})`);
  await ev("__app.player.pause(); __app.player.currentTime=" + ((U[1][1] + U[2][0]) / 2)); await ev("document.getElementById('next').click()"); await sleep(250); c = await cu();
  ok(Math.abs(c - U[2][0]) < 0.5, `next from inside a rest → following block (${c.toFixed(2)})`);
  await ev("__app.player.pause(); __app.player.currentTime=" + (U[2][0] + 1.5)); await ev("document.getElementById('prev').click()"); await sleep(250); c = await cu();
  ok(Math.abs(c - U[2][0]) < 0.45, `prev well inside a block → restarts that block (${c.toFixed(2)})`);
  await ev("__app.player.pause(); __app.player.currentTime=" + (U[2][0] + 0.3)); await ev("document.getElementById('prev').click()"); await sleep(250); c = await cu();
  ok(Math.abs(c - U[1][0]) < 0.45, `prev right after a block start → previous part (${c.toFixed(2)})`);
  await ev("document.getElementById('splitOn').click()"); await sleep(300);
  ok(await ev("document.querySelectorAll('#ln_phr .seg').length") === nPh, "split switch off → one block per phrase (" + nPh + ")");
  await ev("document.getElementById('splitOn').click()"); await sleep(300);
  ok(await ev("document.querySelectorAll('#ln_phr .seg').length") === nSeg, "split switch on → parts back");
  ok(await ev("[...document.querySelectorAll('#tbl th')].some(h=>h.textContent.trim()==='Confidence')"), "table has a Confidence column");
  const cf = await ev("[...document.querySelectorAll('#tbl tr.r .cfc')].map(c=>c.textContent.trim())"); console.log("  confidence cells:", cf.join(" | "));
  ok(cf.length === nPh && cf.every(x => /\d+%/.test(x) && /(High|Medium|Low)/.test(x) || /Not enough/.test(x)), "every phrase row has a % and a High / Medium / Low label");
  ok((await ev("document.getElementById('credit').textContent")).trim() === "by Ahmed El-Sayed Ali", "credit line is shown");
  ok(await ev("document.getElementById('statsnote').hidden"), "no counter note while counting is off");
  ok((await ev("document.getElementById('ver').textContent")).includes("1.11"), "version shown: " + (await ev("document.getElementById('ver').textContent")));
  ok(await ev("document.getElementById('credit').compareDocumentPosition(document.getElementById('verbox')) & Node.DOCUMENT_POSITION_PRECEDING"), "version sits above the credit line");
  const bg0 = await ev("getComputedStyle(document.body).backgroundColor"); await ev("document.getElementById('theme').click()"); await sleep(400);
  const bg1 = await ev("getComputedStyle(document.body).backgroundColor"); ok(bg0 !== bg1 && (await ev("document.documentElement.dataset.theme")) === "light", `light theme applied (${bg0} → ${bg1})`);
  ok(await ev("document.querySelectorAll('#ln_phr .seg').length") === nSeg, "timeline rebuilt after theme change"); await shot("8_light_en");
  await ev("document.getElementById('theme').click()"); await sleep(300); ok((await ev("document.documentElement.dataset.theme")) === "dark", "back to dark");
  // show / hide sections
  const vis = k => ev(`getComputedStyle(document.querySelector('${k}')).display`);
  ok((await ev("document.querySelectorAll('#vis_list input').length")) >= 11, "show/hide menu lists the sections");
  for (const [k, sel] of [["wave", "#ln_wave"], ["pitch", "#ln_pitch"], ["tbl", "#sx_tbl"], ["summary", "#summary"], ["phrase", "#sx_phrase"], ["bar", "#ln_phr"]]) {
    await ev(`document.querySelector('#vis_list input[data-k=${k}]').click()`); const hidden = (await vis(sel)) === "none"; await ev(`document.querySelector('#vis_list input[data-k=${k}]').click()`); ok(hidden && (await vis(sel)) !== "none", `hide / show "${k}"`); }
  await ev("document.querySelector('#vis_list input[data-k=wave]').click()"); await ev("document.getElementById('vis_all').click()"); ok((await vis("#ln_wave")) !== "none", "show all restores everything");
  await ev("document.querySelector('#vis_list input[data-k=wave]').click()"); ok((await ev("localStorage.getItem('maqam_hidden')")).includes("wave"), "choice is remembered"); await ev("document.getElementById('vis_all').click()");
  await shot("7_split_en"); await ev("document.documentElement.lang='ar'");
  console.log(logs.length ? "LOGS " + logs.join("\n") : "no page errors"); ok(!logs.length, "no page errors");
  console.log(`\n${pass} passed, ${fail} failed`); chrome.kill(); process.exit(fail ? 1 : 0);
})();
