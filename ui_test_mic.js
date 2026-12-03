/* ui_test_mic.js — headless Chrome with a FAKE microphone: record button → recording bar → stop → analysis; also cancel, too-short, denied-permission, non-https page and no-MediaRecorder messages.
   usage: node ui_test_mic.js [maqam_app.html] */
const { spawn } = require("child_process"), path = require("path");
const file = path.resolve(process.argv[2] || "maqam_app.html"), PORT = 9466, sleep = ms => new Promise(r => setTimeout(r, ms));
const ch = spawn("google-chrome", ["--headless=new", `--remote-debugging-port=${PORT}`, "--no-sandbox", "--disable-gpu", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--allow-file-access-from-files", "--user-data-dir=/tmp/chr_mic", "--window-size=1300,1500", "about:blank"], { stdio: "ignore" });
let ws, id = 0; const pend = new Map(), errs = [];
const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async e => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) return "EXC " + JSON.stringify(r.result.exceptionDetails).slice(0, 300); return r.result.result.value; };
const click = async sel => { const r = await ev(`(()=>{const b=document.querySelector('${sel}');b.scrollIntoView({block:'center'});const q=b.getBoundingClientRect();return [q.x+q.width/2,q.y+q.height/2]})()`); for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: r[0], y: r[1], button: "left", clickCount: 1 }); };
let pass = 0, fail = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); c ? pass++ : fail++; };
const load = async () => { await send("Page.navigate", { url: "file://" + file + "?lang=en" }); await sleep(1200); };
(async () => {
  let t; for (let i = 0; i < 40; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (t.length) break; } catch (e) {} await sleep(250); }
  ws = new WebSocket(t.find(x => x.type === "page").webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } else if (d.method === "Runtime.exceptionThrown") errs.push(JSON.stringify(d.params.exceptionDetails).slice(0, 200)); };
  await send("Runtime.enable"); await send("Page.enable"); await send("Emulation.setDeviceMetricsOverride", { width: 420, height: 900, deviceScaleFactor: 2, mobile: true });
  // 1) record 5 s then stop → file named recording-*, analysed
  await load(); ok(await ev("document.getElementById('rec').textContent.includes('Record')"), "record button is on the page");
  await click("#rec"); await sleep(1200);
  ok(await ev("!document.getElementById('recbar').hidden && document.getElementById('rec').disabled"), "recording bar appears while recording");
  await sleep(4200); console.log("  timer:", await ev("document.getElementById('rectime').textContent"));
  await click("#recstop"); for (let i = 0; i < 40; i++) { await sleep(500); if (await ev("!!__app.S.lanes.length || !!document.getElementById('err').textContent")) break; }
  const st = await ev("({name:__app.S.mixName,hasFile:!!__app.S.files.mix,size:__app.S.files.mix&&__app.S.files.mix.size,bar:document.getElementById('recbar').hidden,lanes:__app.S.lanes.length,err:document.getElementById('err').textContent,stream:__app.REC.stream&&__app.REC.stream.getTracks().some(t=>t.readyState==='live')})");
  console.log("  after stop:", JSON.stringify(st));
  ok(/^recording-/.test(st.name) && st.size > 2000 && st.bar, "stop → recorded file loaded (" + st.name + ", " + st.size + " bytes), bar hidden");
  ok(st.stream === false || st.stream === null, "microphone released after stopping");
  ok(st.lanes > 0 || /clear pitched|Not enough/.test(st.err), "recording goes through the analyzer (" + (st.lanes ? "result shown" : "reported: " + st.err.slice(0, 50)) + ")");
  // 2) cancel
  await load(); await click("#rec"); await sleep(800); await click("#reccancel"); await sleep(600);
  ok(await ev("document.getElementById('recbar').hidden && !document.getElementById('rec').disabled && !__app.S.files.mix"), "cancel discards the recording and restores the button");
  // 3) too short
  await load(); await click("#rec"); await sleep(800); await click("#recstop"); await sleep(800);
  ok(/too short/i.test(await ev("document.getElementById('err').textContent")) && !(await ev("__app.S.files.mix")), "recording under 3 s is rejected with a message");
  // 4) permission denied → clear message, no detour to another app
  await load(); await ev("navigator.mediaDevices.getUserMedia=()=>Promise.reject(new DOMException('no','NotAllowedError'))"); await click("#rec"); await sleep(600);
  ok(/microphone/i.test(await ev("document.getElementById('err').textContent")) && !(await ev("!!document.getElementById('recphone')")), "denied permission → clear message (and no phone-recorder detour)");
  // 5) page served over plain http from a non-loopback address (what a phone gets from a LAN/saved page) → https message
  const http = require("http"), os = require("os"), fs = require("fs"); const ip = Object.values(os.networkInterfaces()).flat().find(i => i.family === "IPv4" && !i.internal);
  if (ip) { const srv = http.createServer((q, r) => { r.setHeader("content-type", "text/html; charset=utf-8"); r.end(fs.readFileSync(file)); }).listen(8099, "0.0.0.0");
    await send("Page.navigate", { url: `http://${ip.address}:8099/?lang=en` }); await sleep(1500);
    ok(await ev("window.isSecureContext") === false, "test page really is a non-secure origin (" + ip.address + ")");
    await click("#rec"); await sleep(400);
    ok(/https/.test(await ev("document.getElementById('err').textContent")) && await ev("document.getElementById('recbar').hidden"), "non-https page → explicit message that an https link is needed, nothing starts recording"); srv.close();
  } else console.log("SKIP no non-loopback interface for the http test");
  // 6) no MediaRecorder support → message
  await load(); await ev("window.MediaRecorder=undefined"); await click("#rec"); await sleep(400);
  ok(/cannot record/i.test(await ev("document.getElementById('err').textContent")), "no MediaRecorder support → clear message");
  ok(errs.length === 0, "no JS exceptions" + (errs.length ? ": " + errs[0] : ""));
  console.log(pass + " passed, " + fail + " failed"); ch.kill(); process.exit(fail ? 1 : 0);
})();
