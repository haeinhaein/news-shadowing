import * as db from "./db.js";
import { hasKanji, highLow, rubyParts, setReading, splitSentences } from "./analysis.js";
import { alignMorae, pitchPoints, trackPitch } from "./pitch.js";
import { speechPlayer, videoId, youtubePlayer } from "./player.js";
import { JOYO } from "./joyo.js";

const $ = (s) => document.querySelector(s), app = $("#app"), sheet = $("#sheet");
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k in e && typeof v !== "string") e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return e;
}
const fill = (el, ...kids) => el.replaceChildren(...kids.flat(9).filter((x) => x != null && x !== false));
const btn = (text, onclick, cls = "", props = {}) => h("button", { type: "button", class: cls, onclick, ...props }, text);
let toastTimer;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3500); }
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { console.error(e); toast(e?.message || "문제가 생겼어요."); } };
const uid = () => (crypto.randomUUID?.() ?? String(Date.now()) + Math.random().toString(36).slice(2));
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const settings = { furi: "hard", rate: 1, loop: false, together: false, ...store.get("settings", {}) };
const setSetting = (k, v) => { settings[k] = v; store.set("settings", settings); };
const time = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;

// ---------- 화면 이동 ----------
let cleanup = null, turn = 0;
const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };
async function route() {
  const my = ++turn;
  cleanup?.(); cleanup = null; closeSheet(false);
  const [, page, id, n] = location.hash.split("/");
  const view = { new: viewNew, tap: viewTap, play: viewPlay, vocab: viewVocab }[page] ?? viewHome;
  try { await view(() => my === turn, id, Number(n) || 0); if (my === turn) scrollTo(0, 0); }
  catch (e) { console.error(e); if (my === turn) fill(app, top("문제가 생겼어요"), h("p", {}, e.message)); }
}
const top = (title, back = "#/", ...extra) => h("header", {}, back && btn("‹ 뒤로", () => go(back), "plain"), h("h1", {}, title), ...extra);
const foot = (...b) => h("div", { class: "foot" }, h("div", {}, ...b));

function openSheet(...kids) { $("#toast").hidden = true; sheet.replaceChildren(h("div", { role: "dialog", "aria-modal": "true" }, ...kids)); sheet.hidden = false; sheet.querySelector("button")?.focus({ preventScroll: true }); }
let sheetClosed = null;
function closeSheet(run = true) { sheet.hidden = true; sheet.replaceChildren(); const f = sheetClosed; sheetClosed = null; if (run) f?.(); }
sheet.addEventListener("click", (e) => { if (e.target === sheet) closeSheet(); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && !sheet.hidden) closeSheet(); });

// ---------- 대본 분석 ----------
let worker, seq = 0; const waiting = new Map();
function analyze(texts, onProgress) {
  if (!worker) {
    worker = new Worker("analyze-worker.js", { type: "module" });
    worker.onmessage = ({ data }) => {
      if (data.progress) { for (const w of waiting.values()) w.onProgress?.(data.progress); return; }
      const w = waiting.get(data.id); waiting.delete(data.id);
      data.error ? w?.no(new Error(`대본을 분석하지 못했어요. ${data.error}`)) : w?.ok(data.result);
    };
    worker.onerror = () => { for (const w of waiting.values()) w.no(new Error("분석기를 시작하지 못했어요. 브라우저를 최신으로 업데이트해 주세요.")); waiting.clear(); worker = null; };
  }
  return new Promise((ok, no) => { const id = ++seq; waiting.set(id, { ok, no, onProgress }); worker.postMessage({ id, texts }); });
}

