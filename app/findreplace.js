// 찾아 바꾸기(한글 2024의 ‘찾아 바꾸기’ 창을 애플식으로): 문서를 고치면서 띄워 둘 수 있는 유리 창.
// 선택 사항 — 대소문자 구별 · 온전한 낱말 · 여러 단어 찾기 · 띄어쓰기 무시 · 아무개 문자(? *) · 한글로 한자 찾기 · 자소 단위 찾기 · 조사 자동 교정
// 찾을 방향 — 아래로 · 위로 · 문서 전체. 찾을 서식(진하게·기울임·밑줄·글자 색). 모두 바꾸기는 되돌리기 한 번에 돌아간다.
(() => {
  "use strict";
  const MG = window.MG;
  const { $, esc, icon, editor, canvas } = MG;

  // ---------------------------------------------------------------- 상태
  const LS = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
  const OPTS = [
    ["matchCase", "대소문자 구별", "영어 대문자와 소문자를 다르게 봐요"],
    ["whole", "온전한 낱말", "앞뒤가 띄어쓰기·문장 부호인 낱말만 찾아요"],
    ["multi", "여러 단어 찾기", "쉼표(,)나 띄어쓰기로 나눈 여러 말을 한꺼번에 찾아요"],
    ["noSpace", "띄어쓰기 무시", "‘작업 노트’로 ‘작업노트’도 찾아요"],
    ["wild", "아무개 문자", "?는 아무 글자 하나, *는 아무 글자 여럿"],
    ["hanja", "한글로 한자 찾기", "‘기록’으로 ‘記錄’도 찾아요"],
    ["jamo", "자소 단위 찾기", "‘하’로 ‘한·할’을, ‘ㄱㄹ’로 ‘기록’을 찾아요"],
    ["josa", "조사 자동 교정", "바꾼 말에 맞게 을/를·이/가·은/는·와/과·으로/로를 고쳐요"],
  ];
  const st = {
    open: false, mode: "find",
    opts: { matchCase: false, whole: false, multi: false, noSpace: false, wild: false, hanja: false, jamo: false, josa: true, ...LS("mg.find.opts", {}) },
    dir: LS("mg.find.dir", "down"),
    fmt: { bold: null, italic: null, underline: null, color: null },
    matches: [], cur: -1, wrapPending: false, applying: false, stale: true,
  };
  const saveOpts = () => { localStorage.setItem("mg.find.opts", JSON.stringify(st.opts)); localStorage.setItem("mg.find.dir", JSON.stringify(st.dir)); };
  const hist = (k) => LS(k, []).filter((x) => typeof x === "string").slice(0, 12);
  const pushHist = (k, v) => { if (!v) return; localStorage.setItem(k, JSON.stringify([v, ...hist(k).filter((x) => x !== v)].slice(0, 12))); };

  // ---------------------------------------------------------------- 한글 낱자·한자 읽기
  const SB = 0xac00, SE = 0xd7a3;
  const isSyl = (c) => { const k = c.charCodeAt(0); return k >= SB && k <= SE; };
  const CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
  const JUNG = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ";
  const JONG = ["", "ㄱ", "ㄲ", "ㄳ", "ㄴ", "ㄵ", "ㄶ", "ㄷ", "ㄹ", "ㄺ", "ㄻ", "ㄼ", "ㄽ", "ㄾ", "ㄿ", "ㅀ", "ㅁ", "ㅂ", "ㅄ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
  const parts = (c) => { const k = c.charCodeAt(0) - SB; return [Math.floor(k / 588), Math.floor((k % 588) / 28), k % 28]; };
  const jamoOf = (c) => { if (!isSyl(c)) return c; const [a, b, d] = parts(c); return CHO[a] + JUNG[b] + JONG[d]; };
  const choOf = (c) => (isSyl(c) ? CHO[parts(c)[0]] : c);
  const isConsonantOnly = (q) => /^[ㄱ-ㅎ\s]+$/.test(q) && /[ㄱ-ㅎ]/.test(q);
  // 두음 법칙: 록→녹, 리→이, 녀→여
  function dueum(s) {
    if (!isSyl(s)) return null;
    let [a, b, d] = parts(s);
    if (a === 5) a = [2, 6, 7, 12, 17, 20].includes(b) ? 11 : 2;
    else if (a === 2 && [6, 12, 17, 20].includes(b)) a = 11;
    else return null;
    return String.fromCharCode(SB + a * 588 + b * 28 + d);
  }
  // 자주 쓰는 한자의 읽기(교육용 기초 한자 중심, 둘 이상 읽히는 글자는 여러 줄에 둠). 표에 없는 한자는 AI가 연결돼 있으면 읽기를 물어 채운다.
  const HANJA_SRC = "가家佳街可歌加價假架暇|각各角脚閣却覺刻|간干間看刊肝幹簡懇|갈渴|감感減甘監敢鑑|갑甲|강江降講強康剛鋼綱|개改皆個開介慨概蓋|객客|갱更|거去巨居車擧拒據距|건建乾件健|걸傑乞|검儉劍檢|격格擊激隔|견犬見堅肩絹遣|결決結潔缺|겸兼謙|경京景經庚耕敬輕驚慶競境鏡傾硬警徑卿更竟|계癸季界計溪鷄系係戒械繼契桂啓階|고古故固苦考高告枯姑庫孤鼓稿顧|곡曲穀谷哭|곤困坤|골骨|공工功空共公孔供恭攻恐貢|과果課科過戈瓜誇寡|곽郭|관官觀關館管貫慣冠寬|광光廣鑛狂|괘掛|괴怪壞愧塊|교交校橋敎教郊較巧矯|구九口求救究久句舊具區驅構球苟拘丘懼龜俱狗|국國菊局|군君郡軍群|굴屈|궁弓宮窮|권卷權勸券拳|궐厥|귀貴歸鬼龜|규叫規糾|균均菌龜|극極克劇|근近勤根斤僅謹|금金今禁錦禽琴|급及給急級|긍肯|기己記起其期基氣技幾旣紀忌旗欺奇騎寄豈棄祈企畿飢器機|긴緊|길吉|김金|나那|낙諾|난暖難|남南男|납納|낭娘|내內乃耐|녀女|년年|념念|녕寧|노怒奴努|농農|뇌腦惱|능能|니泥|다多茶|단丹但單短端旦段壇檀斷團|달達|담談淡擔|답答畓踏|당堂當唐糖黨|대大代待對帶臺貸隊|덕德|도刀到度道島徒都圖倒挑桃跳逃渡陶途稻導盜塗|독讀獨毒督篤|돈豚敦|돌突|동同洞童冬東動銅凍|두斗豆頭讀|둔鈍|득得|등等登燈騰|라羅|락落樂絡|란卵亂蘭欄|람覽濫|랑浪郞|래來|랭冷|략略掠|량良兩量涼梁糧諒|려旅麗慮勵|력力歷曆|련連練鍊憐聯戀蓮|렬列烈裂劣|렴廉|렵獵|령令領嶺零靈|례例禮隷|로路露老勞爐|록綠祿錄鹿|론論|롱弄|뢰雷賴|료料了僚|룡龍|루屢樓累淚漏|류柳留流類|륙六陸|륜倫輪|률律栗率|륭隆|릉陵|리里理利梨李吏離裏履|린隣|림林臨|립立|마馬麻磨|막莫幕漠|만萬晩滿慢漫|말末|망亡忙忘望茫妄罔|매每買賣妹梅埋媒|맥麥脈|맹孟猛盟盲|면免勉面眠綿|멸滅|명名命明鳴銘冥|모母毛暮某謀模貌募慕冒侮|목木目牧睦|몰沒|몽夢蒙|묘卯妙苗廟墓|무戊茂武務無舞貿霧|묵墨默|문門問聞文|물勿物|미米未味美尾迷微眉|민民敏憫|밀密蜜|박泊拍迫朴博薄|반反飯半般盤班返叛伴|발發拔髮|방方房防放訪芳傍妨倣邦|배拜杯倍培配排輩背北|백白百伯|번番煩繁飜|벌伐罰|범凡犯範汎|법法|벽壁碧|변變辯辨邊便|별別|병丙病兵竝屛|보保步報普譜補寶布|복福伏服復腹複卜覆|본本|봉奉逢峯蜂封鳳|부夫扶父富部婦否浮付符附府腐負副簿赴賦復不|북北|분分紛粉奔墳憤奮|불不佛拂|붕朋崩|비比非悲飛鼻備批卑婢碑妃肥秘費否|빈貧賓頻|빙氷聘|사四巳士仕寺史使舍射謝師死私絲思事司詞蛇捨邪賜斜詐社沙似査寫辭斯祀|삭削朔數索|산山産散算酸|살殺|삼三森參|상上尙常賞商相霜想傷喪嘗裳詳祥床象像桑狀償|쌍雙|새塞|색色索塞|생生省|서西序書署敍徐庶恕暑緖誓逝|석石夕昔惜席析釋|선先仙線鮮善船選宣旋禪|설雪說設舌|섬纖|섭涉攝葉|성姓性成城誠盛省聖聲星|세世洗稅細勢歲說|소小少所消素笑召昭蘇騷燒訴掃疏蔬|속俗速續束粟屬|손孫損|솔率帥|송松送頌訟誦|쇄刷鎖殺|쇠衰|수水手受授首守收誰須雖愁樹壽數修秀囚需帥殊隨輸獸睡遂宿|숙叔淑宿孰熟肅|순順純旬殉盾循脣瞬巡|술戌述術|숭崇|습習拾濕襲|승乘承勝升昇僧|시市示是時詩視施試始矢侍|씨氏|식食式植識息飾|신身申神臣信辛新伸晨愼|실失室實|심心甚深尋審沈|십十拾|아兒我牙芽雅亞阿餓|악惡岳樂|안安案顔眼岸雁|알謁|암暗巖|압壓押|앙仰央殃|애愛哀涯|액厄額|야也夜野耶若|약弱若約藥躍|양羊洋養揚陽讓壤樣楊|어魚漁於語御|억億憶抑|언言焉|엄嚴|업業|여余餘如汝與予輿|역亦易逆譯驛役疫域|연然煙硏延燃燕沿鉛宴軟演緣|열熱悅說|염炎染鹽|엽葉|영永英迎榮泳詠營影映|예藝豫譽銳|오五吾悟午誤烏汚嗚娛傲惡|옥玉屋獄|온溫|옹翁擁|와瓦臥|완完緩|왈曰|왕王往|외外畏|요要腰搖遙謠樂|욕欲浴慾辱|용用勇容庸|우于宇右牛友雨憂又尤遇羽郵愚偶優|운云雲運韻|웅雄|원元原願遠園怨圓員源援院|월月越|위位危爲偉威胃謂圍緯衛違委慰僞|유由油酉有猶唯遊柔遺幼幽惟維乳儒裕誘愈悠|육肉育|윤閏潤|은恩銀隱|을乙|음音吟飮陰淫|읍邑泣|응應凝|의衣依義議矣醫意宜儀疑|이二貳以已耳而異移夷易|익益翼|인人引仁因忍認寅印刃姻|일一日壹逸|임壬任賃|입入|자子字自者姉慈玆紫資姿恣刺|작作昨酌爵|잔殘|잠潛暫|잡雜|장長章場將壯丈張帳莊裝奬墻葬粧掌藏臟障腸狀|재才材財在栽再哉災裁載宰|쟁爭|저著貯低底抵|적的赤適敵笛滴摘寂籍賊跡積績|전田全典前展戰電錢傳專轉殿|절節絶切折竊|점店占點漸|접接蝶|정丁頂停井正政定貞精情靜淨庭亭訂廷程征整|제弟第祭帝題除諸製提堤制際齊濟|조兆早造鳥調朝助祖弔燥操照條潮租組|족足族|존存尊|졸卒拙|종宗種鐘終從縱|좌左坐佐座|죄罪|주主注住朱宙走酒晝舟周株州洲柱奏珠鑄|죽竹|준準俊遵|중中重衆仲|즉卽則|증曾增證憎贈症蒸|지只支枝止之知地指志至紙持池誌智遲識|직直職織|진辰眞進盡振鎭陣陳珍|질質秩疾姪|집集執|징徵懲|차且次此借差車茶|착着錯捉|찬贊讚|찰察|참參慘慙|창昌唱窓倉創蒼暢|채菜採彩債|책責冊策|처妻處|척尺斥拓戚刺|천千天川泉淺賤踐遷薦|철鐵哲徹|첨尖添|첩妾|청靑淸晴請聽廳|체體替遞滯逮切|초初草招肖超抄礎秒|촉促燭觸|촌寸村|총銃總聰|최最催|추秋追推抽醜|축丑祝畜蓄築逐縮|춘春|출出|충充忠蟲衝|취取吹就臭醉趣|측側測|층層|치治致齒値置恥|칙則|친親|칠七漆|침針侵浸寢沈枕|칭稱|쾌快|타他打妥墮|탁濁托濯琢度|탄炭歎彈誕|탈脫奪|탐探貪|탑塔|탕湯糖|태太泰怠殆態|택宅澤擇|토土吐討|통通統痛洞|퇴退推|투投透鬪|특特|파破波派播罷頗把|판判板販版|팔八|패貝敗|편片便篇編遍偏|평平評|폐閉肺廢弊蔽幣|포布抱包胞飽浦捕暴|폭暴爆幅|표表票標漂|품品|풍風豐|피皮彼疲被避|필必匹筆畢|하下夏賀何河荷|학學鶴|한閑寒恨限韓漢旱汗|할割|함咸含陷|합合|항恒巷港項抗航行降|해害海亥解奚該|핵核|행行幸|향向香鄕響享|허虛許|헌軒憲獻|험險驗|혁革|현現賢玄弦絃縣懸顯見|혈血穴|혐嫌|협協脅|형兄刑形亨螢衡|혜惠慧兮|호戶乎呼好虎號湖互胡浩毫豪護|혹或惑|혼婚混昏魂|홀忽|홍紅洪弘鴻|화火化花貨和話畵華禾禍|확確穫擴|환歡患丸換環還|활活|황黃皇況荒|회回會悔懷|획獲劃畵|횡橫|효孝效曉|후後厚侯候|훈訓|훼毁|휘揮輝|휴休携|흉凶胸|흑黑|흡吸|흥興|희希喜稀戲";
  const READ = new Map();
  for (const seg of HANJA_SRC.split("|")) {
    const r = seg[0];
    for (const ch of seg.slice(1)) { const set = READ.get(ch) || new Set(); set.add(r); const d = dueum(r); if (d) set.add(d); READ.set(ch, set); }
  }
  const aiRead = new Map(Object.entries(LS("mg.find.hanja", {})));
  const isHanja = (c) => /[㐀-䶿一-鿿豈-﫿]/.test(c);
  function readingsOf(c) {
    const set = new Set(READ.get(c) || []);
    const a = aiRead.get(c);
    if (a) { set.add(a); const d = dueum(a); if (d) set.add(d); }
    return set;
  }

  // ---------------------------------------------------------------- 글자 모으기
  const SKIP = "br,hr,img,svg,math,video,audio,canvas,iframe,object,script,style,template,[hidden],.mg-ai-draft,.mg-ai-imgwait,.mg-chart,.mg-shape,.mg-eq,sup.inline-note,.mm-field,.trk-del,[contenteditable='false']";
  const BLOCKS = "p,div,h1,h2,h3,h4,h5,h6,li,ol,ul,blockquote,table,tr,td,th,pre,figure,figcaption,section,article,dt,dd";
  // 서식만 다른 글자는 이어서 찾는다. 줄·개체·칸·중첩 문단 앞뒤를 잇는 범위는
  // 바꾸기 때 그 사이에 있는 그림이나 필드까지 삭제하므로 반드시 나눈다.
  function textRuns() {
    const runs = [];
    let run;
    function walk(n) {
      if (n.nodeType === Node.TEXT_NODE) {
        if (!n.length) return;
        if (!run) { run = { parts: [], text: "" }; runs.push(run); }
        const start = run.text.length;
        run.text += n.data;
        run.parts.push({ node: n, start, end: run.text.length });
        return;
      }
      if (n.nodeType !== Node.ELEMENT_NODE) return;
      // 계산 결과는 식에서 다시 만들어진다. 찾기에는 보이고 바꿀 수 있는 범위에서는 제외한다.
      if (n !== editor && (n.matches(SKIP) || n.matches(".locked") || (st.mode === "replace" && n.matches("[data-formula]")))) { run = null; return; }
      const boundary = n.matches(BLOCKS);
      if (boundary) run = null;
      for (const child of n.childNodes) walk(child);
      if (boundary) run = null;
    }
    walk(editor);
    return runs;
  }

  // ---------------------------------------------------------------- 맞추기
  const lower = (c) => { const l = c.toLowerCase(); return l.length === c.length ? l : c; };
  const WS = /\s|​/;
  const isWordChar = (c) => !!c && /[\p{L}\p{N}_]/u.test(c);
  // 찾을 말 하나를 쪽지(토큰)로: {c:글자들(모두 허용)} {any1} {anyN}
  function tokenize(term, o, mode) {
    const toks = [];
    for (const ch of term) {
      if (o.wild && ch === "?") { toks.push({ any1: true }); continue; }
      if (o.wild && ch === "*") { if (!toks.length || !toks[toks.length - 1].anyN) toks.push({ anyN: true }); continue; }
      if (o.noSpace && WS.test(ch)) continue;
      if (mode === "jamo") { for (const j of jamoOf(ch)) toks.push({ c: o.matchCase ? j : lower(j) }); continue; }
      toks.push({ c: o.matchCase ? ch : lower(ch) });
    }
    return toks;
  }
  // 문단 글을 비교용 칸들로: 칸마다 허용 글자 모음과 원래 글의 [from, to)
  function unitsOf(text, o, mode) {
    const u = [];
    let to = 0;
    for (const ch of text) {
      const from = to;
      to += ch.length; // 글자 하나가 UTF-16 두 칸인 경우에도 DOM Range의 위치는 UTF-16 기준
      if (ch === "​") continue;
      if (o.noSpace && WS.test(ch)) continue;
      let alts = [ch];
      if (o.hanja && isHanja(ch)) { const rs = readingsOf(ch); if (rs.size) alts = [ch, ...rs]; }
      if (mode === "cho") { u.push({ alts: alts.map(choOf), from, to }); continue; }
      if (mode === "jamo") {
        const base = alts.length > 1 ? alts[1] : alts[0]; // 한자는 첫 읽기로 낱자를 나눈다
        for (const j of jamoOf(base)) u.push({ alts: [o.matchCase ? j : lower(j)], from, to });
        continue;
      }
      u.push({ alts: o.matchCase ? alts : alts.map(lower), from, to });
    }
    return u;
  }
  // 칸 p에서부터 쪽지들이 맞으면 끝 칸 번호(배타)를 준다
  function matchAt(units, toks, p, t = 0) {
    while (t < toks.length) {
      const k = toks[t];
      if (k.anyN) {
        if (t === toks.length - 1) return units.length; // 끝의 *는 문단 끝까지
        for (let q = p; q <= units.length; q++) { const e = matchAt(units, toks, q, t + 1); if (e >= 0) return e; }
        return -1;
      }
      if (p >= units.length) return -1;
      if (!k.any1 && !units[p].alts.includes(k.c)) return -1;
      p++; t++;
    }
    return p;
  }
  function termsOf(q, o) {
    if (!o.multi) return [q];
    const parts2 = q.includes(",") ? q.split(",") : q.split(/\s+/);
    return [...new Set(parts2.map((x) => x.trim()).filter(Boolean))];
  }
  function findInText(text, q, o) {
    const out = [];
    for (const term of termsOf(q, o)) {
      const mode = o.jamo ? (isConsonantOnly(term) ? "cho" : "jamo") : "plain";
      const toks = tokenize(mode === "cho" ? term.replace(/\s+/g, o.noSpace ? "" : " ") : term, o, mode === "cho" ? "plain" : mode);
      if (!toks.some((k) => k.c || k.any1)) continue;
      const units = unitsOf(text, o, mode);
      for (let p = 0; p < units.length; p++) {
        if (mode === "jamo" && p > 0 && units[p].from === units[p - 1].from) continue; // 글자 첫 낱자에서만 시작
        const e = matchAt(units, toks, p);
        if (e <= p) continue;
        const from = units[p].from, to = units[e - 1].to;
        if (o.whole && (isWordChar(text[from - 1]) || isWordChar(text[to]))) continue;
        out.push([from, to]);
        p = e - 1;
      }
    }
    out.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    const merged = [];
    for (const m of out) if (!merged.length || m[0] >= merged[merged.length - 1][1]) merged.push(m);
    return merged;
  }

  // 찾을 서식
  function fmtOk(parts, s, e) {
    const f = st.fmt;
    if (f.bold == null && f.italic == null && f.underline == null && !f.color) return true;
    return parts.every((p) => p.end <= s || p.start >= e || matchesFormat(p.node.parentElement, f));
  }
  function matchesFormat(el, f) {
    if (!el) return false;
    const cs = getComputedStyle(el);
    if (f.bold != null && (parseInt(cs.fontWeight, 10) >= 600) !== f.bold) return false;
    if (f.italic != null && (cs.fontStyle === "italic" || cs.fontStyle === "oblique") !== f.italic) return false;
    if (f.underline != null) {
      let u = false;
      for (let n = el; n && n !== editor; n = n.parentElement) { if (n.tagName === "U" || /underline/.test(getComputedStyle(n).textDecorationLine)) { u = true; break; } }
      if (u !== f.underline) return false;
    }
    if (f.color) {
      const a = window.MGColor?.hexRgb(f.color);
      const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(cs.color);
      if (!a || !m || Math.abs(a[0] - m[1]) + Math.abs(a[1] - m[2]) + Math.abs(a[2] - m[3]) > 36) return false;
    }
    return true;
  }

  function compute() {
    const q = $("fr-q")?.value || "";
    const old = st.matches[st.cur];
    st.matches = [];
    if (q) {
      for (const { parts, text } of textRuns()) {
        const hits = findInText(text, q, st.opts);
        for (const [i, [s, e]] of hits.entries()) {
          const r = MG.rangeFor(parts, s, e);
          if (!r || !fmtOk(parts, s, e)) continue;
          const josa = st.opts.josa && followingJosa(parts, text, e, hits[i + 1]?.[0]);
          st.matches.push({ r, josa });
        }
      }
    }
    st.stale = false;
    // 바로 전 자리 가까이로 이어 간다
    if (old && st.matches.length) {
      const i = st.matches.findIndex((m) => m.r.compareBoundaryPoints(Range.START_TO_START, old.r) >= 0);
      st.cur = i < 0 ? st.matches.length - 1 : i;
    } else st.cur = -1;
    paint(false);
    if (st.opts.hanja) askHanja();
  }

  // ---------------------------------------------------------------- 칠하기·움직이기
  function paint(scroll, preview = false) {
    const cur = st.matches[st.cur];
    if (CSS.highlights) {
      const all = new Highlight();
      for (const m of st.matches) all.add(m.r);
      CSS.highlights.set("find-all", all);
      CSS.highlights.set("find-current", cur ? new Highlight(cur.r) : new Highlight());
    }
    const q = $("fr-q")?.value || "";
    const n = st.matches.length;
    $("fr-count").textContent = q ? (n ? (st.cur >= 0 ? `${st.cur + 1}/${n}` : `${n}곳`) : "없음") : "";
    $("fr-count").classList.toggle("none", !!q && !n);
    if (cur && scroll) {
      const r = cur.r.getBoundingClientRect(), c = canvas.getBoundingClientRect();
      if (r.top < c.top + 60 || r.bottom > c.bottom - 60) canvas.scrollBy({ top: r.top - c.top - c.height * 0.4, behavior: "smooth" });
      // 검색어·방향을 고르는 동안에는 원래 커서가 ‘모두 바꾸기’의 기준이다.
      if (!preview) MG.ui.lastRange = cur.r.cloneRange();
    }
  }
  function note(text, kind = "") {
    const n = $("fr-note");
    n.textContent = text || "";
    n.className = `fr-note ${kind}`;
    if (text) { n.classList.remove("pop"); void n.offsetWidth; n.classList.add("pop"); }
  }
  function caretRef() {
    const r = MG.activeRange() || MG.ui.lastRange;
    if (r && editor.contains(r.startContainer)) return r;
    const x = document.createRange(); x.setStart(editor, 0); x.collapse(true); return x;
  }
  // 커서에 끝/시작이 맞닿은 반대편 낱말은 범위에 넣지 않는다.
  const inDirection = (r, ref, up) => up
    ? r.compareBoundaryPoints(Range.END_TO_START, ref) < 0
    : r.compareBoundaryPoints(Range.START_TO_END, ref) > 0;
  function matchIndex(up, test) {
    if (!up) return st.matches.findIndex(test);
    for (let i = st.matches.length - 1; i >= 0; i--) if (test(st.matches[i])) return i;
    return -1;
  }
  function previewFromCaret() {
    const ref = caretRef();
    const up = st.dir === "up";
    st.cur = matchIndex(up, (m) => inDirection(m.r, ref, up));
    if (st.dir === "all" && st.cur < 0 && st.matches.length) st.cur = 0;
    paint(true, true);
  }
  // d: 1 = 아래로, -1 = 위로
  function step(d) {
    flushQuery();
    if (st.stale) compute();
    const q = $("fr-q").value;
    if (!q) { $("fr-q").focus(); return; }
    pushHist("mg.find.hist", q);
    if (!st.matches.length) { note(`‘${q}’을(를) 찾지 못했어요.`, "warn"); shake(); return; }
    const cur = st.matches[st.cur];
    const ref = cur ? cur.r : caretRef();
    const eligible = (m) => cur ? d * m.r.compareBoundaryPoints(Range.START_TO_START, ref) > 0 : inDirection(m.r, ref, d < 0);
    let i = matchIndex(d < 0, eligible);
    if (i < 0) {
      if (st.dir === "all" || st.wrapPending) { i = d > 0 ? 0 : st.matches.length - 1; st.wrapPending = false; note(d > 0 ? "처음부터 다시 찾았어요." : "끝에서부터 다시 찾았어요."); }
      else { st.wrapPending = true; note(d > 0 ? "문서 끝까지 찾았어요. 한 번 더 누르면 처음부터 찾아요." : "문서 처음까지 찾았어요. 한 번 더 누르면 끝에서부터 찾아요.", "info"); return; }
    } else { st.wrapPending = false; note(""); }
    st.cur = i;
    paint(true);
  }
  const dirStep = (rev = false) => step((st.dir === "up") !== rev ? -1 : 1);
  function shake() { const p = $("fr-panel"); p.classList.remove("shake"); void p.offsetWidth; p.classList.add("shake"); }

  // ---------------------------------------------------------------- 바꾸기
  const tracking = () => !!window.MGReview?.trk?.on;
  // 범위의 글을 text로(서식은 범위 첫 글자를 따른다). 끝 자리(node, offset)를 돌려준다
  function write(range, text) {
    if (tracking() && window.MGReview.ensureInsertPoint) {
      MG.selectRange(range);
      window.MGReview.ensureInsertPoint();
      const s = window.getSelection();
      const node = s.anchorNode;
      if (node && node.nodeType === 3) {
        if (node.data === "\u200b") { node.data = text; return { node, offset: text.length }; }
        const offset = s.anchorOffset;
        node.insertData(offset, text);
        return { node, offset: offset + text.length };
      }
      document.execCommand("insertText", false, text);
      const s2 = window.getSelection();
      return { node: s2.anchorNode, offset: s2.anchorOffset };
    }
    const sc = range.startContainer, so = range.startOffset, ec = range.endContainer, eo = range.endOffset;
    if (sc === ec && sc.nodeType === 3) { sc.replaceData(so, eo - so, text); return { node: sc, offset: so + text.length }; }
    if (sc.nodeType !== 3) { range.deleteContents(); const t = document.createTextNode(text); range.insertNode(t); return { node: t, offset: text.length }; }
    const tail = document.createRange();
    tail.setStart(sc, sc.length);
    tail.setEnd(ec, eo);
    tail.deleteContents();
    sc.replaceData(so, sc.length - so, text);
    // 비어 버린 글자 꾸밈 요소는 걷어 낸다
    let n = sc.parentElement;
    while (n && n !== editor && !n.matches(BLOCKS) && !n.textContent && !n.querySelector(SKIP) && !n.hasAttribute("data-comment-id")) { const up = n.parentElement; n.remove(); n = up; }
    return { node: sc, offset: so + text.length };
  }
  // 조사 자동 교정
  const JOSA = [["으로써", "로써"], ["으로서", "로서"], ["으로", "로"], ["이랑", "랑"], ["이며", "며"], ["이나", "나"], ["을", "를"], ["이", "가"], ["은", "는"], ["과", "와"]];
  // 같은 글 덩어리에서만 조사 범위를 잡는다. 다음 검색 결과에 포함된 조사는 따로 고치지 않는다.
  function followingJosa(parts, text, end, nextStart = text.length) {
    let i = end;
    let after = "";
    const offsets = [];
    while (i < text.length && after.length < 5) {
      if (text[i] !== "\u200b") { offsets.push(i); after += text[i]; }
      i++;
    }
    for (const [a, b] of JOSA) {
      const hit = after.startsWith(a) ? a : after.startsWith(b) ? b : null;
      if (!hit) continue;
      const stop = offsets[hit.length - 1] + 1;
      if (isWordChar(after[hit.length]) || stop > nextStart) return;
      const r = MG.rangeFor(parts, offsets[0], stop);
      if (r) return { r, a, b, hit };
      return;
    }
  }
  function replaceText(m) {
    const word = $("fr-r").value;
    const last = word[word.length - 1];
    if (st.mode === "replace" && m.josa && last && isSyl(last)) {
      const { r, a, b, hit } = m.josa;
      const jong = parts(last)[2];
      const want = jong && !(a.startsWith("으로") && jong === 8) ? a : b;
      if (want !== hit) write(r, want);
    }
    return write(m.r, word);
  }
  function replaceOne() {
    if (MG.doc.settings.readOnly) { note("읽기 전용 문서예요.", "warn"); return; }
    flushQuery();
    if (st.stale) compute();
    const cur = st.matches[st.cur];
    if (!cur) { dirStep(); return; } // 한글처럼: 먼저 찾고, 한 번 더 누르면 바꾼다
    pushHist("mg.find.rhist", $("fr-r").value);
    st.applying = true;
    MG.record();
    const at = cur.r.cloneRange();
    try {
      const end = replaceText(cur);
      // 바꾼 말 안에 원래 낱말이 있어도 새 글 뒤에서 이어 찾는다.
      if (st.dir !== "up" && editor.contains(end.node)) { at.setStart(end.node, end.offset); at.collapse(true); }
    } finally { st.applying = false; }
    MG.commit();
    compute();
    // 바꾼 자리 다음으로
    const back = st.dir === "up";
    st.cur = matchIndex(back, (m) => {
      const cmp = m.r.compareBoundaryPoints(Range.START_TO_START, at);
      return back ? cmp < 0 : cmp >= 0;
    });
    paint(true);
    note(st.matches.length ? "" : "모두 바꿨어요.");
  }
  function replaceAll() {
    if (MG.doc.settings.readOnly) { note("읽기 전용 문서예요.", "warn"); return; }
    flushQuery();
    if (st.stale) compute();
    const q = $("fr-q").value;
    if (!q) return;
    pushHist("mg.find.hist", q);
    pushHist("mg.find.rhist", $("fr-r").value);
    let list = st.matches.slice();
    if (st.dir !== "all") {
      const ref = caretRef();
      list = list.filter((m) => inDirection(m.r, ref, st.dir === "up"));
    }
    if (!list.length) { note(st.matches.length ? `${st.dir === "down" ? "커서 아래" : "커서 위"}에는 바꿀 곳이 없어요. 찾을 방향을 ‘문서 전체’로 바꿔 보세요.` : `‘${q}’을(를) 찾지 못했어요.`, "warn"); shake(); return; }
    st.applying = true;
    MG.record();
    try { for (const m of list.reverse()) replaceText(m); } finally { st.applying = false; }
    MG.commit();
    st.cur = -1;
    compute();
    note(`${list.length.toLocaleString("ko-KR")}곳을 바꿨어요. 되돌리기(Ctrl+Z) 한 번이면 모두 돌아와요.`, "ok");
    MG.toast(`${list.length.toLocaleString("ko-KR")}곳을 바꿨어요.`);
  }

  // ---------------------------------------------------------------- 한자 읽기(표에 없는 한자는 AI에 한 번 묻는다)
  let hanjaBusy = false;
  const asked = new Set();
  async function askHanja() {
    if (hanjaBusy || !MG.ai.status?.ready) return;
    const runs = new Set();
    for (const m of editor.textContent.matchAll(/[㐀-䶿一-鿿豈-﫿]+/g)) {
      if ([...m[0]].some((c) => !READ.has(c) && !aiRead.has(c)) && !asked.has(m[0])) runs.add(m[0]);
    }
    const todo = [...runs].slice(0, 12);
    if (!todo.length) return;
    hanjaBusy = true;
    note("표에 없는 한자의 읽기를 AI에게 묻는 중이에요…", "info");
    let got = 0;
    for (const run of todo) {
      asked.add(run);
      try {
        const res = await MG.host.ai.ask(`fr${Date.now()}`, { action: "hangulize", prompt: run, context: "", scope: "none", title: MG.doc.title, history: [] }, () => {});
        if (!res?.ok) continue;
        const m = res.text.match(/\[[\s\S]*\]/);
        const h = (JSON.parse(m ? m[0] : "[]")[0] || {}).hangul || "";
        if ([...h].length === [...run].length) { [...run].forEach((c, i) => { if (!READ.has(c)) { aiRead.set(c, [...h][i]); got++; } }); }
      } catch { /* 다음 것 */ }
    }
    localStorage.setItem("mg.find.hanja", JSON.stringify(Object.fromEntries(aiRead)));
    hanjaBusy = false;
    note(got ? `한자 ${got}자의 읽기를 더했어요.` : "");
    if (got) compute();
  }

  // ---------------------------------------------------------------- 창
  const BINO = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7" cy="15.5" r="3.6"/><circle cx="17" cy="15.5" r="3.6"/><path d="M10.6 15.5h2.8"/><path d="M4 13.5 6.2 6.4a1.6 1.6 0 0 1 3.1.4V12"/><path d="M20 13.5 17.8 6.4a1.6 1.6 0 0 0-3.1.4V12"/></svg>';
  const panel = document.createElement("div");
  panel.id = "fr-panel";
  panel.className = "fr";
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "찾아 바꾸기");
  panel.innerHTML = `
    <div class="fr-head">
      <span class="fr-grip" aria-hidden="true"></span>
      <strong class="fr-title">찾아 바꾸기</strong>
      <div class="seg-mini fr-mode" role="tablist"><button type="button" data-mode="find">찾기</button><button type="button" data-mode="replace">바꾸기</button></div>
      <button type="button" class="fr-x" data-fr="close" title="닫기 (Esc)" aria-label="닫기">${icon("close")}</button>
    </div>
    <div class="fr-body">
      <label class="fr-lab" for="fr-q">찾을 내용</label>
      <div class="fr-line">
        <div class="fr-input"><span class="fr-ico">${icon("search")}</span><input id="fr-q" type="text" spellcheck="false" autocomplete="off" placeholder="찾을 말"><output id="fr-count"></output><button type="button" class="fr-drop" data-fr="qhist" title="최근 찾은 말">${icon("chevronDown")}</button></div>
        <button type="button" class="fr-tool" data-fr="fmt" title="찾을 서식">${BINO}</button>
      </div>
      <div class="fr-chips" id="fr-chips"></div>
      <div class="fr-rep">
        <label class="fr-lab" for="fr-r">바꿀 내용</label>
        <div class="fr-line">
          <div class="fr-input"><span class="fr-ico">${icon("swap")}</span><input id="fr-r" type="text" spellcheck="false" autocomplete="off" placeholder="바꿀 말 (비우면 지워요)"><button type="button" class="fr-drop" data-fr="rhist" title="최근 바꾼 말">${icon("chevronDown")}</button></div>
          <span class="fr-tool ghost"></span>
        </div>
      </div>
      <div class="fr-sec">선택 사항</div>
      <div class="fr-opts">${OPTS.map(([k, l, t]) => `<label class="fr-check" title="${esc(t)}" data-opt="${k}"><input type="checkbox" data-opt="${k}"><i>${icon("check")}</i><span>${esc(l)}</span></label>`).join("")}</div>
      <div class="fr-sec">찾을 방향</div>
      <div class="seg-mini grow fr-dir" role="radiogroup">${[["down", "아래로"], ["up", "위로"], ["all", "문서 전체"]].map(([k, l]) => `<button type="button" data-dir="${k}">${l}</button>`).join("")}</div>
      <div class="fr-note" id="fr-note" aria-live="polite"></div>
    </div>
    <div class="fr-foot">
      <button type="button" class="btn fr-onlyrep" data-fr="replace" title="바꾸기 (바꿀 내용에서 Enter)">바꾸기</button>
      <button type="button" class="btn fr-onlyrep" data-fr="all">모두 바꾸기</button>
      <span class="fr-grow"></span>
      <button type="button" class="btn fr-prev" data-fr="prev" title="반대 방향으로 (Shift+Enter · Shift+F3)">${icon("chevronUp")}</button>
      <button type="button" class="btn primary" data-fr="next" title="다음 찾기 (Enter · F3)">다음 찾기</button>
    </div>`;
  document.body.append(panel);

  function syncUI() {
    panel.dataset.mode = st.mode;
    panel.querySelector(".fr-title").textContent = st.mode === "replace" ? "찾아 바꾸기" : "찾기";
    panel.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === st.mode));
    panel.querySelectorAll("[data-dir]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.dir === st.dir));
    for (const [k] of OPTS) {
      const box = panel.querySelector(`input[data-opt="${k}"]`);
      box.checked = !!st.opts[k];
      const lab = box.closest(".fr-check");
      lab.classList.toggle("on", !!st.opts[k]);
      const off = k === "josa" && st.mode !== "replace";
      lab.classList.toggle("dim", off);
    }
    panel.querySelector(".fr-prev .ic")?.replaceWith(document.createRange().createContextualFragment(icon(st.dir === "up" ? "chevronDown" : "chevronUp")));
    const f = st.fmt;
    const chips = [f.bold != null && ["bold", f.bold ? "진하게" : "진하게 아님"], f.italic != null && ["italic", f.italic ? "기울임" : "기울임 아님"], f.underline != null && ["underline", f.underline ? "밑줄" : "밑줄 아님"], f.color && ["color", "글자 색"]].filter(Boolean);
    $("fr-chips").innerHTML = chips.map(([k, l]) => `<button type="button" class="fr-chip" data-chip="${k}" title="이 서식 조건 빼기">${k === "color" ? `<i style="background:${esc(f.color)}"></i>` : ""}${esc(l)}<span>${icon("close")}</span></button>`).join("");
    $("fr-chips").hidden = !chips.length;
    panel.querySelector("[data-fr=fmt]").classList.toggle("on", !!chips.length);
  }

  function place() {
    const saved = LS("mg.find.pos", null);
    const w = panel.offsetWidth || 380, h = panel.offsetHeight || 460;
    let x, y;
    if (saved) { x = saved.x; y = saved.y; }
    else {
      const c = canvas.getBoundingClientRect();
      x = c.right - w - 26; y = c.top + 14;
    }
    x = Math.max(8, Math.min(window.innerWidth - w - 8, x));
    y = Math.max(8, Math.min(window.innerHeight - h - 8, y));
    panel.style.left = `${x}px`;
    panel.style.top = `${y}px`;
  }

  function open(replace = false, given = "") {
    const wasOpen = st.open;
    st.open = true;
    st.mode = replace ? "replace" : "find";
    panel.hidden = false;
    if (!wasOpen) { panel.classList.remove("leaving"); panel.classList.add("entering"); setTimeout(() => panel.classList.remove("entering"), 450); }
    syncUI();
    place();
    const r = MG.ui.lastRange;
    const picked = given || (r && !r.collapsed && editor.contains(r.startContainer) ? r.toString().trim() : "");
    if (picked && !picked.includes("\n") && picked.length <= 120) $("fr-q").value = picked;
    st.wrapPending = false;
    note("");
    compute();
    if (st.matches.length && st.cur < 0) previewFromCaret();
    const target = replace && $("fr-q").value ? $("fr-r") : $("fr-q");
    target.focus();
    target.select();
  }
  function close(selectCurrent = true) {
    if (!st.open) return;
    st.open = false;
    clearTimeout(qTimer); qTimer = 0;
    clearTimeout(mTimer);
    const cur = st.matches[st.cur];
    panel.classList.add("leaving");
    setTimeout(() => { if (!st.open) { panel.hidden = true; panel.classList.remove("leaving"); } }, 180);
    CSS.highlights?.delete("find-all");
    CSS.highlights?.delete("find-current");
    if (selectCurrent) {
      editor.focus({ preventScroll: true });
      if (cur) MG.selectRange(cur.r); else MG.restoreRange();
    }
    st.matches = []; st.cur = -1;
  }

  // ---------------------------------------------------------------- 사용자 입력
  let qTimer = 0;
  // 입력 직후 120ms 안에 바꾸기를 눌러도 이전 검색 결과를 고치지 않는다.
  function flushQuery() {
    if (!qTimer) return;
    clearTimeout(qTimer); qTimer = 0;
    st.wrapPending = false;
    note("");
    st.cur = -1;
    compute();
    if (st.matches.length) previewFromCaret();
  }
  $("fr-q").addEventListener("input", () => {
    clearTimeout(qTimer);
    qTimer = setTimeout(flushQuery, 120);
  });
  panel.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      if (e.target.id === "fr-r" && !e.shiftKey) replaceOne();
      else dirStep(e.shiftKey);
      return;
    }
    if (e.key === "F3") { e.preventDefault(); dirStep(e.shiftKey); }
  });
  panel.addEventListener("pointerdown", (e) => { if (e.target.closest("button") && !e.target.closest(".fr-head")) e.preventDefault(); });
  panel.addEventListener("click", (e) => {
    const b = e.target.closest("button, input[type=checkbox]");
    if (!b) return;
    if (b.dataset.mode) {
      st.mode = b.dataset.mode;
      syncUI();
      compute();
      if (st.mode === "replace") $("fr-r").focus(); else $("fr-q").focus();
      return;
    }
    if (b.dataset.dir) { st.dir = b.dataset.dir; st.wrapPending = false; saveOpts(); syncUI(); previewFromCaret(); return; }
    if (b.matches("input[data-opt]")) {
      const k = b.dataset.opt;
      st.opts[k] = b.checked;
      if (k === "wild" && b.checked && st.opts.jamo) st.opts.jamo = false;
      if (k === "jamo" && b.checked && st.opts.wild) st.opts.wild = false;
      saveOpts(); syncUI(); st.cur = -1; compute();
      if (st.matches.length) previewFromCaret();
      return;
    }
    if (b.dataset.chip) { st.fmt[b.dataset.chip] = null; syncUI(); st.cur = -1; compute(); return; }
    const k = b.dataset.fr;
    if (k === "close") close();
    else if (k === "next") dirStep(false);
    else if (k === "prev") dirStep(true);
    else if (k === "replace") replaceOne();
    else if (k === "all") replaceAll();
    else if (k === "qhist" || k === "rhist") {
      const list = hist(k === "qhist" ? "mg.find.hist" : "mg.find.rhist");
      const input = $(k === "qhist" ? "fr-q" : "fr-r");
      MG.showMenu(b, list.length ? list.map((v) => ({ label: v, run: () => { input.value = v; input.dispatchEvent(new Event("input")); input.focus(); } })) : [{ label: "아직 없어요", disabled: true }], { title: k === "qhist" ? "최근 찾은 말" : "최근 바꾼 말" });
    } else if (k === "fmt") fmtMenu(b);
  });
  function fmtMenu(anchor) {
    const f = st.fmt;
    const cyc = (key) => { f[key] = f[key] == null ? true : f[key] ? false : null; syncUI(); st.cur = -1; compute(); };
    const tag = (v) => (v == null ? "상관없음" : v ? "있음" : "없음");
    MG.showMenu(anchor, [
      { label: `진하게 · ${tag(f.bold)}`, icon: "format", run: () => cyc("bold") },
      { label: `기울임 · ${tag(f.italic)}`, icon: "format", run: () => cyc("italic") },
      { label: `밑줄 · ${tag(f.underline)}`, icon: "format", run: () => cyc("underline") },
      { label: f.color ? "글자 색 바꾸기…" : "글자 색…", icon: "brush", run: () => window.MGColor?.open(anchor, { kind: "text", value: f.color || "#d70015", onPick: (c) => { f.color = c; syncUI(); st.cur = -1; compute(); } }) },
      "-",
      { label: "서식 조건 모두 빼기", icon: "close", disabled: f.bold == null && f.italic == null && f.underline == null && !f.color, run: () => { st.fmt = { bold: null, italic: null, underline: null, color: null }; syncUI(); st.cur = -1; compute(); } },
    ], { title: "찾을 서식 (누를 때마다 있음 → 없음 → 상관없음)" });
  }
  // 머리를 끌어 옮긴다
  panel.querySelector(".fr-head").addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    e.preventDefault();
    const r = panel.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    panel.classList.add("dragging");
    const move = (ev) => {
      const x = Math.max(8, Math.min(window.innerWidth - r.width - 8, ev.clientX - dx));
      const y = Math.max(8, Math.min(window.innerHeight - 60, ev.clientY - dy));
      panel.style.left = `${x}px`; panel.style.top = `${y}px`;
    };
    const up = () => {
      panel.classList.remove("dragging");
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      localStorage.setItem("mg.find.pos", JSON.stringify({ x: parseFloat(panel.style.left), y: parseFloat(panel.style.top) }));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });
  panel.querySelector(".fr-head").addEventListener("dblclick", (e) => { if (e.target.closest("button")) return; localStorage.removeItem("mg.find.pos"); place(); });
  window.addEventListener("resize", () => { if (st.open) place(); });

  // 문서가 바뀌면(직접 고치기·불러오기·되돌리기) 다시 센다
  let mTimer = 0;
  new MutationObserver(() => {
    if (!st.open || st.applying) return;
    st.stale = true;
    clearTimeout(mTimer);
    mTimer = setTimeout(() => { if (st.open && !st.applying) compute(); }, 260);
  }).observe(editor, { childList: true, subtree: true, characterData: true, attributeFilter: ["data-formula", "contenteditable"] });

  // F3 / Shift+F3: 창이 닫혀 있어도 마지막 찾은 말로
  document.addEventListener("keydown", (e) => {
    if (e.key !== "F3" || e.ctrlKey || e.altKey) return;
    if (panel.contains(e.target)) return;
    e.preventDefault();
    if (!st.open) { const last = hist("mg.find.hist")[0]; MG.rememberRange(); open(false, last || ""); if (!last) return; }
    dirStep(e.shiftKey);
  });

  syncUI();
  window.MGFind = { open, close, isOpen: () => st.open, next: () => dirStep(false), prev: () => dirStep(true), replaceOne, replaceAll, writeRange: write, compute, findInText, get state() { return st; } };
})();
