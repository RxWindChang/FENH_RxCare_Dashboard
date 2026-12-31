/**
 * 亞東藥學部 藥事照護組 Dashboard 資料端點
 *
 * 回傳：
 *   indicators：照護組行政 › 照護組指標
 *   groups：    2026照護組業務量填寫 › 群組月彙總
 *   persons：   2026照護組業務量填寫 › 儀表板資料（個人逐月，只留有填報的列）
 *   board：     班表/假表/會議時間 公告 › 當月與下月班表、休假、照護組會議、晨會（藥學部會議）、
 *               實習生排程、宣達事項（工作表依名稱自動找最新的一張）
 *   votes：     照護組行政 › 組內教學：PGY 每月票選優良指導老師的年度統計
 *               （只回傳老師層級的彙總，不含 PGY 姓名與個別選票）
 *
 * 評鑑評核：?evals=1&from=&to= 查詢評核紀錄；POST 送出評核（見檔案最後的「評鑑評核」段落）。
 * 聚餐點餐：?dinner=1 讀取點餐資料；POST action:'dinner' 寫入（見檔案最後的「聚餐點餐」段落）。
 *
 * 網頁以 <網頁應用程式網址>?p=<密碼> 呼叫。
 * 密碼存在「專案設定 › 指令碼屬性」的 PASSWORD，不寫在程式碼裡
 * （這份程式碼放在公開的 GitHub repo，寫進來任何人都看得到）。
 */

const SOURCES = {
  indicators: { id: '1OpRQ2XZCuPOCy2e6MHboPtww19knVDN4LiL7XOciE_o', sheet: '照護組指標' },
  groups: { id: '1HFfeTxY28hMSETGyyU2Zuf7zwfe90gqWkKQSekCprWg', sheet: '群組月彙總' },
  persons: { id: '1HFfeTxY28hMSETGyyU2Zuf7zwfe90gqWkKQSekCprWg', sheet: '儀表板資料', trim: true },
};

// 班表/假表/會議時間 公告
const BOARD_ID = '1DWR-cish-CPCX2cDxibjfDXhOWd-WFBEu37vFySJVR0';
const TZ = 'Asia/Taipei';

// 「儀表板資料」中只供公式定位用的欄位，不傳到網頁
const HELPER_COLUMNS = ['來源工作表', '區塊起始列', '區塊列數', '月份欄'];

// 快取秒數：30 分鐘內開啟都直接用快取，不必重讀試算表（網頁按「立即更新」才會強制重讀）。設為 0 則每次都即時讀取。
const CACHE_SECONDS = 1800;
// 改版時換這個字串，舊版程式留下的快取就不會被讀到
const CACHE_VERSION = 'v8';

// 防止猜密碼：10 分鐘內累計錯誤達此次數，就暫停所有登入 10 分鐘。
const MAX_FAILS = 30;
const LOCK_SECONDS = 600;

function doGet(e) {
  // 沒有帶密碼參數＝直接用瀏覽器開這個網址：回傳 Dashboard 網頁本身（給連不到 github.io 的電腦使用）
  // ?page=resources / ?page=vpa：臨床資源頁與 TDM 計算器（同樣由 GitHub 取得後轉送，給連不到 github.io 的電腦）
  if (e && e.parameter && e.parameter.page) return subpage_(String(e.parameter.page));
  if (!e || !e.parameter || e.parameter.p == null) return page_();
  const cache = CacheService.getScriptCache();
  const bad = checkPw_(e.parameter.p);
  if (bad) return json_({ ok: false, error: bad });

  // 聚餐點餐：讀取全部點餐資料（不快取）
  if (e.parameter.dinner) {
    try { return json_(dinnerState_()); }
    catch (err) { return json_({ ok: false, error: String(err && err.message || err) }); }
  }

  // 評鑑評核：查詢評核紀錄（不快取）
  if (e.parameter.evals) {
    try { return json_(evalList_(e.parameter.from, e.parameter.to, e.parameter.nosig === '1')); }
    catch (err) { return json_({ ok: false, error: String(err && err.message || err) }); }
  }

  // 歷史班表：?roster=yyyymm 只回傳那個月的班表（網頁切換月份時才讀，不放進主資料以免太大）
  if (e.parameter.roster) {
    try { return json_(rosterOf_(String(e.parameter.roster), e.parameter.fresh === '1')); }
    catch (err) { return json_({ ok: false, error: String(err && err.message || err) }); }
  }

  const fresh = e && e.parameter && e.parameter.fresh === '1';
  if (CACHE_SECONDS > 0 && !fresh) {
    const hit = cacheGet_(cache);
    if (hit) return ContentService.createTextOutput(hit).setMimeType(ContentService.MimeType.JSON);
  }
  let text;
  try { text = build_(); } catch (err) { return json_({ ok: false, error: String(err && err.message || err) }); }
  if (CACHE_SECONDS > 0) cachePut_(cache, text);
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
}

/**
 * 備用網址：由 Google 伺服器去 GitHub 取最新的 Dashboard 網頁，再從 script.google.com 送給瀏覽器。
 * 網頁內容永遠與 GitHub 版相同，更新網站後這裡不用改；網頁本身不含任何資料或密碼。
 */
