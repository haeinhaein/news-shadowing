// 녹음에서 음높이를 뽑고 대본의 박에 맞춘다. DOM을 쓰지 않는다.
const HOP = 0.01;

/** 16kHz 모노 → 10ms마다 { f0(Hz, 무성음은 0), rms } (YIN) */
export function trackPitch(x, sr = 16000, lo = 65, hi = 450) {
  const hop = Math.round(sr * HOP), win = Math.round(sr * 0.032), max = Math.ceil(sr / lo), min = Math.floor(sr / hi);
  const n = Math.max(0, Math.floor((x.length - win - max) / hop)), rms = new Float32Array(n), f0 = new Float32Array(n);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let j = i * hop, k = j + win; j < k; j++) e += x[j] * x[j];
    rms[i] = Math.sqrt(e / win);
    peak = Math.max(peak, rms[i]);
  }
  const sorted = Float32Array.from(rms).sort(), floor = sorted[Math.floor(n * 0.1)] ?? 0;
  const gate = Math.max(peak * 0.06, Math.min(floor * 2.5, peak * 0.25));
  const d = new Float32Array(max + 1);
  for (let i = 0; i < n; i++) {
    if (rms[i] < gate) continue;
    const s = i * hop;
    let sum = 0, best = 0;
    for (let L = 1; L <= max; L++) {
      let v = 0;
      for (let j = 0; j < win; j += 2) { const q = x[s + j] - x[s + j + L]; v += q * q; }
      sum += v;
      d[L] = sum ? (v * L) / sum : 1;
    }
    for (let L = min; L < max; L++) if (d[L] < 0.18) { while (L + 1 < max && d[L + 1] < d[L]) L++; best = L; break; }
    if (!best) continue;
    const a = d[best - 1], b = d[best], c = d[best + 1], den = a - 2 * b + c;
    f0[i] = sr / (best + (den ? (a - c) / (2 * den) : 0));
  }
  // 튀는 값 없애기: 앞뒤 5칸의 중앙값에서 크게 벗어나면 버린다
  const clean = f0.slice();
  for (let i = 0; i < n; i++) {
    if (!f0[i]) continue;
    const near = [...f0.slice(Math.max(0, i - 5), i + 6)].filter(Boolean).sort((p, q) => p - q);
    const m = near[near.length >> 1];
    if (near.length < 4 || Math.abs(12 * Math.log2(f0[i] / m)) > 5) clean[i] = 0;
  }
  return { f0: clean, rms, gate, hop: HOP };
}

/** 쉼표 위치와 말이 쉰 곳을 맞춰 [{t0, t1, m0, m1}] 조각을 만든다. groups: 쉼표 사이의 박 수 */
export function alignMorae({ rms, gate, hop }, groups) {
  const on = [...rms].map((v) => v > gate), first = on.indexOf(true), last = on.lastIndexOf(true), total = groups.reduce((a, b) => a + b, 0);
  if (first < 0 || last - first < 20 || !total) return null;
  const gaps = [];
  for (let i = first, g = -1; i <= last; i++) {
    if (!on[i] && g < 0) g = i;
    if (on[i] && g >= 0) { if (i - g >= 15) gaps.push([g, i]); g = -1; }
  }
  const chunks = (gs) => {
    const c = []; let s = first;
    for (const [a, b] of gs) { c.push([s, a]); s = b; }
    c.push([s, last + 1]);
    return c;
  };
  const duration = (last + 1 - first) * hop, want = groups.length - 1;
  if (gaps.length >= want) {
    const gs = [...gaps].sort((a, b) => b[1] - b[0] - (a[1] - a[0])).slice(0, want).sort((a, b) => a[0] - b[0]);
    const c = chunks(gs), rate = total / c.reduce((a, [s, e]) => a + e - s, 0);
    if (c.every(([s, e], i) => { const r = groups[i] / (e - s) / rate; return r > 0.55 && r < 1.8; })) {
      let m = 0;
      return { duration, pieces: c.map(([s, e], i) => ({ t0: s * hop, t1: e * hop, m0: m, m1: (m += groups[i]) })) };
    }
  }
  const c = chunks(gaps.filter(([a, b]) => b - a >= 25)), len = c.reduce((a, [s, e]) => a + e - s, 0);
  let m = 0;
  return { duration, pieces: c.map(([s, e]) => ({ t0: s * hop, t1: e * hop, m0: m, m1: (m += ((e - s) / len) * total) })) };
}

/** 화면에 그릴 점: x는 박 위치, y는 예상선과 같은 눈금(낮음 0, 높음 1). 문장 끝으로 갈수록 낮아지는 흐름은 뺀다. */
export function pitchPoints(track, pieces, hl, span = 5) {
  const out = [], voiced = [...track.f0].filter(Boolean);
  if (voiced.length < 10) return out;
  for (const p of pieces) {
    const pts = [];
    for (let i = Math.round(p.t0 / track.hop); i < p.t1 / track.hop && i < track.f0.length; i++) {
      if (!track.f0[i]) continue;
      const x = p.m0 + ((i * track.hop - p.t0) / (p.t1 - p.t0)) * (p.m1 - p.m0);
      pts.push({ x, st: 12 * Math.log2(track.f0[i]), hl: hl[Math.min(hl.length - 1, Math.floor(x))], i });
    }
    if (!pts.length) continue;
    const res = pts.map((q) => q.st - span * q.hl), mx = avg(pts.map((q) => q.x)), my = avg(res);
    let sxy = 0, sxx = 0;
    pts.forEach((q, k) => { sxy += (q.x - mx) * (res[k] - my); sxx += (q.x - mx) ** 2; });
    const slope = pts.length > 30 && sxx ? Math.min(0, Math.max(-0.5, sxy / sxx)) : 0;
    for (const q of pts) out.push({ x: q.x, y: (q.st - my - slope * (q.x - mx)) / span, i: q.i });
  }
  return out;
}
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
