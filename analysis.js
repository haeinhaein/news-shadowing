// 형태소 분석 결과(NJD)를 화면에서 쓰는 단어, 박(모라), 악센트 구로 바꾼다. DOM을 쓰지 않는다.
export const toHira = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
export const toKata = (s) => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
export const splitMorae = (kana) => toKata(kana).match(/[ァ-ヴー][ァィゥェォャュョヮ]*/g) ?? [];
export const hasKanji = (s) => /[\p{Script=Han}々〆ヶ]/u.test(s);
const hasDigit = (s) => /[0-9０-９]/.test(s);
const norm = (s) => s.normalize("NFKC").replace(/[〜～]/g, "~").replace(/[−–—‐-]/g, "-").toLowerCase();

/** 대본을 문장으로 나눈다. 「」 안의 마침표에서는 나누지 않는다. */
export function splitSentences(script) {
  const out = [];
  for (const line of script.replace(/\r/g, "").split("\n")) {
    let cur = "", depth = 0;
    for (const c of line.trim()) {
      cur += c;
      if ("「『（(".includes(c)) depth++;
      else if ("」』）)".includes(c)) depth = Math.max(0, depth - 1);
      else if ("。！？!?".includes(c) && depth === 0) { out.push(cur); cur = ""; }
    }
    if (cur) out.push(cur);
  }
  return out.map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
}