const PAGE_URL = 'https://rxwindchang.github.io/FENH_RxCare_Dashboard/';
// 網頁快取的版本代號：改動這裡就會立刻改抓 GitHub 最新網頁（不必等 10 分鐘）
const PAGE_CACHE = 'page_v2';
function page_() {
  const cache = CacheService.getScriptCache();
  let html = null;
  const n = Number(cache.get(PAGE_CACHE + '_n') || 0);
  if (n) {
    const keys = []; for (let i = 0; i < n; i++) keys.push(PAGE_CACHE + '_' + i);
    const got = cache.getAll(keys);
    if (!keys.some((k) => got[k] == null)) html = keys.map((k) => got[k]).join('');
  }
  if (!html) {
    const t = Date.now();
    const res = UrlFetchApp.fetch(PAGE_URL + '?t=' + t, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return HtmlService.createHtmlOutput('<p>暫時無法取得網頁（' + res.getResponseCode() + '），請稍後再試。</p>');
    html = res.getContentText('UTF-8');
    const cfg = UrlFetchApp.fetch(PAGE_URL + 'config.js?t=' + t, { muteHttpExceptions: true }).getContentText('UTF-8');
    // 這裡沒有 config.js 檔案，改成直接內嵌
    html = html.replace(/<script>[^<]*?\n?document\.write\('<script src="config\.js[^<]*<\\\/script>'\);<\/script>/, '<script>' + cfg + '<\/script>');
    if (html.indexOf('config.js?v=') >= 0) html = html.replace(/document\.write\('<script src="config\.js\?v=' \+ Date\.now\(\) \+ '"><\\\/script>'\);/, cfg);
    try {
      const size = 90000, parts = {}, m = Math.ceil(html.length / size);
      for (let i = 0; i < m; i++) parts[PAGE_CACHE + '_' + i] = html.slice(i * size, (i + 1) * size);
      parts[PAGE_CACHE + '_n'] = String(m);
      cache.putAll(parts, 600);
    } catch (err) { /* 快取失敗時略過 */ }
  }
  const out = HtmlService.createHtmlOutput(html)
    .setTitle('亞東藥學部 藥事照護組 Dashboard')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  // 分頁小圖示：網址必須以 .png 結尾（不能帶 ?v= 參數）；設定失敗也不影響網頁顯示
  try { out.setFaviconUrl(PAGE_URL + 'favicon-v2.png'); } catch (err) {}
  return out;
}

/** 臨床資源頁與工具頁：不含任何資料，不需密碼。網頁內以 window.EXEC_URL 判斷連結要指回這個網址。 */
const SUBPAGES = { resources: { path: 'resources.html', title: '臨床資源｜藥事照護組' },
  eval: { path: 'eval/index.html', title: '評鑑評核｜藥事照護組' }, evalinhaler: { path: 'eval/inhaler.html', title: '吸入劑衛教評核｜評鑑評核' },
  evalinsulin: { path: 'eval/insulin.html', title: '筆型胰島素注射技術｜評鑑評核' }, evalcva: { path: 'eval/cva.html', title: 'CVA 衛教評核｜評鑑評核' },
  evalexport: { path: 'eval/export.html', title: '評核表下載｜評鑑評核' }, dinner: { path: 'dinner/index.html', title: '聚餐點餐｜藥事照護組' },asm: { path: 'tdm/asm.html', title: 'ASM TDM Calculator｜抗癲癇藥 藥物療效濃度監測', icon: 'tdm/asm-icon.png' }, vpa: { path: 'tdm/valproic-acid.html', title: 'Valproic Acid TDM Calculator', icon: 'tdm/vpa-icon.png' }, vpaguide: { path: 'tdm/valproic-acid-guide.html', title: 'VPA TDM Calculator 使用說明書', icon: 'tdm/vpa-icon.png' }, amdc: { path: 'dose/amdc.html', title: 'Anti-Microbial Dose Calculator (AMDC)', icon: 'dose/amdc-icon.png' }, ccmc: { path: 'dose/ccmc.html', title: 'Critical Care Medication Calculator (CCMC)', icon: 'dose/ccmc-icon.png' } };
function subpage_(name) {
  const sp = SUBPAGES[name];
  if (!sp) return HtmlService.createHtmlOutput('<p>找不到這個頁面。</p>');
  const cache = CacheService.getScriptCache();
  const key = PAGE_CACHE + '_sub_' + name;
  let html = null;
  const n = Number(cache.get(key + '_n') || 0);
  if (n) {
    const keys = []; for (let i = 0; i < n; i++) keys.push(key + '_' + i);
    const got = cache.getAll(keys);
    if (!keys.some((k) => got[k] == null)) html = keys.map((k) => got[k]).join('');
  }
  if (!html) {
    const res = UrlFetchApp.fetch(PAGE_URL + sp.path + '?t=' + Date.now(), { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return HtmlService.createHtmlOutput('<p>暫時無法取得網頁（' + res.getResponseCode() + '），請稍後再試。</p>');
    html = res.getContentText('UTF-8');
    try {
      const size = 90000, parts = {}, m = Math.ceil(html.length / size);
      for (let i = 0; i < m; i++) parts[key + '_' + i] = html.slice(i * size, (i + 1) * size);
      parts[key + '_n'] = String(m);
      cache.putAll(parts, 600);
    } catch (err) { /* 快取失敗時略過 */ }
  }
  // getUrl() 對網域帳號會回傳 /a/macros/網域/… 的網址，未登入該網域的人打不開，改成一般網址
  const exec = ScriptApp.getService().getUrl().replace(/\/a\/macros\/[^/]+\//, '/macros/');
  html = html.replace('<head>', '<head><script>window.EXEC_URL=' + JSON.stringify(exec) + ';<\/script>');
  const out = HtmlService.createHtmlOutput(html)
    .setTitle(sp.title)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  // 分頁小圖示（網址必須以 .png 結尾；失敗時略過）
  try { out.setFaviconUrl(PAGE_URL + (sp.icon || 'favicon-v2.png')); } catch (err) {}
  return out;
}

/** 讀取所有試算表，組成網頁要的資料（JSON 字串）。 */
function build_() {
  const payload = { ok: true, updated: new Date().toISOString() };
  for (const name in SOURCES) {
    const s = SOURCES[name];
    const sheet = SpreadsheetApp.openById(s.id).getSheetByName(s.sheet);
    if (!sheet) throw new Error('找不到工作表：' + s.sheet);
    const values = sheet.getDataRange().getDisplayValues();
    payload[name] = s.trim ? trim_(values) : values;
  }
  try {
    payload.board = board_();
  } catch (err) {
    payload.board = { error: String(err && err.message || err) };
  }
  try {
    payload.votes = votes_();
  } catch (err) {
    payload.votes = { error: String(err && err.message || err) };
  }
  return JSON.stringify(payload);
}

/* ======================= PGY 票選優良指導老師 =======================
 * 選票：「照護組行政 › 組內教學」。PGY 姓名那一列是受訓第 1 個月，往下每列晚一個月；
 *       C 欄有寫 yyyy/mm 的列以該月份為準。最佳老師 1–5 不分順位，都計 1 票。
 * 當月 Mentor：「yyyymm班表」的「PGY_初階訓練排序」，格式為「PGY 姓名-第幾個月 (yyyy/mm)」；
 *       同一區寫成「老師姓名 (yyyy/mm)」的儲存格是新進老師的帶訓月份，當作加入照護組的月份；
 *       「yyyymm○○外訓抵免」是該老師以院外代訓抵免一次 Mentor 輪序，在明細表加註。
 * 明年要換年度時，改 VOTES_YEAR 即可（網頁標籤的年度文字也要一起改）。
 */
const VOTES_YEAR = 2026;

function votes_() {
  const ss = SpreadsheetApp.openById(SOURCES.indicators.id);
  const teach = ss.getSheetByName('組內教學');
  if (!teach) throw new Error('找不到工作表：組內教學');
  const names = [(VOTES_YEAR + 1) + '01班表', VOTES_YEAR + '12班表'];
  const plan = names.map((n) => ss.getSheetByName(n)).filter(Boolean)[0];
  if (!plan) throw new Error('找不到工作表：' + names.join('、'));
  return tallyVotes_(teach.getDataRange().getDisplayValues(), plan.getDataRange().getDisplayValues(), VOTES_YEAR);
}

/** 只做計算，不讀試算表：teach＝組內教學、plan＝班表，都是二維字串陣列。 */
function tallyVotes_(teach, plan, year) {
  const cell = (r, i) => String(r && r[i] != null ? r[i] : '').trim();
  const YM = /^(\d{4})\/(\d{1,2})$/;
  const idx = (y, m) => Number(y) * 12 + Number(m) - 1;

  // 1) 選票
  const h = teach.findIndex((r) => cell(r, 0) === 'PGY');
  if (h < 0) throw new Error('「組內教學」找不到標題列（A 欄為 PGY）');
  const cols = teach[h].map((c, i) => (/^最佳老師/.test(String(c).trim()) ? i : -1)).filter((i) => i >= 0);
  const cTerm = teach[h].findIndex((c) => String(c).trim() === '受訓起迄');
  if (!cols.length || cTerm < 0) throw new Error('「組內教學」找不到「最佳老師」或「受訓起迄」欄');
  const ballots = [];
  let who = null, start = null, offset = 0;
  for (let r = h + 1; r < teach.length; r++) {
    const name = cell(teach[r], 0).split(/\s+/)[0];
    if (name) {
      const t = cell(teach[r], cTerm).match(/^(\d{4})\/(\d{1,2})\s*-/);
      who = name; start = t ? idx(t[1], t[2]) : null; offset = 0;
    } else offset++;
    const picks = cols.map((c) => cell(teach[r], c)).filter((v, i, a) => v && a.indexOf(v) === i);
    if (!picks.length) continue;
    const label = cell(teach[r], cTerm).match(YM);
    const at = label ? idx(label[1], label[2]) : (start == null ? null : start + offset);
    if (at != null) ballots.push({ who: who, at: at, picks: picks });
  }
  const inYear = (y) => ballots.filter((b) => Math.floor(b.at / 12) === y);
  const now = inYear(year), old = inYear(year - 1);

  // 2) 當月 Mentor 與新進老師的加入月份
  const p0 = plan.findIndex((r) => cell(r, 0).indexOf('PGY_初階訓練排序') === 0);
  if (p0 < 0) throw new Error('班表找不到「PGY_初階訓練排序」');
  const mentor = {}, joined = {}, waived = {};
  for (let r = p0 + 1; r < plan.length; r++) {
    const t = cell(plan[r], 0).match(/^([\u4e00-\u9fff]{2,4})\s*\([A-Z]\)/);
    if (!t) continue;
    for (let c = 1; c < plan[r].length; c++) {
      const v = cell(plan[r], c);
      const m = v.match(/([\u4e00-\u9fff]{2,4})[-_]\d\s*(?:on\s*)?\(?(\d{4})\/(\d{1,2})/);
      if (m) { mentor[m[1] + '|' + idx(m[2], m[3])] = t[1]; continue; }
      const j = v.match(/^([\u4e00-\u9fff]{2,4})\s*\((\d{4})\/(\d{1,2})\)$/);
      if (j) { joined[j[1]] = idx(j[2], j[3]); continue; }
      const w = v.match(/^(\d{4})(\d{2})\s*(.*抵免.*)$/);
      if (w && Number(w[1]) === year) (waived[t[1]] = waived[t[1]] || {})[w[1] + '/' + w[2]] = w[3].trim();
    }
  }

  // 3) 彙總到老師層級
  const count = (list) => { const o = {}; list.forEach((b) => b.picks.forEach((t) => { o[t] = (o[t] || 0) + 1; })); return o; };
  const cur = count(now), prev = count(old);
  const monthBallots = [];
  for (let m = 0; m < 12; m++) monthBallots.push(now.filter((b) => b.at % 12 === m).length);
  const distinct = (a) => a.filter((v, i) => a.indexOf(v) === i).length;
  const teachers = Object.keys(cur).map((t) => {
    const mine = now.filter((b) => mentor[b.who + '|' + b.at] === t);
    const monthly = [];
    for (let m = 0; m < 12; m++) monthly.push(now.filter((b) => b.at % 12 === m && b.picks.indexOf(t) >= 0).length);
    const j = joined[t] != null && Math.floor(joined[t] / 12) === year ? joined[t] % 12 : null;
    return { name: t, votes: cur[t], monthly: monthly, mentorMonths: mine.length,
      mentorVotes: mine.filter((b) => b.picks.indexOf(t) >= 0).length,
      joined: j == null ? null : j + 1,
      ballots: monthBallots.reduce((s, n, m) => s + (j == null || m >= j ? n : 0), 0),
      waived: Object.keys(waived[t] || {}).sort().map((m) => ({ month: m, text: waived[t][m] })),
      prev: prev[t] || 0 };
  }).sort((a, b) => b.votes - a.votes);
  return { year: year, ballots: now.length, votes: now.reduce((s, b) => s + b.picks.length, 0),
    pgy: distinct(now.map((b) => b.who)), prevBallots: old.length, monthBallots: monthBallots, teachers: teachers };
}

/** 由定時觸發每 30 分鐘執行：先把資料讀好放進快取，大家開網頁時就不用等。 */
function warm() {
  cachePut_(CacheService.getScriptCache(), build_());
}

/** 執行一次即可：建立「每 30 分鐘執行 warm」的定時觸發（重複執行不會重複建立）。 */
function setupTrigger() {
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'warm').forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('warm').timeBased().everyMinutes(30).create();
  warm();
  Logger.log('已設定每 30 分鐘預先讀取資料。');
}

/** 班表/假表/會議時間 公告：依工作表名稱找出要用的那幾張。 */
function board_() {
  const ss = SpreadsheetApp.openById(BOARD_ID);
  const now = new Date();
  const ym = Utilities.formatDate(now, TZ, 'yyyyMM');
  const next = Utilities.formatDate(new Date(now.getFullYear(), now.getMonth() + 1, 15), TZ, 'yyyyMM');
  const sheets = ss.getSheets().filter((sh) => !sh.isSheetHidden());
  const pick = (re) => sheets
    .map((sh) => ({ sh: sh, m: sh.getName().match(re) }))
    .filter((x) => x.m)
    .map((x) => ({ sh: x.sh, ym: x.m[1] }));
  const read = (sh, cols) => {
    const r = sh.getDataRange();
    const n = cols ? Math.min(cols, r.getNumColumns()) : r.getNumColumns();
    return clean_(sh.getRange(1, 1, r.getNumRows(), n).getDisplayValues());
  };
  const latest = (list) => {
    const ok = list.filter((x) => x.ym <= ym).sort((a, b) => (a.ym < b.ym ? 1 : -1));
    return ok[0] || list.sort((a, b) => (a.ym < b.ym ? 1 : -1))[0];
  };
  const byPrefix = (p) => sheets.filter((sh) => sh.getName().indexOf(p) === 0)[0];

  const out = { today: Utilities.formatDate(now, TZ, 'yyyy-MM-dd'), rosters: [] };

  // 班表：本月與下月（有的話）
  const ros = pick(/^(\d{6})班表/);
  [ym, next].forEach((m) => {
    const hit = ros.filter((x) => x.ym === m)[0];
    if (hit) out.rosters.push({ ym: m, title: hit.sh.getName(), values: read(hit.sh, 13) });
  });
  if (!out.rosters.length && ros.length) {
    const l = latest(ros);
    out.rosters.push({ ym: l.ym, title: l.sh.getName(), values: read(l.sh, 13) });
  }
  // 所有可切換的班表月份（新到舊）；內容由 ?roster=yyyymm 另外讀取
  // （舊月份的分頁常被隱藏，所以這裡連隱藏的分頁也算進去）
  out.rosterMonths = ss.getSheets().map((sh) => (sh.getName().match(/^(\d{6})班表/) || [])[1]).filter(Boolean)
    .filter((m, i, a) => a.indexOf(m) === i).sort().reverse();

  // 休假：最新一張（滾動式紀錄，只取 A–E：日期、星期、休假×2、備註）
  const lv = pick(/^(\d{6})休假/);
  if (lv.length) {
    const l = latest(lv);
    const values = read(l.sh, 5);
    out.leave = { title: l.sh.getName(), values: values, marks: marks_(l.sh, values) };
  }

  // 照護組會議：最新一張「yyyymm會議」（A–E）
  const mt = pick(/^(\d{6})會議/);
  if (mt.length) { const l = latest(mt); out.careMeetings = { title: l.sh.getName(), values: read(l.sh, 5) }; }

  // 藥學部會議（晨會）（A–F）
  const am = byPrefix('晨會座長參加序');
  if (am) out.deptMeetings = { title: am.getName(), values: read(am, 6) };

  // 實習生排程
  const it = byPrefix('實習生排程');
  if (it) out.interns = { title: it.getName(), values: read(it) };

  // 宣達事項（A–D：公告日期、類別、主旨、PGY須讀）
  const an = byPrefix('宣達事項');
  if (an) out.announcements = { title: an.getName(), values: read(an, 4) };

  // 當月壽星（照護組行政 › 照護組成員生日）：只回傳姓名、星座、今天是否生日，不傳生日日期
  try { out.birthdays = birthdays_(now); }
  catch (err) { out.birthdays = { month: now.getMonth() + 1, people: [], error: String(err && err.message || err) }; }

  return out;
}

const ZODIAC_ = [['摩羯', 120], ['水瓶', 219], ['雙魚', 321], ['牡羊', 420], ['金牛', 521], ['雙子', 622], ['巨蟹', 723], ['獅子', 823], ['處女', 923], ['天秤', 1024], ['天蠍', 1123], ['射手', 1222]];
function zodiacOf_(m, d) { const k = m * 100 + d; for (let i = 0; i < ZODIAC_.length; i++) if (k < ZODIAC_[i][1]) return ZODIAC_[i][0]; return '摩羯'; }

/** 當月壽星：讀「照護組成員生日」的姓名、生日（yyyy/mm/dd 或 mm/dd）、星座欄；生日日期不回傳到網頁。 */
function birthdays_(now) {
  const m = Number(Utilities.formatDate(now, TZ, 'M')), d = Number(Utilities.formatDate(now, TZ, 'd'));
  const out = { month: m, people: [] };
  const sh = SpreadsheetApp.openById(SOURCES.indicators.id).getSheetByName('照護組成員生日');
  if (!sh) return out;
  const v = sh.getDataRange().getDisplayValues();
  const h = (v[0] || []).map((x) => String(x).replace(/\s/g, ''));
  const iN = h.indexOf('姓名'), iB = h.indexOf('生日'), iZ = h.indexOf('星座');
  if (iN < 0 || iB < 0) return out;
  for (let r = 1; r < v.length; r++) {
    const name = String(v[r][iN] || '').trim();
    const mt = String(v[r][iB] || '').trim().match(/(\d{1,2})\s*[\/\-.月]\s*(\d{1,2})\s*日?$/);
    if (!name || !mt) continue;
    const bm = Number(mt[1]), bd = Number(mt[2]);
    if (bm !== m) continue;
    const z = (iZ >= 0 && String(v[r][iZ] || '').replace(/[座\s]/g, '')) || zodiacOf_(bm, bd);
    out.people.push({ name: name, zodiac: z, today: bd === d });
  }
  out.people.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant-TW-u-co-stroke'));
  return out;
}

/**
 * 刪除線／底線：回傳 { "列,欄": [[起, 迄, "s"|"u"|"su"], ...] }，位置以去掉前後空白後的文字計算。
 * 整格套用與只套用部分文字都看得到；沒有格式的儲存格不列出。
 */
function marks_(sh, values) {
  const out = {};
  const nr = values.length;
  const nc = values.reduce((m, r) => Math.max(m, r.length), 0);
  if (!nr || !nc) return out;
  const range = sh.getRange(1, 1, nr, nc);
  const lines = range.getFontLines();
  const rich = range.getRichTextValues();
  for (let r = 0; r < nr; r++) {
    for (let c = 0; c < nc; c++) {
      const text = String((values[r] || [])[c] || '');
      if (!text.trim()) continue;
      const lead = text.length - text.replace(/^\s+/, '').length;
      const len = text.trim().length;
      const runs = [];
      const whole = lines[r][c];
      if (whole === 'line-through' || whole === 'underline') runs.push([0, len, whole === 'line-through' ? 's' : 'u']);
      const rt = rich[r] && rich[r][c];
      if (rt && rt.getText() === text) {
        rt.getRuns().forEach((run) => {
          const st = run.getTextStyle();
          const f = (st.isStrikethrough() ? 's' : '') + (st.isUnderline() && !run.getLinkUrl() ? 'u' : '');
          if (!f) return;
          const a = Math.max(0, run.getStartIndex() - lead), b = Math.min(len, run.getEndIndex() - lead);
          if (b > a) runs.push([a, b, f]);
        });
      }
      if (runs.length) out[r + ',' + c] = runs;
    }
  }
  return out;
}

/** 拿掉 e-mail 與員工編號，並去掉尾端空白列。 */
function clean_(values) {
  const email = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  const rows = values.map((r) => r.map((c) => {
    const s = String(c);
    if (/^F\d{4}$/.test(s.trim())) return '';
    return s.replace(email, '');
  }));
  let end = rows.length;
  while (end > 0 && rows[end - 1].every((c) => String(c).trim() === '')) end--;
  return rows.slice(0, end).map((r) => {
    let k = r.length;
    while (k > 0 && String(r[k - 1]).trim() === '') k--;
    return r.slice(0, k);
  });
}

/** 快取：單一項目上限約 100KB，所以切成多段存放。 */
function cachePut_(cache, text) {
  try {
    const size = 90000, parts = {};
    const n = Math.ceil(text.length / size);
    for (let i = 0; i < n; i++) parts[CACHE_VERSION + '_' + i] = text.slice(i * size, (i + 1) * size);
    parts[CACHE_VERSION + '_n'] = String(n);
    cache.putAll(parts, CACHE_SECONDS + 600);
  } catch (err) { /* 快取失敗時略過，下次直接讀試算表 */ }
}

function cacheGet_(cache) {
  const n = Number(cache.get(CACHE_VERSION + '_n') || 0);
  if (!n) return null;
  const keys = [];
  for (let i = 0; i < n; i++) keys.push(CACHE_VERSION + '_' + i);
  const got = cache.getAll(keys);
  if (keys.some((k) => got[k] == null)) return null;
  return keys.map((k) => got[k]).join('');
}

/** 第一次部署時執行一次，讓 Google 跳出授權畫面（讀取試算表）。不會改動任何資料。 */
function authorize() {
  for (const name in SOURCES) SpreadsheetApp.openById(SOURCES[name].id).getName();
  SpreadsheetApp.openById(BOARD_ID).getName();
  UrlFetchApp.fetch(PAGE_URL, { muteHttpExceptions: true }); // 備用網址需要「連線到外部服務」權限
  Logger.log('評核紀錄試算表：' + evalSheet_().getParent().getUrl());
  Logger.log('聚餐點餐試算表：' + dinnerSheet_().getParent().getUrl());
  Logger.log('授權完成。');
}

/* ======================= 評鑑評核（照護組評核紀錄） =======================
 * 評核網頁（site/eval/）送出的紀錄寫進「照護組評核紀錄」試算表，一筆一列，簽名以圖片字串存在儲存格。
 * 試算表第一次使用時自動建立在擁有者的雲端硬碟，ID 記在指令碼屬性 EVAL_SHEET_ID；
 * 想改用既有的試算表，把 EVAL_SHEET_ID 改成該試算表 ID 即可（會自動新增「評核紀錄」工作表）。
 */
const EVAL_SHEET = '評核紀錄';
const EVAL_HEAD = ['紀錄編號', '考核日期', '評核項目', '受評者', '考核者', '員編', '結果', '備註', '送出時間', '明細(JSON)', '受評者簽名', '考核者簽名'];
const EVAL_FORMS = { inhaler: '吸入劑衛教評核', insulin: '筆型胰島素注射技術', cva: 'CVA 衛教評核' };
const EVAL_FORM_KEY = { '吸入劑衛教評核': 'inhaler', '筆型胰島素注射技術': 'insulin', 'CVA 衛教評核': 'cva' };

/** 比對密碼；通過回傳 null，否則回傳錯誤代碼（與 Dashboard 共用錯誤次數限制）。 */
function checkPw_(given) {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('fails') || 0);
  if (fails >= MAX_FAILS) return 'locked';
  const password = PropertiesService.getScriptProperties().getProperty('PASSWORD');
  if (!password) return '尚未設定密碼（指令碼屬性 PASSWORD）';
  if (String(given || '') !== password) { cache.put('fails', String(fails + 1), LOCK_SECONDS); return 'unauthorized'; }
  return null;
}

/** 執行一次：建立（或找到）評核紀錄試算表，並在執行紀錄顯示網址。 */
function evalSetup() {
  Logger.log('評核紀錄試算表：' + evalSheet_().getParent().getUrl());
}

function evalSheet_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('EVAL_SHEET_ID');
  let ss;
  if (id) ss = SpreadsheetApp.openById(id);
  else { ss = SpreadsheetApp.create('照護組評核紀錄'); props.setProperty('EVAL_SHEET_ID', ss.getId()); }
  let sh = ss.getSheetByName(EVAL_SHEET);
  if (!sh) {
    sh = ss.getSheets().length === 1 && ss.getSheets()[0].getLastRow() === 0 ? ss.getSheets()[0].setName(EVAL_SHEET) : ss.insertSheet(EVAL_SHEET);
    sh.getRange(1, 1, 1, EVAL_HEAD.length).setValues([EVAL_HEAD]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('A:L').setNumberFormat('@');
    sh.setColumnWidth(10, 120); sh.setColumnWidth(11, 120); sh.setColumnWidth(12, 120);
  }
  return sh;
}

/** POST：{ p: 密碼, action: 'save', rec: {...} } */
function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: '資料格式錯誤' }); }
  const bad = checkPw_(body.p);
  if (bad) return json_({ ok: false, error: bad });
  try {
    if (body.action === 'save') return json_(evalSave_(body.rec));
    if (body.action === 'dinner') return json_(dinnerOp_(body.req));
    return json_({ ok: false, error: '不支援的動作' });
  } catch (err) { return json_({ ok: false, error: String(err && err.message || err) }); }
}

