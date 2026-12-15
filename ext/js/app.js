// LC Translate+ - panel logic (Liroy C)
(function () {
'use strict';
var fs = require('fs'), path = require('path'), os = require('os'), https = require('https'), cp = require('child_process'), crypto = require('crypto');
var CEP = window.__adobe_cep__;
var $ = function (s) { return document.querySelector(s); };
var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
var esc = function (t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
var extDir = decodeURI(CEP.getSystemPath('extension')).replace(/^file:\/\/\//, '').replace(/\//g, path.sep);
var dataDir = path.join(process.env.APPDATA || os.homedir(), 'LC Translate+');
var tmpDir = path.join(os.tmpdir(), 'lc-translate');
try { fs.mkdirSync(dataDir, { recursive: true }); fs.mkdirSync(tmpDir, { recursive: true }); } catch (e) {}

var LANGS = { auto: 'זיהוי אוטומטי', he: 'עברית', en: 'אנגלית', es: 'ספרדית', fr: 'צרפתית', de: 'גרמנית', it: 'איטלקית', pt: 'פורטוגזית', ar: 'ערבית', ru: 'רוסית', ja: 'יפנית', zh: 'סינית', ko: 'קוריאנית', tr: 'טורקית', uk: 'אוקראינית', hi: 'הינדית', nl: 'הולנדית', pl: 'פולנית' };
var LN = { he: 'Hebrew', en: 'English', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', pt: 'Portuguese', ar: 'Arabic', ru: 'Russian', ja: 'Japanese', zh: 'Chinese', ko: 'Korean', tr: 'Turkish', uk: 'Ukrainian', hi: 'Hindi', nl: 'Dutch', pl: 'Polish' };
var STYLES = {
  natural: 'Use natural everyday conversational speech.',
  accurate: 'Stay as close as possible to the exact meaning of the source; be faithful and avoid paraphrasing.',
  cinematic: 'Write natural dialogue suited to movies and TV: concise, speakable, subtitle-friendly.'
};
var STAGES = ['הכנת האודיו', 'ניתוח האודיו', 'זיהוי דיבור', 'זיהוי זמנים', 'תרגום הדיאלוג', 'התאמה לשכבות', 'הכנת ההחלפות', 'החלה על הפרויקט'];

var S = { comp: null, layers: [], audio: [], sel: {}, segs: [], rows: [], cancel: false, busy: false, style: 'natural', player: null };

/* ---------- helpers ---------- */
function E(m) { var e = new Error(m); e.he = true; return e; }
function toast(m, bad) { var t = $('#toast'); t.textContent = m; t.className = (bad ? 'bad ' : '') + 'on'; clearTimeout(toast.h); toast.h = setTimeout(function () { t.className = ''; }, bad ? 9000 : 5000); }
function fail(e) { console.error(e); toast(e && e.he ? e.message : 'אירעה שגיאה לא צפויה: ' + (e && e.message ? e.message : e), true); }
function note(m) { $('#stage').textContent = m; }
function p2(n) { return (n < 10 ? '0' : '') + n; }
function tc(t) { var m = Math.floor(t / 60), s = t - m * 60; return p2(m) + ':' + (s < 10 ? '0' : '') + s.toFixed(2); }
function dur(t) { var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = Math.floor(t % 60); return p2(h) + ':' + p2(m) + ':' + p2(s); }
function ev(fn, arg) {
  return new Promise(function (res) {
    var a = arg === undefined ? '' : JSON.stringify(JSON.stringify(arg)).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    CEP.evalScript(fn + '(' + a + ')', function (r) { try { res(JSON.parse(r)); } catch (e) { res({ ok: false, err: 'host', raw: r }); } });
  });
}
function modal(o) {
  return new Promise(function (res) {
    var m = $('#modal'), i = $('#mIn'); $('#mTitle').textContent = o.title; $('#mMsg').textContent = o.msg || '';
    i.style.display = o.input !== undefined ? 'block' : 'none'; i.value = o.input || '';
    $('#mOk').textContent = o.ok || 'אישור'; $('#mNo').style.display = o.single ? 'none' : '';
    m.classList.add('on'); if (o.input !== undefined) i.focus();
    function done(v) { m.classList.remove('on'); $('#mOk').onclick = $('#mNo').onclick = null; res(v); }
    $('#mOk').onclick = function () { done(o.input !== undefined ? i.value.trim() || null : true); };
    $('#mNo').onclick = function () { done(null); };
  });
}
function openUrl(u) { try { window.cep.util.openURLInDefaultBrowser(u); } catch (e) {} }
function copyText(t) { var a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); }

/* ---------- config (key is stored encrypted, bound to this Windows user) ---------- */
var cfg = { key: '', stt: 'whisper-large-v3-turbo', llm: 'llama-3.3-70b-versatile', ffmpeg: '', zoom: 100 };
var cfgFile = path.join(dataDir, 'config.json');
function mk() { return crypto.createHash('sha256').update(os.hostname() + os.userInfo().username + 'LC-Translate+').digest(); }
function enc(t) { var iv = crypto.randomBytes(16), c = crypto.createCipheriv('aes-256-cbc', mk(), iv); return iv.toString('hex') + ':' + Buffer.concat([c.update(t, 'utf8'), c.final()]).toString('hex'); }
function dec(t) { try { var p = t.split(':'), d = crypto.createDecipheriv('aes-256-cbc', mk(), Buffer.from(p[0], 'hex')); return Buffer.concat([d.update(Buffer.from(p[1], 'hex')), d.final()]).toString('utf8'); } catch (e) { return ''; } }
function loadCfg() { try { var j = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); cfg.stt = j.stt || cfg.stt; cfg.llm = j.llm || cfg.llm; cfg.ffmpeg = j.ffmpeg || ''; cfg.zoom = j.zoom || 100; cfg.key = j.k ? dec(j.k) : ''; } catch (e) {} }
function saveCfg() { fs.writeFileSync(cfgFile, JSON.stringify({ k: cfg.key ? enc(cfg.key) : '', stt: cfg.stt, llm: cfg.llm, ffmpeg: cfg.ffmpeg, zoom: cfg.zoom })); }

/* ---------- ffmpeg ---------- */
function ffPath() {
  var c = [cfg.ffmpeg, path.join(extDir, 'bin', 'ffmpeg.exe'), path.join(dataDir, 'ffmpeg.exe')];
  for (var i = 0; i < c.length; i++) if (c[i] && fs.existsSync(c[i])) return c[i];
  try { if (cp.spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0) return 'ffmpeg'; } catch (e) {}
  return null;
}
function ff(args) {
  return new Promise(function (res, rej) {
    var f = ffPath(); if (!f) return rej(E('לא נמצא ffmpeg. פתח את ההגדרות ולחץ "הורד ffmpeg אוטומטית".'));
    cp.execFile(f, args, { windowsHide: true, maxBuffer: 1e8 }, function (e, so, se) { if (e) rej(E('עיבוד האודיו נכשל: ' + String(se).trim().split('\n').slice(-2).join(' '))); else res(); });
  });
}
function extract(file, from, len, out) { return ff(['-y', '-ss', String(from), '-t', String(len), '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', out]); }
function download(url, dest, n) {
  return new Promise(function (res, rej) {
    if (n > 6) return rej(E('הורדה נכשלה: יותר מדי הפניות.'));
    https.get(url, function (r) {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) { r.resume(); return download(r.headers.location, dest, (n || 0) + 1).then(res, rej); }
      if (r.statusCode !== 200) { r.resume(); return rej(E('הורדה נכשלה (' + r.statusCode + ').')); }
      var tot = +r.headers['content-length'] || 0, got = 0, w = fs.createWriteStream(dest);
      r.on('data', function (d) { got += d.length; if (tot) $('#ffNote').textContent = 'מוריד... ' + Math.round(got / tot * 100) + '%'; });
      r.pipe(w); w.on('finish', function () { w.close(res); }); w.on('error', function () { rej(E('כתיבת הקובץ נכשלה.')); });
    }).on('error', function () { rej(E('אין חיבור לאינטרנט.')); });
  });
}
function findFile(dir, name) {
  var l = fs.readdirSync(dir, { withFileTypes: true });
  for (var i = 0; i < l.length; i++) { var p = path.join(dir, l[i].name); if (l[i].isDirectory()) { var r = findFile(p, name); if (r) return r; } else if (l[i].name.toLowerCase() === name) return p; }
  return null;
}
async function getFF() {
  var zip = path.join(tmpDir, 'ffmpeg.zip'), ex = path.join(tmpDir, 'ffx');
  $('#ffNote').textContent = 'מוריד ffmpeg (כ-80MB)...';
  await download('https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip', zip, 0);
  $('#ffNote').textContent = 'מחלץ...';
  try { fs.mkdirSync(ex, { recursive: true }); } catch (e) {}
  await new Promise(function (res, rej) { cp.execFile('tar', ['-xf', zip, '-C', ex], { windowsHide: true }, function (e) { e ? rej(E('חילוץ ffmpeg נכשל.')) : res(); }); });
  var f = findFile(ex, 'ffmpeg.exe'); if (!f) throw E('ffmpeg.exe לא נמצא בארכיון.');
  fs.copyFileSync(f, path.join(dataDir, 'ffmpeg.exe'));
  try { fs.unlinkSync(zip); } catch (e) {}
  $('#ffNote').textContent = 'ffmpeg הותקן בהצלחה.';
}

/* ---------- Groq API ---------- */
function req(p, headers, body) {
  return new Promise(function (res, rej) {
    var r = https.request({ host: 'api.groq.com', path: p, method: 'POST', headers: Object.assign({ 'Content-Length': body.length, Authorization: 'Bearer ' + cfg.key }, headers) }, function (s) {
      var b = []; s.on('data', function (d) { b.push(d); }); s.on('end', function () { res({ status: s.statusCode, h: s.headers, body: Buffer.concat(b).toString('utf8') }); });
    });
    r.on('error', function () { rej(E('אין חיבור לאינטרנט או שהשרת אינו זמין. בדוק את החיבור ונסה שוב.')); });
    r.setTimeout(300000, function () { r.destroy(); });
    r.end(body);
  });
}
async function call(p, headers, body) {
  for (var t = 0; t < 5; t++) {
    if (S.cancel) throw E('הפעולה בוטלה.');
    var r = await req(p, headers, body);
    if (r.status === 429) { var w = Math.min(65, parseFloat(r.h['retry-after']) || 15); note('הגעת למגבלת הקצב של השירות. ממתין ' + Math.ceil(w) + ' שניות...'); await sleep(w * 1000); continue; }
    if (r.status === 401) throw E('מפתח ה-API שגוי או פג תוקף. עדכן אותו בהגדרות.');
    if (r.status === 413) throw E('קטע האודיו גדול מדי לשירות.');
    if (r.status >= 400) { var m = ''; try { m = JSON.parse(r.body).error.message; } catch (e) {} throw E('שגיאת שירות (' + r.status + '). ' + m); }
    return JSON.parse(r.body);
  }
  throw E('השירות עמוס כרגע. נסה שוב בעוד כמה דקות.');
}
function multipart(fields, file) {
  var bd = '----LC' + Date.now(), parts = [];
  Object.keys(fields).forEach(function (k) { parts.push(Buffer.from('--' + bd + '\r\nContent-Disposition: form-data; name="' + k + '"\r\n\r\n' + fields[k] + '\r\n')); });
  parts.push(Buffer.from('--' + bd + '\r\nContent-Disposition: form-data; name="file"; filename="a.mp3"\r\nContent-Type: audio/mpeg\r\n\r\n'), file, Buffer.from('\r\n--' + bd + '--\r\n'));
  return { body: Buffer.concat(parts), type: 'multipart/form-data; boundary=' + bd };
}
async function transcribe(file, lang) {
  var f = { model: cfg.stt, response_format: 'verbose_json', temperature: '0', 'timestamp_granularities[]': 'segment' };
  if (lang && lang !== 'auto') f.language = lang;
  var m = multipart(f, fs.readFileSync(file));
  return call('/openai/v1/audio/transcriptions', { 'Content-Type': m.type }, m.body);
}
async function chat(system, user) {
  var b = Buffer.from(JSON.stringify({ model: cfg.llm, temperature: 0.2, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }));
  var r = await call('/openai/v1/chat/completions', { 'Content-Type': 'application/json' }, b);
  return JSON.parse(r.choices[0].message.content);
}
async function translateTexts(list, ctxBefore) {
  var src = $('#srcLang').value, tgt = $('#tgtLang').value;
  var sys = 'You are a professional subtitle translator. Translate each numbered line from ' + (src === 'auto' ? 'the detected source language' : LN[src]) + ' to ' + LN[tgt] + '. ' + STYLES[S.style] +
    ' Preserve slang and informal expressions. Keep names and character names (transliterate naturally, do not translate them). Fix punctuation and capitalization. Use the whole conversation as context. Do not merge, split or drop lines. Return ONLY JSON: {"translations":[{"id":number,"text":string}]}.';
  var usr = JSON.stringify({ context_before_do_not_translate: ctxBefore || [], lines: list });
  var j = await chat(sys, usr), out = {};
  (j.translations || []).forEach(function (t) { out[t.id] = String(t.text == null ? '' : t.text); });
  return out;
}

/* ---------- progress ---------- */
function setP(which, f) { var v = Math.max(0, Math.min(1, f)); $('#b' + which).style.width = v * 100 + '%'; $('#p' + which).textContent = Math.round(v * 100) + '%'; }
function info(stage, done, total, t0, unit) {
  var s = STAGES[stage] + ' · ' + unit + ': עובדו ' + done + ', נותרו ' + Math.max(0, total - done);
  if (done > 0 && done < total) { var eta = (Date.now() - t0) / done * (total - done) / 1000; s += ' · זמן משוער לסיום: ' + (eta >= 60 ? Math.round(eta / 60) + ' דקות' : Math.round(eta) + ' שניות'); }
  note(s);
}
function busy(b) { S.busy = b; ['btnAnalyze', 'btnPrev', 'btnApply', 'btnRestore'].forEach(function (i) { $('#' + i).classList.toggle('dis', b); }); }

/* ---------- project ---------- */
async function refresh() {
  var r = await ev('hostInfo');
  if (!r.ok) { S.comp = null; S.layers = []; S.audio = []; $('#pName').textContent = '—'; $('#pDur').textContent = '—'; $('#pRes').textContent = '—'; $('#pTxt').textContent = '—'; renderLayers(); fillAudio(); if (r.err === 'no_comp') toast('פתח קומפוזיציה ב-After Effects ולחץ שוב על "רענן".'); else if (r.err) toast('לא ניתן לקרוא את הפרויקט: ' + r.err, true); return false; }
  S.comp = r; S.layers = r.text; S.audio = r.audio;
  var keep = {}; r.text.forEach(function (l) { keep[l.i] = S.sel[l.i] !== undefined ? S.sel[l.i] : true; }); S.sel = keep;
  $('#pName').textContent = r.name; $('#pDur').textContent = dur(r.dur); $('#pRes').textContent = r.w + '×' + r.h; $('#pTxt').textContent = r.text.length;
  renderLayers(); fillAudio(); return true;
}
function renderLayers() {
  $('#lyrList').innerHTML = S.layers.length ? S.layers.map(function (l) { return '<label class="lyr"><input type="checkbox" data-i="' + l.i + '"' + (S.sel[l.i] ? ' checked' : '') + '><span class="tx">' + esc(l.name) + ' · ' + esc(l.text.replace(/[\r\n]+/g, ' ')) + '</span><span class="tc">' + tc(l.in) + '</span></label>'; }).join('') : '<div class="note">לא נמצאו שכבות טקסט בקומפוזיציה.</div>';
  var n = S.layers.filter(function (l) { return S.sel[l.i]; }).length; $('#selCount').textContent = '(' + n + ' נבחרו מתוך ' + S.layers.length + ')';
}
function fillAudio() {
  var cur = $('#audSel').value;
  $('#audSel').innerHTML = S.audio.length ? S.audio.map(function (a) { return '<option value="' + a.i + '">' + esc(a.name) + (a.file ? '' : ' (אין קובץ מקור)') + '</option>'; }).join('') : '<option value="">לא נמצאה שכבת אודיו</option>';
  var sel = S.audio.filter(function (a) { return a.sel; })[0] || S.audio.filter(function (a) { return a.file; })[0];
  $('#audSel').value = cur && S.audio.some(function (a) { return String(a.i) === cur; }) ? cur : (sel ? sel.i : '');
}

/* ---------- matching ---------- */
var TOL = { strict: 0.5, normal: 0.3, loose: 0.15 };
function matchRows(segs, layers) {
  var tol = TOL[$('#tol').value], orph = [];
  var rows = layers.map(function (l) { return { li: l.i, name: l.name, in: l.in, out: l.out, orig: l.text.replace(/\r/g, '\n'), segs: [], cov: 0, review: false, note: '', st: 'pending', rec: '', tr: '', conf: 0 }; });
  segs.forEach(function (sg) {
    var best = -1, bo = 0, sec = 0, d = Math.max(sg.end - sg.start, 0.01);
    rows.forEach(function (r, k) { var o = Math.min(sg.end, r.out) - Math.max(sg.start, r.in); if (o > bo) { sec = bo; bo = o; best = k; } else if (o > sec) sec = o; });
    if (best < 0 || bo / d < 0.35) orph.push(sg);
    else { rows[best].segs.push(sg); rows[best].cov += bo; if (sec / d > 0.35) { rows[best].review = true; rows[best].note = 'קטע דיבור חופף לכמה שכבות'; } }
  });
  rows.forEach(function (r) {
    if (!r.segs.length) { r.review = true; r.st = 'excluded'; r.note = 'לא זוהה דיבור בטווח השכבה'; return; }
    r.rec = r.segs.map(function (s) { return s.text; }).join(' ').replace(/\s+/g, ' ').trim();
    r.conf = Math.round(r.segs.reduce(function (a, s) { return a + s.conf; }, 0) / r.segs.length);
    if (r.cov / Math.max(r.out - r.in, 0.01) < tol) { r.review = true; r.note = 'כיסוי הדיבור בשכבה נמוך'; }
    if (r.conf < 60) { r.review = true; r.note = (r.note ? r.note + ' · ' : '') + 'ביטחון זיהוי נמוך'; }
  });
  orph.forEach(function (s) { rows.push({ li: null, name: '—', in: s.start, out: s.end, orig: '', segs: [s], cov: 0, review: true, note: 'אין שכבת טקסט מתאימה, לא יוחל אוטומטית', st: 'excluded', rec: s.text, tr: '', conf: s.conf }); });
  rows.sort(function (a, b) { return a.in - b.in; });
  return rows;
}

/* ---------- analyze ---------- */
async function analyze() {
  if (S.busy) return;
  try {
    if (!cfg.key) { toast('נדרש מפתח API. פתח את ההגדרות והדבק מפתח.', true); return $('#ovSet').classList.add('on'); }
    if (!(await refresh())) return;
    var a = S.audio.filter(function (x) { return String(x.i) === $('#audSel').value; })[0];
    if (!a) throw E('לא נבחרה שכבת אודיו.');
    if (!a.file) throw E('לשכבת האודיו אין קובץ מקור (ייתכן שזו קומפוזיציה מקוננת). בחר שכבת אודיו שמקורה קובץ.');
    if (Math.abs(a.stretch - 100) > 0.01) throw E('שכבת האודיו כוללת מתיחת זמן (Stretch). נתח שכבה ללא מתיחה כדי לשמור על סנכרון מדויק.');
    if (!fs.existsSync(a.file)) throw E('קובץ האודיו המקורי לא נמצא בנתיב: ' + a.file);
    var sel = S.layers.filter(function (l) { return S.sel[l.i]; });
    if (!sel.length) throw E('לא נבחרו שכבות טקסט.');
    S.cancel = false; busy(true); setP('Rec', 0); setP('Tr', 0);
    var t0 = Math.max(a.in, 0), t1 = Math.min(a.out, S.comp.dur), CH = 900, chunks = [];
    if (t1 - t0 < 0.1) throw E('שכבת האודיו אינה נמצאת בטווח הקומפוזיציה.');
    for (var s = t0; s < t1; s += CH) chunks.push([s, Math.min(CH, t1 - s)]);
    var segs = [], started = Date.now(), unit = chunks.length * 2;
    for (var k = 0; k < chunks.length; k++) {
      if (S.cancel) throw E('הפעולה בוטלה.');
      var out = path.join(tmpDir, 'c' + k + '.mp3');
      info(0, k * 2, unit, started, 'שלבים'); await extract(a.file, chunks[k][0] - a.start, chunks[k][1], out); setP('Rec', (k * 2 + 1) / unit);
      info(2, k * 2 + 1, unit, started, 'שלבים'); var j = await transcribe(out, $('#srcLang').value); setP('Rec', (k * 2 + 2) / unit);
      try { fs.unlinkSync(out); } catch (e) {}
      (j.segments || []).forEach(function (sg) {
        var txt = String(sg.text || '').trim(); if (!txt) return;
        if (sg.no_speech_prob > 0.6 && sg.avg_logprob < -1) return;
        segs.push({ start: chunks[k][0] + sg.start, end: chunks[k][0] + sg.end, text: txt, conf: Math.max(0, Math.min(100, Math.round(Math.exp(sg.avg_logprob || -1) * 100))) });
      });
    }
    info(3, unit, unit, started, 'שלבים'); S.segs = segs;
    if (!segs.length) throw E('לא זוהה דיבור באודיו שנבחר.');
    note(STAGES[5] + '...'); S.rows = matchRows(segs, sel); renderRows();
    var cf = Math.round(segs.reduce(function (x, y) { return x + y.conf; }, 0) / segs.length); $('#conf').textContent = cf + '%'; $('#bConf').style.width = cf + '%';
    note('הזיהוי הושלם: ' + segs.length + ' קטעי דיבור. בדוק את התמלול ולחץ "תצוגת תרגום".');
  } catch (e) { fail(e); note('נעצר.'); } finally { busy(false); }
}

/* ---------- translate ---------- */
async function translateAll() {
  if (S.busy) return;
  try {
    if (!cfg.key) { toast('נדרש מפתח API בהגדרות.', true); return $('#ovSet').classList.add('on'); }
    var idx = []; S.rows.forEach(function (r, k) { if (r.rec.trim() && r.st !== 'rejected' && r.st !== 'excluded') idx.push(k); });
    if (!idx.length) throw E('אין שורות לתרגום. הרץ קודם "נתח אודיו" או אשר שורות שהוחרגו.');
    S.cancel = false; busy(true); setP('Tr', 0);
    var BS = 40, started = Date.now(), done = 0;
    for (var b = 0; b < idx.length; b += BS) {
      var part = idx.slice(b, b + BS), list = part.map(function (k) { return { id: k, text: S.rows[k].rec }; });
      var before = idx.slice(Math.max(0, b - 5), b).map(function (k) { return S.rows[k].rec; });
      info(4, done, idx.length, started, 'משפטים');
      var out = await translateTexts(list, before);
      part.forEach(function (k) { if (out[k] !== undefined && out[k].trim()) S.rows[k].tr = out[k]; else { S.rows[k].review = true; S.rows[k].note = 'חסר תרגום מהשירות'; } });
      done += part.length; setP('Tr', done / idx.length); renderRows();
    }
    note('התרגום הושלם: ' + done + ' משפטים. עבור על השורות ואשר, ואז לחץ "החל תרגום".');
  } catch (e) { fail(e); note('נעצר.'); } finally { busy(false); }
}
async function retranslate(k) {
  try { var r = S.rows[k]; if (!r.rec.trim()) throw E('אין טקסט מזוהה לתרגום בשורה זו.'); var o = await translateTexts([{ id: k, text: r.rec }], []); if (o[k]) { r.tr = o[k]; renderRows(); } else throw E('לא התקבל תרגום.'); } catch (e) { fail(e); }
}

/* ---------- rows UI ---------- */
function renderRows() {
  var h = '';
  S.rows.forEach(function (r, k) {
    var cls = 'pv' + (r.st === 'rejected' || r.st === 'excluded' ? ' rej' : '') + (r.review && r.st !== 'approved' ? ' rev' : '');
    var chip = r.st === 'approved' ? '<span class="chip ok">אושר</span>' : r.st === 'rejected' ? '<span class="chip">נדחה</span>' : r.st === 'excluded' ? '<span class="chip">הוחרג</span>' : r.review ? '<span class="chip wr">דורש בדיקה</span>' : '';
    h += '<div class="' + cls + '" data-k="' + k + '"><div class="meta"><span class="tc">' + tc(r.in) + ' – ' + tc(r.out) + '</span>' + (r.conf ? '<span class="chip ' + (r.conf >= 80 ? 'ok' : 'wr') + '">ביטחון ' + r.conf + '%</span>' : '') + chip + (r.li ? '<span class="chip">שכבה ' + r.li + '</span>' : '') + '</div>' +
      (r.note ? '<div class="hint" style="margin:0 0 6px;color:var(--warn)">' + esc(r.note) + '</div>' : '') +
      '<div class="cols"><div><small>טקסט מקורי</small>' + (esc(r.orig) || '—') + '</div><div><small>אודיו שזוהה (ניתן לתקן)</small><textarea rows="1" data-f="rec" dir="auto">' + esc(r.rec) + '</textarea></div><div><small>תרגום</small><textarea rows="1" data-f="tr" dir="auto">' + esc(r.tr) + '</textarea></div></div>' +
      '<div class="acts"><button data-a="play">▶ האזן</button><button data-a="re">תרגם מחדש</button><button class="y" data-a="ok">אשר</button><button class="n" data-a="no">דחה</button><button data-a="ex">' + (r.st === 'excluded' ? 'כלול' : 'החרג') + '</button></div></div>';
  });
  $('#rows').innerHTML = h || '<div class="note">אין שורות להצגה.</div>';
  var ap = S.rows.filter(canApply).length; $('#rowsNote').textContent = S.rows.length ? ap + ' שורות מוכנות להחלה. שורות שסומנו לבדיקה יוחלו רק אחרי אישור.' : '';
}
function canApply(r) { return r.li && r.tr.trim() && r.st !== 'rejected' && r.st !== 'excluded' && (!r.review || r.st === 'approved'); }
async function listen(k) {
  try {
    var r = S.rows[k], a = S.audio.filter(function (x) { return String(x.i) === $('#audSel').value; })[0]; if (!a || !a.file) throw E('אין שכבת אודיו תקינה להשמעה.');
    var from = Math.max(r.in - 0.2, Math.max(a.in, 0)), len = Math.max(0.3, Math.min(r.out + 0.2, a.out) - from), out = path.join(tmpDir, 'play' + Date.now() + '.mp3');
    await extract(a.file, from - a.start, len, out);
    if (S.player) S.player.pause(); S.player = new Audio('file:///' + out.replace(/\\/g, '/')); await S.player.play();
  } catch (e) { fail(e); }
}

/* ---------- capitalization ---------- */
function cap(t, m) {
  if (m === 'upper') return t.toUpperCase(); if (m === 'lower') return t.toLowerCase();
  if (m === 'title') return t.toLowerCase().replace(/(^|[\s\-"(])(\p{L})/gu, function (_, a, b) { return a + b.toUpperCase(); });
  if (m === 'sentence') return t.replace(/(^\s*|[.!?]\s+)(\p{L})/gu, function (_, a, b) { return a + b.toUpperCase(); });
  return t;
}

/* ---------- apply / restore ---------- */
async function apply() {
  if (S.busy) return;
  try {
    var items = S.rows.filter(canApply);
    if (!items.length) throw E('אין שורות מוכנות להחלה. תרגם ואשר שורות (שורות שדורשות בדיקה חייבות אישור ידני).');
    if (!(await refresh())) return;
    var ok = await modal({ title: 'החלת התרגום', msg: 'יוחלפו ' + items.length + ' שכבות טקסט. גיבוי נשמר אוטומטית ואפשר לשחזר. להמשיך?', ok: 'החל' }); if (!ok) return;
    busy(true); note(STAGES[6] + '...');
    var pre = S.layers.filter(function (l) { return items.some(function (r) { return r.li === l.i; }); }).map(function (l) { return { i: l.i, name: l.name, text: l.text, size: l.size }; });
    var bf = path.join(dataDir, 'backup-' + Date.now() + '.json');
    fs.writeFileSync(bf, JSON.stringify({ comp: S.comp.name, time: new Date().toISOString(), layers: pre }));
    var locked = $('#fDesign').checked, capm = $('#capSel').value;
    note(STAGES[7] + '...');
    var r = await ev('hostApply', { items: items.map(function (x) { return { i: x.li, name: x.name, text: cap(x.tr, capm), fit: !locked && $('#fFit').checked, breaks: !locked && $('#fBreaks').checked }; }) });
    if (!r.ok) throw E('ההחלה נכשלה: ' + (r.err === 'no_comp' ? 'אין קומפוזיציה פעילה.' : r.err));
    var bad = r.res.filter(function (x) { return !x.ok; });
    toast('הוחלפו ' + (r.res.length - bad.length) + ' שכבות' + (bad.length ? '. ' + bad.length + ' נכשלו או לא תאמו (השכבה זזה או שונתה): ' + bad.map(function (x) { return x.i; }).join(', ') : '. ניתן לשחזר בכל עת.'), bad.length > 0);
    note('ההחלה הושלמה.'); await refresh();
  } catch (e) { fail(e); } finally { busy(false); }
}
async function restore() {
  try {
    if (!S.comp && !(await refresh())) return;
    var files = fs.readdirSync(dataDir).filter(function (f) { return /^backup-\d+\.json$/.test(f); }).sort().reverse(), b = null;
    for (var i = 0; i < files.length && !b; i++) { try { var j = JSON.parse(fs.readFileSync(path.join(dataDir, files[i]), 'utf8')); if (j.comp === S.comp.name) b = j; } catch (e) {} }
    if (!b) throw E('לא נמצא גיבוי עבור הקומפוזיציה "' + S.comp.name + '".');
    var ok = await modal({ title: 'שחזור הטקסט המקורי', msg: 'יוחזרו ' + b.layers.length + ' שכבות מהגיבוי האחרון (' + new Date(b.time).toLocaleString('he-IL') + '). להמשיך?', ok: 'שחזר' }); if (!ok) return;
    var r = await ev('hostApply', { items: b.layers.map(function (l) { return { i: l.i, name: l.name, text: l.text, size: l.size }; }) });
    if (!r.ok) throw E('השחזור נכשל: ' + r.err);
    var bad = r.res.filter(function (x) { return !x.ok; }).length; toast('שוחזרו ' + (r.res.length - bad) + ' שכבות' + (bad ? ', ' + bad + ' לא תאמו' : '.'), bad > 0); await refresh();
  } catch (e) { fail(e); }
}

/* ---------- quick tools ---------- */
var PRES = { '720p': [1280, 720], '1080p': [1920, 1080], '1440p': [2560, 1440], '4K': [3840, 2160] };
function qtools(k) {
  var q = $('#qsub'); q.style.display = 'block';
  if (k === 'res') {
    q.innerHTML = '<div class="note" style="text-align:start" id="curRes">נוכחי: ' + (S.comp ? S.comp.w + '×' + S.comp.h : '—') + '</div><div class="pills" style="margin-top:8px">' + Object.keys(PRES).map(function (p) { return '<button class="btn" data-p="' + p + '">' + p + '</button>'; }).join('') + '</div><div class="row"><input type="text" id="rw" aria-label="רוחב" style="direction:ltr" placeholder="רוחב"><input type="text" id="rh" aria-label="גובה" style="direction:ltr" placeholder="גובה"></div><div class="tg"><div>שמור על יחס תמונה</div><label class="sw"><input type="checkbox" id="rAsp" checked><s></s></label></div><div class="row"><button class="btn pri" id="rGo">החל על הקומפוזיציה הנוכחית</button></div><div class="hint">שינוי הרזולוציה אינו משפר את איכות חומרי המקור.</div>';
    var rw = $('#rw'), rh = $('#rh'); if (S.comp) { rw.value = S.comp.w; rh.value = S.comp.h; }
    rw.oninput = function () { if ($('#rAsp').checked && S.comp) rh.value = Math.round(rw.value * S.comp.h / S.comp.w) || ''; };
    rh.oninput = function () { if ($('#rAsp').checked && S.comp) rw.value = Math.round(rh.value * S.comp.w / S.comp.h) || ''; };
    $$('[data-p]').forEach(function (b) { b.onclick = function () { var p = PRES[b.dataset.p]; if ($('#rAsp').checked && S.comp) { var asp = S.comp.w / S.comp.h; rw.value = p[0]; rh.value = Math.round(p[0] / asp); } else { rw.value = p[0]; rh.value = p[1]; } }; });
    $('#rGo').onclick = async function () { if (!S.comp) return toast('אין קומפוזיציה פעילה.', true); var w = +rw.value, h = +rh.value; if (!(w >= 4 && h >= 4)) return toast('הזן רוחב וגובה תקינים.', true);
      if (!(await modal({ title: 'שינוי רזולוציה', msg: 'הקומפוזיציה "' + S.comp.name + '" תשונה מ-' + S.comp.w + '×' + S.comp.h + ' ל-' + w + '×' + h + '. שינוי זה לא משפר איכות מקור. להמשיך?', ok: 'שנה' }))) return;
      var r = await ev('hostSetRes', { w: w, h: h }); if (r.ok) { toast('הרזולוציה עודכנה.'); await refresh(); $('#curRes').textContent = 'נוכחי: ' + S.comp.w + '×' + S.comp.h; } else toast('שינוי הרזולוציה נכשל: ' + r.err, true); };
  }
  if (k === 'rnd') {
    q.innerHTML = '<div class="row" style="margin-top:0"><button class="btn" data-r="add">הוסף לתור של After Effects</button><button class="btn" data-r="ame">הוסף ל-Media Encoder</button></div><div class="row"><button class="btn" data-r="open">פתח תור רינדור</button><button class="btn" data-r="st">הצג סטטוס</button></div><div class="hint">הגדרות הפלט נקבעות בחלון תור הרינדור: לחץ על "פתח תור רינדור" ואז על Output Module.</div><ul class="res" id="rqList"></ul>';
    $$('[data-r]').forEach(function (b) { b.onclick = async function () { var r = await ev('hostRQ', { mode: b.dataset.r }); if (!r.ok) return toast(r.err === 'no_comp' ? 'אין קומפוזיציה פעילה.' : 'הפעולה נכשלה: ' + r.err, true); $('#rqList').innerHTML = r.items.length ? r.items.map(function (i) { return '<li>' + esc(i.name) + ' · ' + esc(i.st) + '</li>'; }).join('') : '<li>התור ריק.</li>'; if (b.dataset.r === 'ame') toast('נשלח ל-Media Encoder (נדרש ש-Media Encoder מותקן).'); }; });
  }
  if (k === 'exp') {
    q.innerHTML = '<div class="row" style="margin-top:0"><button class="btn" id="xExp">ייצוא כתוביות (SRT / TXT)</button><button class="btn" id="xImp">ייבוא קובץ SRT</button></div><div class="hint">הייצוא לוקח את הטקסט הנוכחי של שכבות הטקסט. הייבוא טוען את ה-SRT כתמלול לבדיקה ותרגום (במקום זיהוי אודיו).</div>';
    $('#xExp').onclick = exportSub; $('#xImp').onclick = importSub;
  }
  if (k === 'lay') {
    q.innerHTML = '<div class="row" style="margin-top:0"><button class="btn" data-u="st">בחר כל שכבות הטקסט</button><button class="btn" data-u="sa">בחר כל שכבות האודיו</button></div><div class="row"><button class="btn" data-u="empty">שכבות טקסט ריקות</button><button class="btn" data-u="dups">כתוביות כפולות</button></div><div class="row"><button class="btn" data-u="overlap">חפיפות בזמן</button></div><ul class="res" id="uList"></ul>';
    $$('[data-u]').forEach(function (b) { b.onclick = async function () { var u = b.dataset.u, r;
      if (u === 'st' || u === 'sa') { r = await ev('hostSelect', { kind: u === 'st' ? 'text' : 'audio' }); toast(r.ok ? 'נבחרו ' + r.n + ' שכבות.' : 'אין קומפוזיציה פעילה.', !r.ok); return; }
      r = await ev('hostUtils', { kind: u }); if (!r.ok) return toast('אין קומפוזיציה פעילה.', true);
      $('#uList').innerHTML = r.list.length ? r.list.map(function (i) { return '<li>שכבה ' + i.i + ' (' + esc(i.name) + '): ' + esc(i.msg) + '</li>'; }).join('') + '<li><a style="color:var(--cy);cursor:pointer" id="uSel">בחר אותן ב-After Effects</a></li>' : '<li>לא נמצאו בעיות.</li>';
      var us = $('#uSel'); if (us) us.onclick = function () { ev('hostSelectIdx', { list: r.list.map(function (x) { return x.i; }) }); }; }; });
  }
}
function srtT(t) { var ms = Math.round(t * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000), s = Math.floor(ms % 60000 / 1000); return p2(h) + ':' + p2(m) + ':' + p2(s) + ',' + ('00' + (ms % 1000)).slice(-3); }
function srtP(t) { var m = /(\d+):(\d+):(\d+)[,.](\d+)/.exec(t); return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4].padEnd(3, '0')) / 1000 : null; }
async function exportSub() {
  try {
    if (!(await refresh())) return;
    var L = S.layers.slice().sort(function (a, b) { return a.in - b.in; }).filter(function (l) { return l.text.trim(); });
    if (!L.length) throw E('אין שכבות טקסט עם תוכן לייצוא.');
    var r = window.cep.fs.showSaveDialogEx('ייצוא כתוביות', '', ['srt', 'txt'], S.comp.name + '.srt', ''); if (!r || r.err !== 0 || !r.data) return;
    var out = /\.txt$/i.test(r.data) ? L.map(function (l) { return l.text.replace(/\r/g, '\n'); }).join('\n\n') : L.map(function (l, i) { return (i + 1) + '\n' + srtT(l.in) + ' --> ' + srtT(l.out) + '\n' + l.text.replace(/\r/g, '\n'); }).join('\n\n') + '\n';
    fs.writeFileSync(r.data, '\ufeff' + out, 'utf8'); toast('הקובץ נשמר.');
  } catch (e) { fail(e); }
}
async function importSub() {
  try {
    if (!(await refresh())) return;
    var r = window.cep.fs.showOpenDialogEx(false, false, 'ייבוא כתוביות', '', ['srt'], '', ''); if (!r || r.err !== 0 || !r.data || !r.data.length) return;
    var txt = fs.readFileSync(r.data[0], 'utf8').replace(/^\ufeff/, '').replace(/\r\n/g, '\n'), segs = [];
    txt.split(/\n\n+/).forEach(function (b) { var l = b.split('\n'), i = l.findIndex(function (x) { return x.indexOf('-->') > -1; }); if (i < 0) return; var tt = l[i].split('-->'), s = srtP(tt[0]), e = srtP(tt[1]), t = l.slice(i + 1).join(' ').trim(); if (s != null && e != null && t) segs.push({ start: s, end: e, text: t, conf: 100 }); });
    if (!segs.length) throw E('לא נמצאו כתוביות תקינות בקובץ.');
    var sel = S.layers.filter(function (l) { return S.sel[l.i]; }); if (!sel.length) throw E('לא נבחרו שכבות טקסט.');
    S.segs = segs; S.rows = matchRows(segs, sel); renderRows(); toast('נטענו ' + segs.length + ' כתוביות. בדוק ולחץ "תצוגת תרגום".');
  } catch (e) { fail(e); }
}

/* ---------- presets ---------- */
var PK = 'lc_presets_v1';
var BUILTIN = [
  { id: 'b1', name: 'כתוביות סרט באנגלית', d: { src: 'auto', tgt: 'en', style: 'cinematic', cap: 'sentence', design: true, fit: false, breaks: false, tol: 'normal', stt: 'whisper-large-v3-turbo' } },
  { id: 'b2', name: 'עברית לאנגלית', d: { src: 'he', tgt: 'en', style: 'natural', cap: 'keep', design: true, fit: false, breaks: false, tol: 'normal', stt: 'whisper-large-v3-turbo' } },
  { id: 'b3', name: 'אותיות גדולות קולנועי', d: { src: 'auto', tgt: 'en', style: 'cinematic', cap: 'upper', design: true, fit: false, breaks: false, tol: 'normal', stt: 'whisper-large-v3-turbo' } },
  { id: 'b4', name: 'שמירת עיצוב מקורי', d: { src: 'auto', tgt: 'en', style: 'accurate', cap: 'keep', design: true, fit: false, breaks: false, tol: 'strict', stt: 'whisper-large-v3' } },
  { id: 'b5', name: 'דיאלוג טבעי', d: { src: 'auto', tgt: 'en', style: 'natural', cap: 'sentence', design: true, fit: false, breaks: false, tol: 'normal', stt: 'whisper-large-v3-turbo' } },
  { id: 'b6', name: 'כיתובים לרשתות חברתיות', d: { src: 'auto', tgt: 'en', style: 'natural', cap: 'sentence', design: false, fit: true, breaks: false, tol: 'loose', stt: 'whisper-large-v3-turbo' } }
];
var PS = { list: [], def: 'b2' };
function loadP() { try { var j = JSON.parse(localStorage.getItem(PK)); if (j && j.list) PS = j; } catch (e) {} if (!PS.list.length) PS.list = JSON.parse(JSON.stringify(BUILTIN)); }
function saveP() { localStorage.setItem(PK, JSON.stringify(PS)); }
function curSettings() { return { src: $('#srcLang').value, tgt: $('#tgtLang').value, style: S.style, cap: $('#capSel').value, design: $('#fDesign').checked, fit: $('#fFit').checked, breaks: $('#fBreaks').checked, tol: $('#tol').value, stt: cfg.stt }; }
function setStyle(v) { S.style = v; $$('#styleSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === v); }); }
function lockFmt() { var l = $('#fDesign').checked; $('#fFit').disabled = $('#fBreaks').disabled = l; if (l) { $('#fFit').checked = false; $('#fBreaks').checked = false; } }
function useSettings(d) { $('#srcLang').value = d.src; $('#tgtLang').value = d.tgt; setStyle(d.style); $('#capSel').value = d.cap; $('#fDesign').checked = d.design; $('#fFit').checked = d.fit; $('#fBreaks').checked = d.breaks; $('#tol').value = d.tol; if (d.stt) { cfg.stt = d.stt; saveCfg(); } lockFmt(); }
function fillPresets() { $('#presetSel').innerHTML = PS.list.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name) + (p.id === PS.def ? ' (ברירת מחדל)' : '') + '</option>'; }).join(''); }
function curPreset() { return PS.list.filter(function (p) { return p.id === $('#presetSel').value; })[0]; }
function uid() { return 'p' + Date.now().toString(36) + Math.floor(Math.random() * 1e4); }
function bindPresets() {
  $('#presetSel').onchange = function () { var p = curPreset(); if (p) useSettings(p.d); };
  $('#psSave').onclick = async function () { var n = await modal({ title: 'שמירת תבנית חדשה', input: '', msg: 'שם התבנית:' }); if (!n) return; var p = { id: uid(), name: n, d: curSettings() }; PS.list.push(p); saveP(); fillPresets(); $('#presetSel').value = p.id; toast('התבנית נשמרה.'); };
  $('#psUpd').onclick = function () { var p = curPreset(); if (!p) return; p.d = curSettings(); saveP(); toast('התבנית עודכנה.'); };
  $('#psRen').onclick = async function () { var p = curPreset(); if (!p) return; var n = await modal({ title: 'שינוי שם', input: p.name }); if (!n) return; p.name = n; saveP(); fillPresets(); $('#presetSel').value = p.id; };
  $('#psDup').onclick = function () { var p = curPreset(); if (!p) return; var c = { id: uid(), name: p.name + ' (עותק)', d: JSON.parse(JSON.stringify(p.d)) }; PS.list.push(c); saveP(); fillPresets(); $('#presetSel').value = c.id; };
  $('#psDef').onclick = function () { var p = curPreset(); if (!p) return; PS.def = p.id; saveP(); fillPresets(); $('#presetSel').value = p.id; toast('נקבעה כברירת מחדל.'); };
  $('#psDel').onclick = async function () { var p = curPreset(); if (!p) return; if (PS.list.length < 2) return toast('חייבת להישאר לפחות תבנית אחת.', true); if (!(await modal({ title: 'מחיקת תבנית', msg: 'למחוק את "' + p.name + '"?', ok: 'מחק' }))) return; PS.list = PS.list.filter(function (x) { return x.id !== p.id; }); if (PS.def === p.id) PS.def = PS.list[0].id; saveP(); fillPresets(); $('#presetSel').value = PS.def; useSettings(curPreset().d); };
  $('#psExp').onclick = function () { var p = curPreset(); if (!p) return; var r = window.cep.fs.showSaveDialogEx('ייצוא תבנית', '', ['json'], p.name + '.json', ''); if (!r || r.err !== 0 || !r.data) return; fs.writeFileSync(r.data, JSON.stringify({ lcPreset: 1, name: p.name, d: p.d }, null, 1), 'utf8'); toast('התבנית יוצאה.'); };
  $('#psImp').onclick = function () { try { var r = window.cep.fs.showOpenDialogEx(false, false, 'ייבוא תבנית', '', ['json'], '', ''); if (!r || r.err !== 0 || !r.data || !r.data.length) return; var j = JSON.parse(fs.readFileSync(r.data[0], 'utf8')); if (!j.lcPreset || !j.d) throw E('הקובץ אינו תבנית של LC Translate+.'); var p = { id: uid(), name: j.name || 'תבנית מיובאת', d: Object.assign(curSettings(), j.d) }; PS.list.push(p); saveP(); fillPresets(); $('#presetSel').value = p.id; useSettings(p.d); toast('התבנית יובאה.'); } catch (e) { fail(e.he ? e : E('קובץ התבנית פגום.')); } };
}

/* ---------- wiring ---------- */
function init() {
  loadCfg(); loadP();
  $$('section>h2').forEach(function (h) { h.onclick = function () { h.parentElement.classList.toggle('closed'); }; });
  $('#srcLang').innerHTML = Object.keys(LANGS).map(function (k) { return '<option value="' + k + '">' + LANGS[k] + '</option>'; }).join('');
  $('#tgtLang').innerHTML = Object.keys(LANGS).filter(function (k) { return k !== 'auto'; }).map(function (k) { return '<option value="' + k + '">' + LANGS[k] + '</option>'; }).join('');
  fillPresets(); $('#presetSel').value = PS.def; useSettings((PS.list.filter(function (p) { return p.id === PS.def; })[0] || PS.list[0]).d); bindPresets();
  $$('#styleSeg button').forEach(function (b) { b.onclick = function () { setStyle(b.dataset.v); }; });
  $('#fDesign').onchange = lockFmt;
  $('#lyrList').onchange = function (e) { var i = e.target.dataset.i; if (i) { S.sel[i] = e.target.checked; renderLayers(); } };
  $('#selAll').onclick = function () { S.layers.forEach(function (l) { S.sel[l.i] = true; }); renderLayers(); };
  $('#selNone').onclick = function () { S.layers.forEach(function (l) { S.sel[l.i] = false; }); renderLayers(); };
  $('#selAE').onclick = async function () { await refresh(); var any = S.layers.some(function (l) { return l.sel; }); if (!any) return toast('לא נבחרו שכבות טקסט ב-After Effects.', true); S.layers.forEach(function (l) { S.sel[l.i] = !!l.sel; }); renderLayers(); };
  $('#btnRefresh').onclick = refresh; $('#btnAnalyze').onclick = analyze; $('#btnPrev').onclick = translateAll; $('#btnApply').onclick = apply; $('#btnRestore').onclick = restore;
  $('#btnCancel').onclick = function () { if (S.busy) { S.cancel = true; note('מבטל...'); } else { S.rows = []; renderRows(); note('מוכן.'); } };
  $('#btnCopy').onclick = function () { var t = S.rows.filter(function (r) { return r.tr.trim() && r.st !== 'rejected'; }).map(function (r) { return r.tr; }).join('\n'); if (!t) return toast('אין תרגום להעתקה.', true); copyText(t); toast('התרגום הועתק.'); };
  $('#rows').addEventListener('input', function (e) { var k = e.target.closest('.pv'); if (!k || !e.target.dataset.f) return; S.rows[+k.dataset.k][e.target.dataset.f] = e.target.value; });
  $('#rows').addEventListener('click', function (e) {
    var a = e.target.dataset.a, k = e.target.closest('.pv'); if (!a || !k) return; k = +k.dataset.k; var r = S.rows[k];
    if (a === 'play') listen(k); else if (a === 're') retranslate(k);
    else { if (a === 'ok') { if (!r.li) return toast('לשורה זו אין שכבת טקסט מתאימה.', true); r.st = 'approved'; } else if (a === 'no') r.st = 'rejected'; else if (a === 'ex') r.st = r.st === 'excluded' ? 'pending' : 'excluded'; renderRows(); }
  });
  $$('[data-q]').forEach(function (b) { b.onclick = function () { qtools(b.dataset.q); }; });
  $('#gear').onclick = function () { $('#keyIn').value = cfg.key; $('#sttSel').value = cfg.stt; $('#llmIn').value = cfg.llm; $('#ffIn').value = cfg.ffmpeg; $('#zm').value = cfg.zoom; $('#ffNote').textContent = ffPath() ? 'ffmpeg נמצא ומוכן.' : 'ffmpeg לא נמצא. לחץ להורדה אוטומטית.'; $('#keyNote').textContent = ''; $('#ovSet').classList.add('on'); };
  $('#setClose').onclick = function () { $('#ovSet').classList.remove('on'); };
  $('#setSave').onclick = function () { cfg.key = $('#keyIn').value.trim(); cfg.stt = $('#sttSel').value; cfg.llm = $('#llmIn').value.trim() || 'llama-3.3-70b-versatile'; cfg.ffmpeg = $('#ffIn').value.trim(); cfg.zoom = +$('#zm').value; try { saveCfg(); toast('ההגדרות נשמרו.'); $('#ovSet').classList.remove('on'); } catch (e) { toast('שמירת ההגדרות נכשלה.', true); } };
  $('#zm').oninput = function () { $('#panel').style.zoom = $('#zm').value / 100; };
  $('#keyShow').onclick = function () { var i = $('#keyIn'); i.style.webkitTextSecurity = i.style.webkitTextSecurity === 'none' ? 'disc' : 'none'; };
  $('#keyTest').onclick = async function () { var old = cfg.key; try { cfg.key = $('#keyIn').value.trim(); cfg.llm = $('#llmIn').value.trim() || cfg.llm; if (!cfg.key) throw E('הדבק מפתח קודם.'); $('#keyNote').textContent = 'בודק...'; var j = await chat('Reply with JSON {"ok":true}', 'ping'); $('#keyNote').textContent = j ? 'החיבור תקין.' : 'תגובה לא צפויה.'; } catch (e) { $('#keyNote').textContent = e.he ? e.message : 'הבדיקה נכשלה.'; cfg.key = old; } };
  $('#ffDl').onclick = async function () { try { await getFF(); } catch (e) { $('#ffNote').textContent = e.he ? e.message : 'ההורדה נכשלה.'; } };
  $$('[data-url]').forEach(function (a) { a.onclick = function () { openUrl(a.dataset.url); }; });
  $('#help').onclick = function () { $('#ovHelp').classList.add('on'); }; $('#helpClose').onclick = function () { $('#ovHelp').classList.remove('on'); };
  $$('.ov:not(.c)').forEach(function (o) { o.addEventListener('click', function (e) { if (e.target === o) o.classList.remove('on'); }); });
  $('#panel').style.zoom = cfg.zoom / 100;
  window.addEventListener('focus', function () { if (!S.busy) refresh(); });
  refresh(); if (!cfg.key) note('כדי להתחיל: פתח את ההגדרות (⚙) והדבק מפתח API של Groq.');
}
init();
})();
