/* build_app.js — يدمج البيانات والمحرك والمولّد والواجهة في ملف HTML واحد يعمل بالضغط المزدوج (بدون خادم وبدون إنترنت).
   usage: node build_app.js [out=maqam_app.html] */
const fs = require("fs");
const out = (process.argv[2] || "maqam_app.html");
let h = fs.readFileSync("app_template.html", "utf8");
const inl = f => fs.readFileSync(f, "utf8").replace(/<\/script/gi, "<\\/script");
h = h.replace("/*__DATA__*/", () => inl("maqam_data.js")).replace("/*__ENGINE__*/", () => inl("maqam_engine.js")).replace("/*__SYNTH__*/", () => inl("maqam_synth.js"));
fs.writeFileSync(out, h); console.log("wrote", out, (h.length / 1024).toFixed(0) + " KB");
