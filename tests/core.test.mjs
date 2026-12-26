import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadFrontend } from "../vendor/ja-accent/dist/frontend.js";
import { buildSentence, highLow, rubyParts, setReading, splitSentences } from "../analysis.js";
import { alignMorae, pitchPoints, trackPitch } from "../pitch.js";
const at = (p) => new URL(`../vendor/${p}`, import.meta.url);
const fe = await loadFrontend(async (f) => fs.readFileSync(at(`ja-dict/${f}`)), fs.readFileSync(at("ja-accent/wasm/pkg/frontend_bg.wasm")));
const build = (t) => buildSentence(t, fe.analyze(t).njd);
const phrase = (s, i) => s.morae.slice(s.phrases[i].m0, s.phrases[i].m1).join("");

test("문장 나누기", () => assert.deepEqual(splitSentences("Aです。「Bです。Cです」と話した。\nD"), ["Aです。", "「Bです。Cです」と話した。", "D"]));
test("経済対策の 억양은 た까지 높다", () => {
  const s = build("政府は、新たな経済対策を講じる方針を固めました。"), i = s.phrases.findIndex((p, k) => phrase(s, k) === "けいざいたいさくを");
  assert.ok(i >= 0);
  assert.equal(highLow([{ ...s.phrases[i], m0: 0, m1: 9 }]).join(""), "011110000");
  assert.equal(s.phrases[0].pause, true);
});
test("단어를 이으면 원문이 된다", () => {
  for (const t of ["総額は15兆円、3.5%増の見通しで、企業3社が26日に発表しました。", "1,200万人がAIを使ったNHKのニュースを見て、岸田さんは「がっかりした」と話した。",
    "２０２６年１２月、G7サミットが東京・港区で開かれ、約100カ国が参加。", "台風19号で、最大風速は35メートル、9時10分ごろ〜", "WHO＝世界保健機関は 新型コロナの感染者が１０人増えたと発表しました！", "ｶﾀｶﾅと㈱と①と☆🎌です。"]) {
    const s = build(t);
    assert.equal(s.tokens.map((k) => k.t).join("").replace(/\s/g, ""), t.replace(/\s/g, ""));
    assert.equal(s.tokens.at(-1).m1, s.morae.length);
    assert.equal(highLow(s.phrases).length, s.morae.length);
  }
});
test("숫자 읽기", () => { const s = build("総額は15兆円です。"); assert.equal(s.tokens.find((t) => t.t === "15").r, "じゅうご"); });
test("후리가나는 한자 위에만", () => {
  assert.deepEqual(rubyParts("受け", "うけ"), [["受", "う"], ["け", ""]]);
  assert.deepEqual(rubyParts("お知らせ", "おしらせ"), [["お", ""], ["知", "し"], ["らせ", ""]]);
});
test("읽기를 고치면 박도 옮겨진다", () => {
  const s = build("市場は動いた。"), i = 0, n = s.morae.length, old = s.tokens[0].r;
  assert.ok(setReading(s, i, old === "いちば" ? "しじょう" : "いちばん"));
  assert.equal(s.tokens.at(-1).m1, s.morae.length); assert.equal(highLow(s.phrases).length, s.morae.length); assert.ok(n > 0);
});
test("합성음의 음높이와 쉼을 찾는다", () => {
  const hl = [0, 1, 1, 0, 0, 1, 1, 1], sr = 16000, x = new Float32Array(sr * 2.4); let ph = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / sr - 0.3, k = t < 0 ? -1 : t < 0.6 ? Math.floor(t / 0.15) : t < 0.9 ? -1 : t < 1.5 ? 4 + Math.floor((t - 0.9) / 0.15) : -1;
    if (k < 0) continue;
    ph += (2 * Math.PI * 140 * 2 ** ((5 * hl[k]) / 12)) / sr;
    x[i] = 0.3 * Math.sin(ph) + 0.15 * Math.sin(2 * ph);
  }
  const tr = trackPitch(x), al = alignMorae(tr, [4, 4]);
  assert.equal(al.pieces.length, 2); assert.ok(Math.abs(al.duration - 1.5) < 0.08);
  const pts = pitchPoints(tr, al.pieces, hl);
  hl.forEach((h, k) => { const v = pts.filter((p) => p.x > k + 0.35 && p.x < k + 0.75).map((p) => p.y); assert.ok(v.length); assert.ok(Math.abs(v.reduce((a, b) => a + b, 0) / v.length - h) < 0.35, `${k}`); });
});
test("뉴스 문장: 1人, 지명, 이어지는 する", () => {
  const s = build("キーウで1人が死亡、13人が負傷しました。"), r = Object.fromEntries(s.tokens.map((t) => [t.t, t.r]));
  assert.equal(r["1人"], "ひとり"); assert.equal(r["キーウ"], "きーう");
  assert.ok(s.phrases.some((p, i) => phrase(s, i) === "ふしょうしました" && p.acc === 5));
  assert.equal(build("48時間続いた。").morae.join(""), "よんじゅうはちじかんつづいた");
});
test("단어장에는 사전형으로", () => {
  const base = (t, w) => build(t).tokens.find((k) => k.t === w).base;
  assert.equal(base("方針を固めました。", "固め"), "固める"); assert.equal(base("懸念が広がっています。", "広がっ"), "広がる");
  assert.equal(base("対策に盛り込まれる。", "盛り込ま"), "盛り込む"); assert.equal(base("被害が大きくなった。", "大きく"), "大きい");
});