/** 由 Apps Script 備用網址開啟評核頁時，網頁以 google.script.run 呼叫這兩個函式。 */
function evalSaveRun(p, rec) {
  const bad = checkPw_(p); if (bad) return { ok: false, error: bad };
  try { return evalSave_(rec); } catch (err) { return { ok: false, error: String(err && err.message || err) }; }
}
function evalListRun(p, from, to, nosig) {
  const bad = checkPw_(p); if (bad) return { ok: false, error: bad };
  try { return evalList_(from, to, nosig); } catch (err) { return { ok: false, error: String(err && err.message || err) }; }
}

function evalSave_(rec) {
  if (!rec || !EVAL_FORMS[rec.form]) throw new Error('評核項目不正確');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(rec.date || ''))) throw new Error('考核日期格式不正確');
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  if (!str(rec.evaluatee, 50).trim() || !str(rec.evaluator, 50).trim()) throw new Error('缺少受評者或考核者');
  const sig = (v) => { const s = String(v || ''); if (!/^data:image\/(png|jpeg);base64,/.test(s)) throw new Error('簽名格式不正確'); if (s.length > 49000) throw new Error('簽名圖片過大，請清除後重簽'); return s; };
  const sigA = sig(rec.sigEvaluatee), sigB = sig(rec.sigEvaluator);
  const detail = {};
  ['type', 'scores', 'course', 'needsTraining', 'review', 'sections', 'score'].forEach((k) => { if (rec[k] !== undefined) detail[k] = rec[k]; });
  const detailText = JSON.stringify(detail);
  if (detailText.length > 45000) throw new Error('評核內容過長');
  const now = new Date();
  const id = rec.date + '_' + rec.form + '_' + Utilities.getUuid().slice(0, 6);
  const row = [id, rec.date, EVAL_FORMS[rec.form], str(rec.evaluatee, 50).trim(), str(rec.evaluator, 50).trim(), str(rec.empId, 20),
    str(rec.summary, 200), str(rec.note, 1000), Utilities.formatDate(now, TZ, 'yyyy-MM-dd HH:mm:ss'), detailText, sigA, sigB];
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = evalSheet_();
    const r = sh.getLastRow() + 1;
    sh.getRange(r, 1, 1, row.length).setNumberFormat('@').setValues([row]);
  } finally { lock.releaseLock(); }
  return { ok: true, id: id };
}

