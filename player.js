// 문장 구간 재생기. 유튜브 공식 플레이어를 쓰고, 링크가 없는 예문은 기기의 일본어 음성으로 읽는다.
let api;
const loadApi = () => (api ??= new Promise((ok, no) => {
  window.onYouTubeIframeAPIReady = () => ok(window.YT);
  const s = document.createElement("script");
  s.src = "https://www.youtube.com/iframe_api";
  s.onerror = () => { api = null; no(new Error("유튜브에 연결하지 못했어요. 인터넷을 확인해 주세요.")); };
  document.head.append(s);
}));
export function videoId(url) {
  const s = url.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  try {
    const u = new URL(/^https?:/.test(s) ? s : `https://${s}`), host = u.hostname.replace(/^(www|m|music)\./, "");
    const id = host === "youtu.be" ? u.pathname.split("/")[1] : /^youtube(-nocookie)?\.com$/.test(host) ? u.searchParams.get("v") ?? u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1] : null;
    return /^[\w-]{11}$/.test(id ?? "") ? id : null;
  } catch { return null; }
}
const ERR = { 2: "영상 주소가 올바르지 않아요.", 5: "이 영상은 여기서 재생할 수 없어요.", 100: "삭제됐거나 비공개인 영상이에요.", 101: "방송사가 다른 앱에서의 재생을 막아둔 영상이에요. 다른 영상을 골라 주세요.", 150: "방송사가 다른 앱에서의 재생을 막아둔 영상이에요. 다른 영상을 골라 주세요." };

export async function youtubePlayer(box, id, onError) {
  const YT = await loadApi(), el = document.createElement("div");
  box.replaceChildren(el);
  const p = await new Promise((ok) => {
    const y = new YT.Player(el, { videoId: id, playerVars: { playsinline: 1, rel: 0 }, events: { onReady: () => ok(y), onError: (e) => { onError(ERR[e.data] ?? `영상을 재생할 수 없어요. (오류 ${e.data})`); ok(y); } } });
  });
  let timer = 0, rate = 1, resolveRun = null;
  const stop = () => { clearInterval(timer); timer = 0; const r = resolveRun; resolveRun = null; r?.(false); };
  return {
    kind: "youtube",
    now: () => p.getCurrentTime(),
    playing: () => p.getPlayerState() === 1,
    play: () => { stop(); p.playVideo(); },
    pause: () => { stop(); p.pauseVideo(); },
    seek: (t) => p.seekTo(Math.max(0, t), true),
    rate: (r) => { rate = r; p.setPlaybackRate(r); },
    /** 구간 재생. 끝까지 가면 true, 중간에 멈추면 false */
    segment: (s) => { stop(); p.seekTo(s.start, true); p.setPlaybackRate(rate); p.playVideo();
      return new Promise((ok) => { resolveRun = ok; let inside = false;
        timer = setInterval(() => { const t = p.getCurrentTime(); if (t < s.end - 0.05 && t >= s.start - 1.5) inside = true;
          if ((inside && t >= s.end) || p.getPlayerState() === 0) { resolveRun = null; stop(); p.pauseVideo(); ok(true); } }, 30); }); },
    destroy: () => { stop(); try { p.destroy(); } catch {} },
  };
}
export function speechPlayer() {
  const S = window.speechSynthesis; let rate = 1, gen = 0, done = null;
  const stop = () => { gen++; S?.cancel(); done?.(false); done = null; };
  return {
    kind: "speech", rate: (r) => { rate = r; }, pause: stop, destroy: stop, playing: () => !!done,
    segment: (s) => { stop(); const my = ++gen;
      if (!S) return Promise.reject(new Error("이 브라우저에는 읽어주는 기능이 없어요."));
      const u = new SpeechSynthesisUtterance(s.text); u.lang = "ja-JP"; u.rate = rate;
      const v = S.getVoices().find((x) => /^ja/i.test(x.lang)); if (v) u.voice = v;
      return new Promise((ok, no) => { done = ok; u.onend = () => { if (my === gen) { done = null; ok(true); } };
        u.onerror = (e) => { if (my === gen) { done = null; no(new Error(`일본어 음성을 재생하지 못했어요. 기기에 일본어 음성이 설치돼 있는지 확인해 주세요. (${e.error})`)); } }; S.speak(u); }); },
  };
}
