const { spawn, execFileSync } = require("child_process"), fs = require("fs");
const PORT=9455, sleep=ms=>new Promise(r=>setTimeout(r,ms));
const ch=spawn("google-chrome",["--headless=new",`--remote-debugging-port=${PORT}`,"--no-sandbox","--disable-gpu","--autoplay-policy=no-user-gesture-required","--allow-file-access-from-files","--user-data-dir=/tmp/chr_pb2","--window-size=1300,1500","about:blank"],{stdio:"ignore"});
let ws,id=0;const pend=new Map(),errs=[];
const send=(m,p={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}))});
const ev=async e=>{const r=await send("Runtime.evaluate",{expression:e,returnByValue:true,awaitPromise:true});if(r.result.exceptionDetails)return "EXC "+JSON.stringify(r.result.exceptionDetails).slice(0,300);return r.result.result.value};
let pass=0,fail=0;const ok=(c,m)=>{console.log((c?"PASS ":"FAIL ")+m);c?pass++:fail++};
const realClick=async sel=>{const r=await ev(`(()=>{const b=document.querySelector('${sel}');b.scrollIntoView({block:'center'});const q=b.getBoundingClientRect();return [q.x+q.width/2,q.y+q.height/2]})()`);for(const type of["mousePressed","mouseReleased"])await send("Input.dispatchMouseEvent",{type,x:r[0],y:r[1],button:"left",clickCount:1})};
(async()=>{
 let t;for(let i=0;i<40;i++){try{t=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();if(t.length)break}catch(e){}await sleep(250)}
 ws=new WebSocket(t.find(x=>x.type==="page").webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
 ws.onmessage=m=>{const d=JSON.parse(m.data);if(d.id&&pend.has(d.id)){pend.get(d.id)(d);pend.delete(d.id)}else if(d.method==="Runtime.exceptionThrown")errs.push(JSON.stringify(d.params.exceptionDetails).slice(0,200))};
 await send("Runtime.enable");await send("Page.enable");await send("Emulation.setDeviceMetricsOverride",{width:1300,height:1500,deviceScaleFactor:1,mobile:false});
 const modes={ normal:"", reject:"HTMLMediaElement.prototype.play=()=>Promise.reject(new DOMException('blocked','NotSupportedError'));", stall:"HTMLMediaElement.prototype.play=function(){Object.defineProperty(this,'paused',{get:()=>false,configurable:true});return Promise.resolve()};" };
 for(const [name,inject] of Object.entries(modes)){
  await send("Page.navigate",{url:"file://" + require("path").resolve(process.argv[2] || "maqam_app.html") + "?demo=1&lang=en"});await sleep(1200);
  for(let i=0;i<80;i++){await sleep(500);if(await ev("!!(window.__app&&__app.S.lanes.length)"))break}
  if(inject) await ev(inject);
  await realClick("#play"); if(name==="normal")await sleep(2200);else{for(let i=0;i<30;i++){await sleep(300);if(await ev("__app.player.mode")==="wa")break}await sleep(800)}
  const st=await ev("({mode:__app.player.mode,paused:__app.player.paused,t:__app.player.currentTime,btn:document.getElementById('play').textContent,err:document.getElementById('err').textContent.slice(0,60)})");
  console.log("  ",name,JSON.stringify(st));
  ok(!st.paused && st.t>0.8 && st.btn==="❚❚", `${name}: ▶ button really starts playback (mode=${st.mode})`);
  if(name!=="normal"){ ok(st.mode==="wa","  → switched to Web Audio fallback automatically"); 
    const t1=st.t; await sleep(1000); const t2=await ev("__app.player.currentTime"); ok(t2-t1>0.7,"  → time advances ("+t1.toFixed(2)+"→"+t2.toFixed(2)+")");
    await ev("document.querySelectorAll('#ln_phr .seg')[4].click()"); await sleep(900);
    const ph=await ev("__app.S.lanes[0].res.phrases[4].start"),ct=await ev("__app.player.currentTime");
    ok(Math.abs(ct-ph)<2.2&&ct>=ph-0.1,"  → click phrase 5 jumps and keeps playing (t="+ct.toFixed(2)+", start "+ph.toFixed(2)+")");
    await realClick("#play"); await sleep(300); ok(await ev("__app.player.paused"),"  → ▶/❚❚ button pauses");
    await realClick("#play"); await sleep(600); ok(!(await ev("__app.player.paused")),"  → and resumes");
    await ev("document.getElementById('spd').value='1.5';document.getElementById('spd').dispatchEvent(new Event('change'))"); await sleep(200); ok(await ev("__app.player.playbackRate")===1.5,"  → speed control works");
  }
 }
 ok(errs.length===0,"no JS exceptions"+(errs.length?": "+errs[0]:""));
 console.log(pass+" passed, "+fail+" failed");ch.kill();process.exit(fail?1:0);
})();