function evalList_(from, to, nosig) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(String(from || '')) || !re.test(String(to || ''))) throw new Error('日期區間格式不正確');
  const sh = evalSheet_();
  const n = sh.getLastRow() - 1;
  if (n < 1) return { ok: true, rows: [] };
  const width = nosig ? 10 : 12;
  const values = sh.getRange(2, 1, n, width).getDisplayValues();
  const rows = [];
  values.forEach((v) => {
    const date = String(v[1]).trim().replace(/\//g, '-');
    if (!v[0] || date < from || date > to) return;
    let detail = {};
    try { detail = JSON.parse(v[9] || '{}'); } catch (err) {}
    const t = Date.parse(String(v[8]).replace(' ', 'T') + '+08:00');
    const o = Object.assign(detail, { id: v[0], date: date, form: EVAL_FORM_KEY[v[2]] || v[2], evaluatee: v[3], evaluator: v[4], empId: v[5],
      summary: v[6], note: v[7], createdAt: isNaN(t) ? null : t });
    if (!nosig) { o.sigEvaluatee = v[10]; o.sigEvaluator = v[11]; }
    rows.push(o);
  });
  return { ok: true, rows: rows };
}

/** 去掉定位用欄位，只留有填報數字的列，讓回傳資料小一點。 */
function trim_(values) {
  const head = values[0];
  const keep = head.map((h, i) => (HELPER_COLUMNS.indexOf(String(h).trim()) < 0 ? i : -1)).filter((i) => i >= 0);
  const firstNum = head.indexOf('藥事服務');
  const rows = values.slice(1).filter((r) => r[0] && r.slice(firstNum).some((x) => String(x).trim() !== ''));
  return [head].concat(rows).map((r) => keep.map((i) => r[i]));
}