// ---------- 첫 화면 ----------
const SAMPLE = `政府は、物価の上昇を受けて、新たな経済対策を講じる方針を固めました。
対策には、電気料金の負担を軽減するための支援などが盛り込まれる見通しです。
総額は15兆円規模に上るとみられ、来月にも具体的な内容を公表するということです。
一方、財源をどのように確保するのか、懸念の声も広がっています。`;
async function viewHome(alive) {
  const [news, vocab] = await Promise.all([db.all("news"), db.all("vocab")]);
  if (!alive()) return;
  news.sort((a, b) => b.created - a.created);
  const last = store.get("lastBackup", 0), old = news.length && Date.now() - Math.max(last, Math.min(...news.map((n) => n.created))) > 7 * 864e5;
  const file = h("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: guard(async () => { if (file.files[0]) await importBackup(file.files[0]); }) });
  fill(app, top("뉴스 쉐도잉", null, btn(`단어장 ${vocab.length}`, () => go("#/vocab"))),
    old && h("div", { class: "note" }, "백업한 지 일주일이 넘었어요. 아래 '백업 내보내기'로 파일을 저장해 두세요."),
    news.map((n) => h("button", { type: "button", class: "item", onclick: () => go(ready(n) ? `#/play/${n.id}/${n.at ?? 0}` : `#/tap/${n.id}`) }, h("b", { lang: "ja" }, n.title),
      h("span", { class: "sub" }, `문장 ${n.sentences.length}개 · ${n.video ? "유튜브" : "기기 음성"}${ready(n) ? "" : " · 문장 끝 정하기 필요"}`))),
    !news.length && h("p", { class: "sub" }, "아직 뉴스가 없어요. 예문으로 먼저 써보거나, 연습할 뉴스를 추가해 보세요."),
    !news.length && btn("예문으로 써보기", guard((e) => create({ title: "예문: 경제 대책", video: null, script: SAMPLE }, e.target)), "wide"),
    h("h2", {}, "백업"), h("p", { class: "sub" }, "뉴스와 단어장은 이 기기에만 저장돼요. 다른 기기로 옮길 때도 이 파일을 쓰면 됩니다. 녹음은 들어가지 않아요."),
    h("div", { class: "row" }, btn("백업 내보내기", guard(exportBackup), "g", { disabled: !news.length && !vocab.length }), btn("가져오기", () => file.click(), "g"), file),
    foot(btn("새 뉴스 추가", () => go("#/new"), "pri")));
}
const ready = (n) => !n.video || n.sentences.every((s) => s.end > s.start);

async function exportBackup() {
  const data = { app: "news-shadowing", version: 1, news: await db.all("news"), vocab: await db.all("vocab") };
  const a = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" })), download: `shadowing-${new Date().toLocaleDateString("sv")}.json` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  store.set("lastBackup", Date.now()); toast("백업 파일을 저장했어요.");
}
const okSentence = (s) => s && typeof s.text === "string" && Array.isArray(s.tokens) && Array.isArray(s.morae) && Array.isArray(s.phrases) && s.tokens.every((t) => typeof t.t === "string" && typeof t.r === "string");
async function importBackup(f) {
  let d; try { d = JSON.parse(await f.text()); } catch { throw new Error("백업 파일이 아니에요."); }
  if (d?.app !== "news-shadowing" || !Array.isArray(d.news) || !Array.isArray(d.vocab)) throw new Error("이 앱의 백업 파일이 아니에요.");
  const have = new Set((await db.all("news")).map((n) => n.id)), words = new Map((await db.all("vocab")).map((v) => [v.id, v]));
  let n = 0, v = 0;
  for (const x of d.news) if (typeof x?.id === "string" && !have.has(x.id) && Array.isArray(x.sentences) && x.sentences.length && x.sentences.every(okSentence)) { x.title = String(x.title); x.video = videoId(String(x.video ?? "")); await db.put("news", x); n++; }
  for (const x of d.vocab) {
    if (typeof x?.id !== "string" || typeof x.word !== "string") continue;
    const mine = words.get(x.id);
    if (!mine) { await db.put("vocab", x); v++; } else if (!mine.ko && x.ko) { await db.put("vocab", { ...mine, ko: x.ko, ja: x.ja, use: x.use }); v++; }
  }
  toast(`뉴스 ${n}개, 단어 ${v}개를 가져왔어요.`); route();
}

// ---------- 새 뉴스 ----------
async function viewNew() {
  const title = h("input", { id: "title", placeholder: "비워두면 첫 문장으로 정해요" }), link = h("input", { id: "link", type: "url", inputmode: "url", placeholder: "https://youtu.be/…" });
  const script = h("textarea", { id: "script", lang: "ja", placeholder: "기사 본문을 붙여넣으세요" });
  fill(app, top("새 뉴스"),
    h("label", { for: "link" }, "유튜브 링크"), link, h("label", { for: "script" }, "대본 (기사 본문)"), script, h("label", { for: "title" }, "제목 (선택)"), title,
    h("p", { class: "sub" }, "링크를 비워두면 기기의 일본어 음성으로 연습해요. 영상에서 읽지 않는 문장은 다음 화면에서 뺄 수 있어요."),
    foot(btn("문장 나누기", guard(async (e) => {
      const video = link.value.trim() ? videoId(link.value) : null;
      if (link.value.trim() && !video) throw new Error("유튜브 링크가 맞는지 확인해 주세요.");
      await create({ title: title.value.trim(), video, script: script.value }, e.target);
    }), "pri")));
}
async function create({ title, video, script }, button) {
  const texts = splitSentences(script), label = button.textContent;
  if (!texts.some((t) => /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(t))) throw new Error("일본어 대본을 붙여넣어 주세요.");
  button.disabled = true; button.textContent = "대본 분석 중…";
  try {
    const res = await analyze(texts, (p) => { button.textContent = `사전 준비 중 ${Math.round(p * 100)}% (처음 한 번)`; });
    const n = { id: uid(), created: Date.now(), title: title || texts[0].slice(0, 24), video, sentences: res.map((s) => ({ id: uid(), start: 0, end: 0, ...s })) };
    await db.put("news", n); navigator.storage?.persist?.().catch?.(() => {});
    go(video ? `#/tap/${n.id}` : `#/play/${n.id}/0`);
  } finally { button.disabled = false; button.textContent = label; }
}

// ---------- 문장 끝 정하기 ----------
const REACT = 0.2; // 듣고 누르기까지 늦는 시간(초)
async function viewTap(alive, id) {
  const n = await db.get("news", id); if (!alive()) return; if (!n?.video) return go("#/");
  const box = h("div", { class: "video" }, "영상 불러오는 중…"), list = h("div"), help = h("p", { class: "sub" });
  let i = n.sentences.findIndex((s) => !(s.end > s.start)), started = i > 0, player, rate = 1;
  if (i < 0) i = n.sentences.length;
  const main = btn("", guard(tap), "pri"), undo = btn("방금 탭 취소", guard(back)), gap = btn("여기서 시작", guard(restart));
  const save = () => db.put("news", n), mark = () => Math.max(0, player.now() - REACT * rate);
  const speed = seg([[0.75, "0.75배"], [1, "1배"]], () => rate, (v) => { rate = v; player?.rate(v); });
  async function tap() {
    if (i >= n.sentences.length) return go(`#/play/${id}/0`);
    const s = n.sentences[i];
    if (!started) { s.start = mark(); started = true; }
    else {
      const t = mark(); if (t < s.start + 0.4) throw new Error("문장이 너무 짧아요. 문장이 끝날 때 눌러 주세요.");
      s.end = t; if (n.sentences[++i]) n.sentences[i].start = t; else player.pause();
      await save();
    }
    draw();
  }
  async function back() {
    if (i > 0 && !(i < n.sentences.length && !started)) { n.sentences[--i].end = 0; started = true; player.seek(n.sentences[i].start); player.play(); }
    else started = false;
    await save(); draw();
  }
  async function restart() { n.sentences[i].start = mark(); toast("다음 문장이 여기서 시작돼요."); draw(); }
  async function remove(k) { if (n.sentences.length < 2) return; n.sentences.splice(k, 1); await save(); draw(); }
  function draw() {
    const end = i >= n.sentences.length;
    main.textContent = end ? "연습 시작" : started ? "여기서 문장 끝" : "첫 문장 시작";
    undo.disabled = !started && i === 0; gap.disabled = !started || end;
    help.textContent = end ? "모두 정했어요. 연습하면서 조금씩 고칠 수 있어요." : started ? "파란 문장이 끝나는 순간 누르세요. 중간에 인터뷰가 나오면, 다음 문장이 시작될 때 '여기서 시작'을 누르세요." : "영상을 재생하고, 첫 문장이 시작되는 순간 누르세요.";
    list.replaceChildren(...n.sentences.map((s, k) => h("div", { class: `sen${k === i ? " on" : ""}` }, h("div", { lang: "ja" }, s.text),
      h("div", { class: "row sub" }, h("span", { class: "g" }, s.end > s.start ? `${time(s.start)} ~ ${time(s.end)}` : k === i && started ? `${time(s.start)} ~` : ""), k >= i && !(k === i && started) && btn("영상에 없어요, 빼기", guard(() => remove(k)), "plain")))));
    list.children[i]?.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  main.disabled = true;
  fill(app, top("문장 끝 정하기"), h("div", { style: "position:sticky;top:0;background:#fff;z-index:1;padding-bottom:6px" }, box, h("div", { class: "row", style: "margin-top:8px" }, speed, undo, gap)), help, list, foot(main));
  draw();
  const p = await youtubePlayer(box, n.video, (m) => box.replaceChildren(h("p", {}, m)));
  if (!alive()) return p.destroy();
  player = p; main.disabled = false; cleanup = () => p.destroy();
  if (i > 0 && i < n.sentences.length) p.seek(n.sentences[i].start);
}
function seg(options, get, set) {
  const box = h("div", { class: "seg" }), draw = () => box.replaceChildren(...options.map(([v, t]) => btn(t, () => { set(v); draw(); }, "", { "aria-pressed": String(get() === v) })));
  draw(); return box;
}
const chip = (text, get, set) => { const b = btn(text, () => { set(!get()); b.setAttribute("aria-pressed", String(get())); }, "chip", { "aria-pressed": String(get()) }); return b; };

// ---------- 연습 ----------
const vocabId = (t) => `${t.base}|${t.pos}`;
const isHard = (t) => t.proper || /[0-9０-９]/.test(t.t) || [...t.t].some((c) => hasKanji(c) && c !== "々" && !JOYO.has(c));
async function viewPlay(alive, id, n0) {
  const [news, words] = await Promise.all([db.get("news", id), db.all("vocab")]); if (!alive()) return; if (!news) return go("#/");
  if (!ready(news)) return go(`#/tap/${id}`);
  const vocab = new Map(words.map((v) => [v.id, v]));
  let k = Math.min(n0, news.sentences.length - 1), hidden = false, editing = false, player = null, points = [], result = null, recorder = null, playGen = 0, urls = [];
  const S = () => news.sentences[k], save = () => db.put("news", news);
  const box = h("div", { class: `video${news.video ? "" : " tts"}` }, news.video ? "영상 불러오는 중…" : "영상 없이 기기의 일본어 음성으로 읽어요. 음성은 기기마다 달라요.");
  const body = h("div"), listen = btn("듣기", guard(toggleListen)), rec = btn("녹음", guard(toggleRec), "rec"), next = btn("다음", () => move(1));

  async function toggleListen() {
    if (player.playing() || listen.dataset.on) { stopPlay(); return; }
    const my = ++playGen; listen.dataset.on = "1"; listen.textContent = "멈춤";
    try {
      do {
        const t0 = performance.now(), s = S(), done = await player.segment(s);
        if (!done || my !== playGen) return;
        if (!news.video && settings.rate === 1) { const first = !s.spoken; s.spoken = (performance.now() - t0) / 1000; await save(); if (first) await draw(); }
        if (settings.loop) await new Promise((r) => setTimeout(r, 700));
      } while (settings.loop && my === playGen);
    } finally { if (my === playGen) idle(); }
  }
  const idle = () => { delete listen.dataset.on; listen.textContent = "듣기"; };
  function stopPlay() { playGen++; player?.pause(); idle(); }

  async function toggleRec() {
    if (recorder) return recorder.finish();
    stopPlay(); body.querySelectorAll("audio").forEach((a) => a.pause());
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error("이 브라우저에서는 녹음할 수 없어요. 크롬에서 https 주소로 열어 주세요.");
    rec.disabled = true;
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); }
    catch (e) { throw new Error(e.name === "NotAllowedError" ? "마이크 사용을 허용해 주세요. 주소창 왼쪽 아이콘에서 바꿀 수 있어요." : "마이크를 찾지 못했어요."); }
    finally { rec.disabled = false; }
    if (!alive()) return stream.getTracks().forEach((t) => t.stop());
    const s = S(), mr = new MediaRecorder(stream), parts = []; let auto = 0, dropped = false;
    const close = () => { clearTimeout(auto); stream.getTracks().forEach((t) => t.stop()); recorder = null; rec.textContent = "녹음"; };
    mr.ondataavailable = (e) => e.data.size && parts.push(e.data);
    mr.onstop = guard(async () => { close(); if (dropped) return;
      const r = { id: `${s.id}:last`, blob: new Blob(parts, { type: mr.mimeType }), at: Date.now() };
      await db.put("rec", r); if (alive() && S() === s) { await measure(r); await draw(); } });
    recorder = { finish: () => { stopPlay(); if (mr.state !== "inactive") mr.stop(); }, drop: () => { dropped = true; if (mr.state !== "inactive") mr.stop(); close(); } };
    mr.start(); rec.textContent = "녹음 끝";
    auto = setTimeout(() => recorder?.finish(), 60000);
    if (settings.together) { const me = recorder; if (await player.segment(s) && recorder === me) { clearTimeout(auto); auto = setTimeout(() => recorder === me && me.finish(), 1500); } }
  }
  async function measure(r) {
    points = []; result = null;
    const ctx = new (window.AudioContext ?? window.webkitAudioContext)({ sampleRate: 16000 });
    try {
      const a = await ctx.decodeAudioData(await r.blob.arrayBuffer()), tr = trackPitch(a.getChannelData(0), a.sampleRate), s = S(), groups = [0];
      for (const p of s.phrases) { groups[groups.length - 1] += p.m1 - p.m0; if (p.pause && p !== s.phrases.at(-1)) groups.push(0); }
      const al = alignMorae(tr, groups);
      if (!al) { result = { quiet: true }; return; }
      points = pitchPoints(tr, al.pieces, highLow(s.phrases)); result = { duration: al.duration };
    } catch (e) { console.error(e); result = { failed: true }; } finally { ctx.close(); }
  }
  async function move(d) {
    if (recorder) recorder.drop();
    stopPlay(); k = Math.max(0, Math.min(news.sentences.length - 1, k + d)); news.at = k; editing = false; points = []; result = null;
    history.replaceState(null, "", `#/play/${id}/${k}`); await save();
    const s = S(), r = await db.get("rec", `${s.id}:last`); if (S() !== s || !alive()) return;
    if (r) await measure(r); if (S() !== s || !alive()) return;
    await draw(); scrollTo(0, 0);
  }

  function wordEl(t, i) {
    if (t.m0 === t.m1) return t.t;
    const v = vocab.get(vocabId(t)), show = settings.furi === "all" || (settings.furi === "hard" && (isHard(t) || t.pin));
    const kids = show ? rubyParts(t.t, t.r).map(([a, r]) => (r ? h("ruby", {}, a, h("rt", {}, r)) : a)) : [t.t];
    const open = () => !hidden && wordSheet(i);
    return h("span", { class: `w${v ? " saved" : ""}`, role: "button", tabindex: "0", onclick: open, onkeydown: (e) => { if (e.key === "Enter") open(); } }, kids);
  }
  async function wordSheet(i) {
    stopPlay(); const s = S(), t = s.tokens[i], key = vocabId(t), v = vocab.get(key);
    const reading = h("input", { id: "yomi", lang: "ja", value: t.r }), dirty = () => draw();
    const change = guard(async (f) => { f(); await save(); closeSheet(false); dirty(); });
    openSheet(h("div", { class: "row" }, h("h2", { lang: "ja", class: "g" }, v?.word ?? t.base), btn("닫기", () => closeSheet())),
      h("p", { lang: "ja", class: "sub" }, v?.yomi || t.r),
      v?.ko ? h("p", {}, v.ko) : h("p", { class: "sub" }, v ? "저장했어요. 뜻은 단어장에서 Claude에게 받아 넣을 수 있어요." : "아직 저장하지 않은 단어예요."),
      v?.ja && h("details", {}, h("summary", { lang: "ja" }, "日本語の説明"), h("p", { lang: "ja" }, v.ja)), v?.use && h("p", { lang: "ja", class: "sub" }, `例: ${v.use}`),
      h("div", { class: "row" },
        v ? btn("단어장에서 빼기", guard(async () => { await db.del("vocab", key); vocab.delete(key); closeSheet(false); dirty(); }), "g")
          : btn("단어장에 저장", guard(async () => { const [b] = await analyze([t.base]); const x = { id: key, word: t.base, yomi: b.morae.join(""), acc: b.phrases.length === 1 ? b.phrases[0].acc : null, news: id, sentence: s.id, example: s.text, ko: "", ja: "", use: "", created: Date.now() }; await db.put("vocab", x); vocab.set(key, x); closeSheet(false); dirty(); }), "pri g"),
        hasKanji(t.t) && !isHard(t) && btn(t.pin ? "후리가나 기본으로" : "후리가나 항상 표시", () => change(() => { t.pin = !t.pin; }), "g")),
      h("label", { for: "yomi" }, "읽기가 틀렸으면 고치세요 (は는 소리대로 わ)"),
      h("div", { class: "row" }, h("div", { class: "g" }, reading), btn("고치기", () => change(() => { if (!/^[ぁ-ゖァ-ヴー\s]+$/.test(reading.value) || !setReading(s, i, reading.value)) throw new Error("히라가나로 써 주세요."); points = []; }))));
  }

  function chart() {
    const s = S(), hl = highLow(s.phrases), W = 28, H = 150, P = 14, y = (v) => 82 - Math.max(-0.8, Math.min(1.7, v)) * 38, NS = "http://www.w3.org/2000/svg";
    const el = (n, a, txt) => { const e = document.createElementNS(NS, n); for (const q in a) e.setAttribute(q, a[q]); if (txt) e.textContent = txt; return e; };
    const width = Math.max(P * 2 + s.morae.length * W, 200), svg = el("svg", { width, height: H, viewBox: `0 0 ${width} ${H}`, role: "img", "aria-label": "예상 억양과 내 목소리 음높이" });
    for (const p of s.phrases) {
      if (p.m0) svg.append(el("line", { x1: P + p.m0 * W, x2: P + p.m0 * W, y1: 8, y2: H - 8, stroke: "#c3cbd6", "stroke-dasharray": p.pause ? "" : "3 4" }));
      const xy = []; for (let m = p.m0; m < p.m1; m++) xy.push([P + (m + 0.5) * W, y(hl[m])]);
      svg.append(el("polyline", { points: xy.map((q) => q.join()).join(" "), fill: "none", stroke: "#1f5fd0", "stroke-width": 3 }));
      for (const [cx, cy] of xy) svg.append(el("circle", { cx, cy, r: 4, fill: "#1f5fd0" }));
    }
    let run = []; const flush = () => { if (run.length > 2) svg.append(el("polyline", { points: run.map((q) => `${(P + q.x * W).toFixed(1)},${y(q.y).toFixed(1)}`).join(" "), fill: "none", stroke: "#c9530f", "stroke-width": 3, "stroke-linecap": "round", "stroke-linejoin": "round" })); run = []; };
    for (const q of points) { if (run.length && q.i - run.at(-1).i > 3) flush(); run.push(q); } flush();
    s.morae.forEach((m, i) => { svg.append(el("text", { x: P + (i + 0.5) * W, y: H - 12, "text-anchor": "middle", "font-size": m.length > 1 ? 12 : 16, fill: "#1c2430", lang: "ja" }, m));
      if (editing) { const hit = el("rect", { x: P + i * W, y: 0, width: W, height: H, fill: "transparent", class: "hit" }); hit.addEventListener("click", guard(async () => { const p = s.phrases.find((q) => i >= q.m0 && i < q.m1), a = i - p.m0 + 1; p.acc = p.acc === a ? 0 : a; await save(); const x = c.scrollLeft; await draw(); body.querySelector(".chart").scrollLeft = x; })); svg.append(hit); } });
    const c = h("div", { class: `chart${editing ? " edit" : ""}`, tabindex: "0" }, svg); return c;
  }
  function speed() {
    const s = S(), n = s.morae.length, orig = news.video ? s.end - s.start : s.spoken, me = result?.duration, max = Math.max(orig || 0, me || 0);
    const row = (name, d, color) => d > 0 && [h("div", { class: "sub" }, `${name} ${d.toFixed(1)}초 · 초당 ${(n / d).toFixed(1)}박`), h("div", { class: "bar", style: `background:${color};width:${(d / max) * 100}%` })];
    return [h("h2", {}, "속도"), !max && h("p", { class: "sub" }, "듣고 녹음하면 원본과 비교해서 보여줘요."), row(news.video ? "원본" : "기기 음성", orig, "#1f5fd0"), row("나", me, "#c9530f")];
  }
  const adjust = (key, d) => btn(`${d > 0 ? "+" : "−"}0.3초`, guard(async () => { const s = S(), v = Math.max(0, Math.round((s[key] + d) * 100) / 100); if ((key === "start" ? s.end - v : v - s.start) < 0.4) throw new Error("문장이 너무 짧아져요."); s[key] = v; await save(); await draw(); }), "g");
  async function draw() {
    const s = S(), last = await db.get("rec", `${s.id}:last`), best = await db.get("rec", `${s.id}:best`); if (S() !== s || !alive()) return;
    urls.forEach(URL.revokeObjectURL); urls = [];
    const audio = (r) => { const u = URL.createObjectURL(r.blob); urls.push(u); return h("audio", { controls: true, src: u, onplay: stopPlay }); };
    const x = body.querySelector(".chart")?.scrollLeft ?? 0;
    fill(body,
      h("div", { class: "row", style: "margin-top:10px" }, btn("‹ 이전", () => move(-1), "plain", { disabled: k === 0 }), h("span", { class: "g sub", style: "text-align:center" }, `${k + 1} / ${news.sentences.length}`), chip("대본 가리기", () => hidden, (v) => { hidden = v; draw(); })),
      h("div", { class: `text${hidden ? " hide" : ""}`, lang: "ja", "aria-hidden": String(hidden) }, s.tokens.map(wordEl)),
      h("div", { class: "row" }, seg([["all", "전체"], ["hard", "어려운 것"], ["none", "숨김"]], () => settings.furi, (v) => { setSetting("furi", v); draw(); }), h("span", { class: "sub" }, "후리가나")),
      h("div", { class: "row", style: "margin-top:8px" }, seg([[0.5, "0.5배"], [0.75, "0.75배"], [1, "1배"]], () => settings.rate, (v) => { setSetting("rate", v); player?.rate(v); }), chip("계속 반복", () => settings.loop, (v) => setSetting("loop", v)), chip("같이 틀고 녹음", () => settings.together, (v) => { setSetting("together", v); if (v) toast("이어폰을 써 주세요. 스피커 소리가 함께 녹음돼요."); })),
      h("h2", {}, "억양"), chart(),
      h("div", { class: "legend" }, h("i", { style: "background:#1f5fd0" }), "예상 억양  ", h("i", { style: "background:#c9530f;margin-left:12px" }), "내 목소리"),
      result?.quiet && h("p", { class: "note" }, "목소리가 잘 들리지 않았어요. 마이크 가까이에서 다시 녹음해 보세요."), result?.failed && h("p", { class: "note" }, "녹음을 분석하지 못했어요. 다시 녹음해 보세요."),
      h("p", { class: "sub" }, editing ? "소리가 떨어지기 직전의 글자를 누르세요. 같은 글자를 다시 누르면 떨어지지 않는 억양이 돼요." : "파란 선은 대본으로 예측한 억양이라 틀릴 수 있어요. 주황 선의 좌우 위치는 대략 맞춘 거예요."),
      btn(editing ? "억양 고치기 끝" : "파란 선 고치기", () => { editing = !editing; draw(); }, "plain"),
      speed(),
      (last || best) && h("h2", {}, "내 녹음"), last && [h("p", { class: "sub" }, "최근"), audio(last), btn("잘한 녹음으로 남기기", guard(async () => { await db.put("rec", { ...last, id: `${s.id}:best` }); await draw(); toast("남겨뒀어요."); }), "plain")], best && [h("p", { class: "sub" }, "잘한 녹음"), audio(best)],
      h("details", {}, h("summary", {}, "이 문장 고치기"),
        news.video && [h("label", {}, `시작 ${time(s.start)}`), h("div", { class: "row" }, adjust("start", -0.3), adjust("start", 0.3)), h("label", {}, `끝 ${time(s.end)}`), h("div", { class: "row" }, adjust("end", -0.3), adjust("end", 0.3)), h("p", {}, btn("문장 끝 처음부터 다시 정하기", guard(async () => { for (const q of news.sentences) q.start = q.end = 0; await save(); go(`#/tap/${id}`); }), "wide"))],
        editText()),
      h("p", {}, btn("이 뉴스 지우기", guard(async () => { if (!confirm("이 뉴스와 녹음을 지울까요? 되돌릴 수 없어요.")) return; for (const q of news.sentences) await db.delPrefix("rec", `${q.id}:`); await db.del("news", id); go("#/"); }), "plain")));
    body.querySelector(".chart").scrollLeft = x; next.disabled = k === news.sentences.length - 1;
  }
  function editText() {
    const s = S(), t = h("textarea", { id: "edit", lang: "ja", style: "min-height:100px" }); t.value = s.text;
    return [h("label", { for: "edit" }, "대본"), t, btn("대본 바꾸기", guard(async () => { const v = t.value.trim().replace(/\s*\n\s*/g, ""); if (!v) throw new Error("대본을 써 주세요."); const [r] = await analyze([v]); Object.assign(s, r); points = []; await save(); await draw(); toast("대본을 바꿨어요."); }), "wide")];
  }
  fill(app, top(news.title), box, body, foot(listen, rec, next));
  listen.disabled = rec.disabled = true;
  cleanup = () => { recorder?.drop(); playGen++; player?.destroy(); urls.forEach(URL.revokeObjectURL); };
  await move(0); if (!alive()) return;
  let p;
  try { p = news.video ? await youtubePlayer(box, news.video, (m) => box.replaceChildren(h("p", {}, m))) : speechPlayer(); }
  catch (e) { box.textContent = e.message; rec.disabled = false; player = { pause() {}, rate() {}, playing: () => false, destroy() {}, segment: async () => { throw e; } }; return; }
  if (!alive()) return p.destroy();
  player = p; p.rate(settings.rate); listen.disabled = rec.disabled = false;
}