const parseRow = (row) => {
  const f = row.split(",");
  // 표기가 쉼표인 단어도 뒤쪽 칸은 밀리지 않는다
  const tail = f.slice(-6), acc = tail[3].split("/");
  return { s: f.slice(0, f.length - 12).join(","), pos: f.at(-12), pos1: f.at(-11), base: tail[0], read: tail[1],
    pron: tail[2].replace(/[’']/g, ""), acc: Number(acc[0]) || 0, joined: tail[5] === "1" };
};

/** 발음 표기의 장음 ー를 원래 읽기의 글자로 되돌린다 (ケーザイ → けいざい). */
function kanaOf(w) {
  const p = splitMorae(w.pron), r = splitMorae(w.read);
  return p.map((m, i) => toHira(m === "ー" && r.length === p.length ? r[i] : m));
}

/** 문장 하나: tokens[{t 원문, r 읽기, pos, base, m0, m1}], morae[가나], phrases[{m0, m1, acc, pause}] */
export function buildSentence(text, njd) {
  const words = njd.map(parseRow);
  const tokens = [], morae = [], phrases = [];
  let at = 0;
  const skip = () => { while (at < text.length && /\s/.test(text[at])) at++; };
  const match = (w) => {
    const target = norm(w.s);
    let e = at, got = "";
    while (e < text.length && got.length < target.length) got += norm(text[e++]);
    return got === target ? e : -1;
  };
  const push = (t, ws) => {
    const m0 = morae.length;
    for (const w of ws) {
      const ms = kanaOf(w);
      if (!ms.length) { if (/[、,，]/.test(w.s) && phrases.length) phrases.at(-1).pause = true; continue; }
      const last = phrases.at(-1);
      if (last && w.joined && !last.pause) last.m1 += ms.length;
      else phrases.push({ m0: morae.length, m1: morae.length + ms.length, acc: w.acc, pause: false });
      morae.push(...ms);
    }
    const w = ws[0];
    tokens.push({ t, r: morae.slice(m0).join(""), pos: w.pos, proper: w.pos1 === "固有名詞",
      base: ws.length === 1 && w.base !== "*" ? w.base.normalize("NFKC") : t, m0, m1: morae.length });
  };
  for (let i = 0; i < words.length;) {
    skip();
    const e = match(words[i]);
    if (e > at && !(hasDigit(text[at] ?? "") )) { push(text.slice(at, e), [words[i]]); at = e; i++; continue; }
    // 숫자(15 → 十, 五)처럼 표기가 바뀐 곳: 원문이 다시 맞는 단어까지 한 덩어리로 묶는다
    const start = at, num = /^[0-9０-９][0-9０-９.,．，]*/.exec(text.slice(at));
    const stop = num ? at + num[0].length : -1, group = [];
    if (num) {
      at = stop;
      while (i < words.length && (words[i].pos1 === "数" || /[．.，,]/.test(words[i].s)) && (match(words[i]) < 0 || at >= text.length)) group.push(words[i++]);
      if (!group.length) group.push(words[i++]);
    } else {
      group.push(words[i++]);
      while (i < words.length) {
        const j = findFrom(text, at + 1, words[i]);
        if (j >= 0) { at = j; break; }
        group.push(words[i++]);
      }
      if (i >= words.length) at = text.length;
    }
    push(text.slice(start, at) || group.map((w) => w.s).join(""), group);
  }
  if (at < text.length) tokens.push({ t: text.slice(at), r: "", pos: "記号", proper: false, base: "", m0: morae.length, m1: morae.length });
  for (const p of phrases) if (p.acc > p.m1 - p.m0) p.acc = 0;
  return { text, tokens, morae, phrases };
}
function findFrom(text, from, w) {
  const t = norm(w.s);
  for (let i = from; i < text.length; i++) if (norm(text.slice(i, i + w.s.length)) === t) return i;
  return -1;
}

/** 박마다 높음(1) / 낮음(0). 도쿄 악센트 규칙. */
export function highLow(phrases) {
  const out = [];
  for (const { m0, m1, acc } of phrases)
    for (let i = 1; i <= m1 - m0; i++) out.push(acc === 1 ? +(i === 1) : +(i > 1 && (acc === 0 || i <= acc)));
  return out;
}

/** 단어 읽기를 고친다. 뒤에 있는 박과 악센트 위치도 함께 옮긴다. */
export function setReading(sen, index, reading) {
  const ms = splitMorae(reading).map(toHira), tok = sen.tokens[index];
  if (!ms.length || tok.m1 === tok.m0) return false;
  const d = ms.length - (tok.m1 - tok.m0), at = tok.m0, oldEnd = tok.m1;
  sen.morae.splice(at, oldEnd - at, ...ms);
  tok.r = ms.join("");
  tok.m1 += d;
  for (const t of sen.tokens.slice(index + 1)) { t.m0 += d; t.m1 += d; }
  // 숫자 묶음처럼 단어가 여러 악센트 구에 걸치면 하나로 합친다
  const first = sen.phrases.findIndex((p) => at >= p.m0 && at < p.m1);
  let last = first;
  while (sen.phrases[last].m1 < oldEnd) last++;
  const p = sen.phrases[first], q = sen.phrases[last];
  p.m1 = q.m1; p.pause = q.pause;
  sen.phrases.splice(first + 1, last - first);
  if (p.acc && p.m0 + p.acc >= oldEnd) p.acc += d;
  p.m1 += d;
  if (p.acc > p.m1 - p.m0) p.acc = 0;
  for (const x of sen.phrases.slice(first + 1)) { x.m0 += d; x.m1 += d; }
  return true;
}

/** 한자 위에만 읽기를 얹도록 [글자, 읽기|""] 조각으로 나눈다 (受け/うけ → 受/う, け). */
export function rubyParts(t, r) {
  if (!r || !(hasKanji(t) || hasDigit(t))) return [[t, ""]];
  const h = toHira(t);
  let a = 0, b = 0;
  while (a < t.length && a < r.length && h[a] === r[a] && !hasKanji(t[a])) a++;
  while (b < t.length - a && b < r.length - a && h[t.length - 1 - b] === r[r.length - 1 - b] && !hasKanji(t[t.length - 1 - b])) b++;
  const mid = [t.slice(a, t.length - b), r.slice(a, r.length - b)];
  if (!mid[0] || !mid[1]) return [[t, r]];
  return [[t.slice(0, a), ""], mid, [t.slice(t.length - b), ""]].filter((x) => x[0]);
}