/* ======================= 聚餐點餐（site/dinner/） =======================
 * 點餐網頁送來的資料寫進「照護組聚餐點餐」試算表的「資料」工作表，一筆一列：
 *   類型 order＝個人單點、group＝套餐揪團、slot＝自填空位、roster＝名單（整份）
 * 試算表第一次使用時自動建立在擁有者的雲端硬碟，ID 記在指令碼屬性 DINNER_SHEET_ID。
 * 「摘要」欄是給人看的文字；網頁只讀「內容(JSON)」欄。
 */
const DINNER_SHEET = '資料';
const DINNER_HEAD = ['類型', '鍵', '內容(JSON)', '更新時間', '摘要'];
const DINNER_KEY = /^[A-Za-z0-9_-]{1,30}$/;

function dinnerSetup() { Logger.log('聚餐點餐試算表：' + dinnerSheet_().getParent().getUrl()); }

function dinnerSheet_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('DINNER_SHEET_ID');
  let ss;
  if (id) ss = SpreadsheetApp.openById(id);
  else { ss = SpreadsheetApp.create('照護組聚餐點餐'); props.setProperty('DINNER_SHEET_ID', ss.getId()); }
  let sh = ss.getSheetByName(DINNER_SHEET);
  if (!sh) {
    sh = ss.getSheets().length === 1 && ss.getSheets()[0].getLastRow() === 0 ? ss.getSheets()[0].setName(DINNER_SHEET) : ss.insertSheet(DINNER_SHEET);
    sh.getRange(1, 1, 1, DINNER_HEAD.length).setValues([DINNER_HEAD]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('A:E').setNumberFormat('@');
    sh.setColumnWidth(3, 260); sh.setColumnWidth(5, 420);
  }
  return sh;
}