// ---------- 단어장 ----------
const promptFor = (list) => `일본어 뉴스에서 고른 단어입니다. 나는 한국어 사용자이고 JLPT N1입니다.
각 단어의 뜻을 예문의 문맥에 맞춰 알려주세요. 아래 형식의 JSON 배열만 코드 블록으로 답해 주세요.
[{"word":"단어 그대로","ko":"짧은 한국어 뜻","ja":"日本語での短い説明","use":"함께 자주 쓰는 표현 하나 (일본어)"}]

${list.map((v) => `- ${v.word} (${v.yomi}) / 예문: ${v.example}`).join("\n")}`;
async function viewVocab(alive) {
  const list = (await db.all("vocab")).sort((a, b) => b.created - a.created); if (!alive()) return;
  const todo = list.filter((v) => !v.ko), paste = h("textarea", { id: "paste", style: "min-height:110px", placeholder: "Claude의 답을 통째로 붙여넣으세요" }), drop = (v) => (v.acc == null ? "" : v.acc === 0 ? " · 떨어지지 않음" : ` · ${v.acc}번째 박 뒤에서 떨어짐`);
  fill(app, top("단어장"),
    !list.length && h("p", { class: "sub" }, "연습 화면에서 단어를 누르면 저장할 수 있어요."),
    todo.length > 0 && [h("h2", {}, `뜻이 없는 단어 ${todo.length}개`), h("p", { class: "sub" }, "요청문을 복사해 Claude 채팅에 붙여넣고, 받은 답을 아래에 붙여넣으세요."),
      btn("뜻 요청문 복사", guard(async () => { const t = promptFor(todo); try { await navigator.clipboard.writeText(t); toast("복사했어요. Claude 채팅에 붙여넣으세요."); } catch { const a = h("textarea", {}); a.value = t; openSheet(h("p", {}, "아래 글을 길게 눌러 복사하세요."), a, btn("닫기", () => closeSheet())); a.select(); } }), "pri wide"),
      h("label", { for: "paste" }, "Claude의 답"), paste,
      btn("뜻 넣기", guard(async () => { const n = await fillMeanings(paste.value, list); toast(`${n}개 단어에 뜻을 넣었어요.`); route(); }), "wide")],
    list.map((v) => h("details", { class: "sen" }, h("summary", { lang: "ja" }, `${v.word} `, h("span", { class: "sub" }, v.yomi)),
      h("p", { class: "sub" }, `${v.yomi}${drop(v)}`), field(v, "ko", "한국어 뜻"), v.ja && h("details", {}, h("summary", { lang: "ja" }, "日本語の説明"), h("p", { lang: "ja" }, v.ja)), v.use && h("p", { lang: "ja" }, v.use), h("p", { lang: "ja", class: "sub" }, v.example),
      h("div", { class: "row" }, btn("이 문장 연습하기", guard(async () => { const n = await db.get("news", v.news), k = n?.sentences.findIndex((s) => s.id === v.sentence) ?? -1; if (k < 0) throw new Error("이 단어가 나온 뉴스가 지워졌어요."); go(`#/play/${v.news}/${k}`); }), "g"), btn("지우기", guard(async () => { await db.del("vocab", v.id); route(); }), "g")))));
}
function field(v, key, label) { const id = `f-${v.id}`, i = h("input", { id, value: v[key] ?? "", onchange: guard(async () => { v[key] = i.value.trim(); await db.put("vocab", v); toast("저장했어요."); }) }); return [h("label", { for: id }, label), i]; }
async function fillMeanings(text, list) {
  const a = text.indexOf("["), b = text.lastIndexOf("]"); let rows;
  try { rows = JSON.parse(text.slice(a, b + 1)); } catch { throw new Error("답을 읽지 못했어요. Claude의 답을 빠짐없이 붙여넣어 주세요."); }
  let n = 0; const s = (x) => (typeof x === "string" ? x.trim() : "");
  for (const r of Array.isArray(rows) ? rows : []) for (const v of list) if (s(r?.word) === v.word && s(r.ko) && !v.ko) { Object.assign(v, { ko: s(r.ko), ja: s(r.ja), use: s(r.use) }); await db.put("vocab", v); n++; }
  if (!n) throw new Error("단어장과 맞는 단어를 찾지 못했어요.");
  return n;
}

addEventListener("hashchange", route);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(console.error);
route();
