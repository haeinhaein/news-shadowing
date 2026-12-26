import { loadFrontend, DICT_FILES } from "./vendor/ja-accent/dist/frontend.js";
import { buildSentence } from "./analysis.js";
let ready;
function load() {
  let done = 0;
  return loadFrontend(async (name) => {
    const r = await fetch(new URL(`./vendor/ja-dict/${name}`, import.meta.url));
    if (!r.ok) throw new Error(`사전 파일을 받지 못했어요 (${name}, ${r.status})`);
    let b = new Uint8Array(await r.arrayBuffer());
    // 서버가 이미 압축을 풀어 보냈으면 다시 묶는다
    if (b[0] !== 0x1f || b[1] !== 0x8b) b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
    postMessage({ progress: ++done / DICT_FILES.length });
    return b;
  });
}
onmessage = async ({ data: { id, texts } }) => {
  try {
    const fe = await (ready ??= load().catch((e) => { ready = null; throw e; }));
    postMessage({ id, result: texts.map((t) => buildSentence(t, fe.analyze(t).njd)) });
  } catch (e) { postMessage({ id, error: String(e?.message ?? e) }); }
};