function dinnerRows_(sh) {
  const n = sh.getLastRow() - 1;
  return n < 1 ? [] : sh.getRange(2, 1, n, 3).getDisplayValues();
}

function dinnerState_() {
  const out = { ok: true, orders: {}, groups: {}, slots: {}, roster: null, updated: new Date().toISOString() };
  dinnerRows_(dinnerSheet_()).forEach((r) => {
    let v; try { v = JSON.parse(r[2] || 'null'); } catch (err) { return; }
    if (r[0] === 'order') out.orders[r[1]] = v;
    else if (r[0] === 'group') out.groups[r[1]] = v;
    else if (r[0] === 'slot' && v && v.name) out.slots[r[1]] = String(v.name);
    else if (r[0] === 'roster' && Array.isArray(v)) out.roster = v;
  });
  return out;
}

/** 寫入一筆：值為 null 時刪除該列。 */
function dinnerPut_(sh, type, key, value, summary) {
  const rows = dinnerRows_(sh);
  let idx = -1;
  for (let i = 0; i < rows.length; i++) if (rows[i][0] === type && rows[i][1] === key) { idx = i; break; }
  if (value == null) { if (idx >= 0) sh.deleteRow(idx + 2); return; }
  const text = JSON.stringify(value);
  if (text.length > 40000) throw new Error('資料過長');
  const row = [type, key, text, Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'), String(summary || '').slice(0, 1000)];
  const r = idx >= 0 ? idx + 2 : sh.getLastRow() + 1;
  sh.getRange(r, 1, 1, row.length).setNumberFormat('@').setValues([row]);
}

function dinnerGet_(sh, type, key) {
  const hit = dinnerRows_(sh).filter((r) => r[0] === type && r[1] === key)[0];
  if (!hit) return null;
  try { return JSON.parse(hit[2]); } catch (err) { return null; }
}

/** 套餐成員異動要先確認：這個人沒有在別團、這團還沒滿。 */
function dinnerInGroup_(sh, member) {
  return dinnerRows_(sh).some((r) => { if (r[0] !== 'group') return false; try { return (JSON.parse(r[2]).members || []).indexOf(member) >= 0; } catch (err) { return false; } });
}

/** 網頁送來的操作：{ op, key, data, sum }。op：order／slot／roster／gset（整團存檔）／gdel（解散） */
function dinnerOp_(req) {
  if (!req || typeof req !== 'object') throw new Error('資料格式錯誤');
  const op = String(req.op || ''), key = String(req.key || '');
  if (op !== 'roster' && !DINNER_KEY.test(key)) throw new Error('鍵值格式不正確');
  const member = req.member == null ? '' : String(req.member);
  if (member && !DINNER_KEY.test(member)) throw new Error('成員格式不正確');
  const sum = String(req.sum || '').slice(0, 1000);
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = dinnerSheet_();
    if (op === 'order') {
      if (req.data === null) dinnerPut_(sh, 'order', key, null);
      else { const d = obj(req.data); if (!d) throw new Error('點單格式不正確'); dinnerPut_(sh, 'order', key, d, sum); }
    } else if (op === 'slot') {
      if (!/^x\d$/.test(key)) throw new Error('空位代號不正確');
      const name = req.data == null ? '' : String(req.data).trim().slice(0, 20);
      if (name) dinnerPut_(sh, 'slot', key, { name: name }, name);
      else { if (dinnerInGroup_(sh, key)) throw new Error('這位還在套餐揪團裡，請先退出'); dinnerPut_(sh, 'slot', key, null); dinnerPut_(sh, 'order', key, null); }
    } else if (op === 'roster') {
      if (!Array.isArray(req.data)) throw new Error('名單格式不正確');
      const people = req.data.filter((p) => p && DINNER_KEY.test(String(p.k))).slice(0, 60)
        .map((p) => ({ k: String(p.k), name: String(p.name || '').slice(0, 20), role: String(p.role || '').slice(0, 20) }));
      dinnerPut_(sh, 'roster', 'main', people, people.map((p) => p.name).join('、'));
    } else if (op === 'gset') {
      // 套餐揪團：整團存檔（新增或修改）。成員不可同時在別團、人數不可超過套餐人數。
      const d = obj(req.data); if (!d) throw new Error('套餐資料格式不正確');
      const size = Number(d.size);
      if ([2, 3, 4, 5].indexOf(size) < 0) throw new Error('套餐人數不正確');
      const members = (Array.isArray(d.members) ? d.members : []).map(String).filter((m, i, a) => DINNER_KEY.test(m) && a.indexOf(m) === i);
      if (!members.length) throw new Error('請至少選一位團員');
      if (members.length > size) throw new Error('團員人數超過套餐人數');
      const others = dinnerRows_(sh).filter((r) => r[0] === 'group' && r[1] !== key);
      others.forEach((r) => { let g; try { g = JSON.parse(r[2]); } catch (err) { return; }
        const dup = (g.members || []).filter((m) => members.indexOf(m) >= 0);
        if (dup.length) throw new Error('有團員已經在別團了，請重新整理頁面後再選'); });
      const picks = {};
      const src = obj(d.picks) || {};
      members.forEach((m) => { const x = obj(src[m]) || {}; picks[m] = { main: String(x.main || '').slice(0, 10), drink: String(x.drink || '').slice(0, 10) }; });
      const old = dinnerGet_(sh, 'group', key);
      dinnerPut_(sh, 'group', key, { size: size, members: members, picks: picks,
        des: (Array.isArray(d.des) ? d.des : []).slice(0, 2).map((x) => String(x || '').slice(0, 10)),
        note: String(d.note || '').slice(0, 200), at: (old && old.at) || new Date().toISOString() }, sum);
    } else if (op === 'gdel') {
      dinnerPut_(sh, 'group', key, null);
    } else throw new Error('不支援的動作');
  } finally { lock.releaseLock(); }
  return dinnerState_();
}

