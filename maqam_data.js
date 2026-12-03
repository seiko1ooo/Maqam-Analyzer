/* maqam_data.js — جداول المقامات (مأخوذة من ملف الإكسيل عبر build_data.py) + أسماء إنجليزية
   Maqam tables (from the project's Excel via build_data.py) + English names.
   degrees = cents above the tonic; tonicQ = canonical tonic in quarter-tones above C (24 per octave). */
(function (root) {
  const scale = [
    ["راست","دو","C","C"],["نيم زيركوله","دو نصف دييز","C+","C"],["زيركوله","دو دييز / ري بيمول","C#/Db","C"],
    ["تيك زيركوله","ري نصف بيمول","Db+","D"],["دوكاه","ري","D","D"],["نيم كردي","ري نصف دييز","D+","D"],
    ["كردي","ري دييز / مي بيمول","Eb","E"],["سيكاه","مي نصف بيمول","Ed (half-flat)","E"],["بوسليك","مي","E","E"],
    ["تيك بوسليك","مي نصف دييز","E+","E"],["جهاركاه","فا","F","F"],["نيم حجاز","فا نصف دييز","F+","F"],
    ["حجاز","فا دييز / صول بيمول","F#","F"],["تيك حجاز","صول نصف بيمول","Gb+","G"],["نوى","صول","G","G"],
    ["نيم حصار","صول نصف دييز","G+","G"],["حصار","صول دييز / لا بيمول","Ab","A"],["تيك حصار","لا نصف بيمول","Ab+","A"],
    ["حسيني","لا","A","A"],["نيم عجم","لا نصف دييز","A+","A"],["عجم","لا دييز / سي بيمول","Bb","B"],
    ["أوج","سي نصف بيمول","Bd (half-flat)","B"],["ماهور","سي","B","B"],["تيك ماهور","سي نصف دييز","B+","B"]
  ].map((r, q) => ({ q, east: r[0], west: r[1], en: r[2] }));
  /* English note names, chosen per quarter-tone (flat-side spelling for the common maqam tonics) */
  const EN = ["C","C quarter-sharp","C♯ / D♭","D quarter-flat","D","D quarter-sharp","E♭","E half-flat","E","E quarter-sharp",
    "F","F quarter-sharp","F♯","G quarter-flat","G","G quarter-sharp","A♭","A quarter-flat","A","A quarter-sharp","B♭","B half-flat","B","B quarter-sharp"];
  scale.forEach((s, i) => s.en = EN[i]);

  /* jins patterns (cents) */
  const jins = { "رست":[0,200,350,500],"بيات":[0,150,300,500],"صبا":[0,150,300,400],"سيكاه":[0,150,350],"حجاز":[0,100,400,500],
    "نهاوند":[0,200,300,500],"كرد":[0,100,300,500],"عجم":[0,200,400,500],"صبا زمزم":[0,100,300,400],"نكريز":[0,200,300,600] };
  const jinsEn = { "رست":"Rast","بيات":"Bayati","صبا":"Saba","سيكاه":"Sikah","حجاز":"Hijaz","نهاوند":"Nahawand","كرد":"Kurd","عجم":"Ajam","صبا زمزم":"Saba Zamzam","نكريز":"Nikriz" };

  /* [id, ar, en, family, kind, tonicQ, degrees, [jins1,root1Q],[jins2,root2Q], note/feel, extra] */
  const R = [
    ["رست","رست","Rast","رست","base",0,[0,200,350,500,700,900,1050],["رست",0],["رست",14],"الفخامة، الطرب، الوضوح","Grandeur, tarab, clarity"],
    ["بيات","بيات","Bayati","بيات","base",4,[0,150,300,500,700,800,1000],["بيات",4],["نهاوند",14],"الشجن، الحنين، العذوبة","Longing, nostalgia, tenderness"],
    ["صبا","صبا","Saba","صبا","base",4,[0,150,300,400,700,800,1000,1100],["صبا",4],["حجاز",10],"الحزن العميق، الانكسار، الخشوع","Deep sorrow, brokenness, reverence"],
    ["سيكاه","سيكاه","Sikah","سيكاه","base",7,[0,150,350,550,700,850,1050],["سيكاه",7],["رست",14],"الهدوء، التأمل، الروحانية","Calm, contemplation, spirituality"],
    ["حجاز","حجاز","Hijaz","حجاز","base",4,[0,100,400,500,700,800,1000],["حجاز",4],["نهاوند",14],"الخشوع، الروحانية، الصحراء","Devotion, spirituality, the desert"],
    ["نهاوند","نهاوند","Nahawand","نهاوند","base",0,[0,200,300,500,700,800,1000],["نهاوند",0],["كرد",14],"الرومانسية، الرقة، الحزن الخفيف","Romance, tenderness, gentle sadness"],
    ["كرد","كرد","Kurd","كرد","base",4,[0,100,300,500,700,800,1000],["كرد",4],["نهاوند",14],"العاطفة، الشوق، الحداثة","Passion, yearning, modernity"],
    ["عجم","عجم","Ajam","عجم","base",20,[0,200,400,500,700,900,1100],["عجم",20],["عجم",10],"الفرح، القوة، الحماس، النشيد","Joy, strength, enthusiasm, anthem"],
    ["نكريز","نكريز","Nikriz","نكريز","base",0,[0,200,300,600,700,900,1000],["نكريز",0],["نهاوند",14],"أُضيف من المراجع (maqamworld)","Added from references (maqamworld)",true],
    ["b_سوزناك","سوزناك","Suznak","رست","branch",0,[0,200,350,500,700,800,1100],["رست",0],["حجاز",14],"يجمع بين فخامة الرست وروحانية الحجاز","Rast grandeur with Hijaz spirituality"],
    ["b_ماهور","ماهور","Mahur","رست","branch",0,[0,200,350,500,700,900,1100],["رست",0],["عجم",14],"نهايته مشرقة تشبه العجم","Bright ending, Ajam-like"],
    ["b_نيروز","نيروز","Nairuz","رست","branch",0,[0,200,350,500,700,850,1000],["رست",0],["بيات",14],"يمزج الرست مع شجن البيات","Rast mixed with Bayati longing"],
    ["b_حسيني","حسيني","Hussaini","بيات","branch",4,[0,150,300,500,700,850,1000],["بيات",4],["بيات",18],"يركز على درجة اللا (الحسيني)","Centers on the A (Hussaini) degree"],
    ["b_شوري","شوري (قارجيغار)","Shuri (Qarjighar)","بيات","branch",4,[0,150,300,500,600,900,1000],["بيات",4],["حجاز",14],"يبدأ بالبيات وينتقل لحجاز الصول","Starts Bayati, turns to Hijaz on G"],
    ["b_محير","محير","Muhayyar","بيات","branch",4,[0,150,300,500,700,850,1000],["بيات",4],["رست",14],"يبدأ من جواب الري نزولاً","Starts from the upper D descending"],
    ["b_هزام","هزام","Huzam","سيكاه","branch",7,[0,150,350,450,750,850,1050],["سيكاه",7],["حجاز",14],"أشهر فروع السيكاه","The best-known Sikah branch"],
    ["b_عراق","عراق","Iraq","سيكاه","branch",21,[0,150,350,500,650,850,1050],["سيكاه",21],["بيات",4],"يرتكز على سي نصف بيمول","Rests on the low half-flat B"],
    ["b_راحة","راحة أرواح","Rahat al-Arwah","سيكاه","branch",21,[0,150,350,450,750,850,1050],["سيكاه",21],["حجاز",4],"يشبه الهزام من طبقة أغلظ","Like Huzam, from a lower register"],
    ["b_حجازكار","حجاز كار","Hijaz Kar","حجاز","branch",0,[0,100,400,500,700,800,1100],["حجاز",0],["حجاز",14],"جنسا حجاز متتاليان","Two consecutive Hijaz jins"],
    ["b_حجازكاركرد","حجاز كار كرد","Hijaz Kar Kurd","حجاز","branch",0,[0,100,300,500,700,800,1100],["كرد",0],["حجاز",14],"كرد ثم حجاز، شائع في الموشحات","Kurd then Hijaz, common in muwashshahat"],
    ["b_زنجران","زنجران","Zanjaran","حجاز","branch",0,[0,100,400,500,700,900,1000],["حجاز",0],["عجم",10],"حجاز في الجذع وعجم في الفرع","Hijaz trunk, Ajam branch"],
    ["b_فرحفزا","فرح فزا","Farahfaza","نهاوند","branch",14,[0,200,300,500,700,800,1100],["نهاوند",14],["حجاز",4],"نهاوند على الصول مع فرع حجاز","Nahawand on G with a Hijaz branch"],
    ["b_سلطاني","سلطاني يكاه","Sultani Yakah","نهاوند","branch",14,[0,200,300,500,700,900,1050],["نهاوند",14],["رست",4],"يبدأ نهاوند وينتهي برست","Begins Nahawand, ends Rast"],
    ["b_لامي","لامي","Lami","كرد","branch",4,[0,100,300,500,600,800,1000],["كرد",4],["كرد",14],"جنسا كرد، مشهور في العراق والخليج","Two Kurd jins; famous in Iraq and the Gulf"],
    ["b_جهاركاه","جهاركاه","Jaharkah","عجم","branch",10,[0,200,400,500,700,900,1050],["عجم",10],["رست",0],"عجم على الفا","Ajam-like on F"],
    ["b_شوقأفزا","شوق أفزا","Shawq Afza","عجم","branch",0,[0,200,400,500,700,800,1100],["عجم",0],["حجاز",14],"فرح العجم مع شجن الحجاز","Ajam joy with Hijaz sorrow"],
    ["b_صبازمزم","صبا زمزم","Saba Zamzam","صبا","branch",4,[0,100,300,400,700,800,1000],["صبا زمزم",4],["حجاز",10],"صبا بدون ربع تون","Saba without quarter-tones"],
    ["b_نوىأثر","نوى أثر","Nawa Athar","نكريز","branch",0,[0,200,300,600,700,800,1100],["نكريز",0],["حجاز",14],"أُضيف من المراجع","Added from references",true],
    ["b_أثركرد","أثر كرد","Athar Kurd","نكريز","branch",0,[0,100,300,600,700,800,1100],["نكريز",0],["حجاز",14],"أُضيف من المراجع","Added from references",true]
  ];
  const maqamat = R.map(r => ({ id: r[0], ar: r[1], en: r[2], family: r[3], kind: r[4], tonicQ: r[5], degrees: r[6],
    comps: [{ jins: r[7][0], rootQ: r[7][1] }, { jins: r[8][0], rootQ: r[8][1] }], noteAr: r[9], noteEn: r[10], extra: !!r[11] }));
  const famEn = { "رست":"Rast","بيات":"Bayati","صبا":"Saba","سيكاه":"Sikah","حجاز":"Hijaz","نهاوند":"Nahawand","كرد":"Kurd","عجم":"Ajam","نكريز":"Nikriz" };
  const famColor = { "رست":"#f2c46d","بيات":"#f08f9a","صبا":"#b79cf0","سيكاه":"#7cc6e8","حجاز":"#f2a36b","نهاوند":"#8fd49a","كرد":"#e58fd0","عجم":"#d8d86a","نكريز":"#6fd6cf" };
  const data = { scale, maqamat, jins, jinsEn, famEn, famColor };
  if (typeof module !== "undefined" && module.exports) module.exports = data; else root.MAQAM_DATA = data;
})(typeof self !== "undefined" ? self : this);
