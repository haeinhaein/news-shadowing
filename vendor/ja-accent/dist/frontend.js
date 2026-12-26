import init, { Frontend, initSync } from "../wasm/pkg/frontend.js";
import { USER_DICT } from "./userdict.js";
/** the dictionary is built by the jpreprocess version the WebAssembly uses (README); its files live under this name */
export const DICT_VERSION = "jpreprocess-0.15.0";
/** the dictionary on Hugging Face */
export const DICT_URL = `https://huggingface.co/receptron/yomiscript-ja-dict/resolve/main/${DICT_VERSION}/`;
/** the dictionary files, in the order the front end takes them */
export const DICT_FILES = ["metadata.json", "char_def.bin", "matrix.mtx", "dict.da", "dict.vals", "dict.wordsidx", "dict.words", "unk.bin"];
export async function gunzip(b) {
    const s = new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Uint8Array(await new Response(s).arrayBuffer());
}
/** the front end with its dictionary and the user dictionary (userdict.ts); wasm: the module's bytes (Node), or none
 * to fetch it next to the glue (browser) */
export async function loadFrontend(load, wasm) {
    if (wasm)
        initSync({ module: wasm });
    else
        await init();
    const parts = await Promise.all(DICT_FILES.map(async (f) => gunzip(await load(`${f}.gz`))));
    const bytes = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
    let at = 0;
    for (const p of parts) {
        bytes.set(p, at);
        at += p.length;
    }
    const fe = new Frontend(bytes, Uint32Array.from(parts.map((p) => p.length)), USER_DICT);
    const analysis = (json) => {
        const [njd, labels] = JSON.parse(json);
        return { njd, labels };
    };
    return {
        analyze: (text) => analysis(fe.analyze(text)),
        candidates: (words) => JSON.parse(fe.candidates(JSON.stringify(words))),
        conn: (r, l) => fe.conn(r, l),
        label: (words, path, accents, chain) => analysis(fe.label(JSON.stringify({ words, path, accents, chain }))),
    };
}
//# sourceMappingURL=frontend.js.map