/** 由 Apps Script 備用網址開啟點餐頁時，網頁以 google.script.run 呼叫這兩個函式。 */
function dinnerGetRun(p) {
  const bad = checkPw_(p); if (bad) return { ok: false, error: bad };
  try { return dinnerState_(); } catch (err) { return { ok: false, error: String(err && err.message || err) }; }
}
function dinnerOpRun(p, req) {
  const bad = checkPw_(p); if (bad) return { ok: false, error: bad };
  try { return dinnerOp_(req); } catch (err) { return { ok: false, error: String(err && err.message || err) }; }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** 歷史班表：依月份（yyyymm）找「yyyymm班表…」工作表（同月有多張時取分頁順序最前面那張），快取 30 分鐘。 */
function rosterOf_(ym, fresh) {
  if (!/^\d{6}$/.test(ym)) throw new Error('月份格式不正確');
  const cache = CacheService.getScriptCache();
  const key = 'roster_' + CACHE_VERSION + '_' + ym;
  if (!fresh) { const hit = cache.get(key); if (hit) return JSON.parse(hit); }
  const sh = SpreadsheetApp.openById(BOARD_ID).getSheets()
    .filter((x) => x.getName().indexOf(ym + '班表') === 0)[0]; // 含隱藏的舊分頁
  if (!sh) return { ok: false, error: '找不到 ' + ym + ' 的班表' };
  const r = sh.getDataRange();
  const values = clean_(sh.getRange(1, 1, r.getNumRows(), Math.min(13, r.getNumColumns())).getDisplayValues());
  const out = { ok: true, roster: { ym: ym, title: sh.getName(), values: values } };
  try { const t = JSON.stringify(out); if (t.length < 95000) cache.put(key, t, CACHE_SECONDS || 600); } catch (err) {}
  return out;
}
