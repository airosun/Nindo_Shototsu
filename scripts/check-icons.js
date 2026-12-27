// Fails if any emoji or symbol character is used where an SVG icon belongs. Runs with the tests.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const ROOT = new URL('..', import.meta.url).pathname;
// Emoji, dingbats, arrows, geometric shapes, misc symbols, enclosed characters and the emoji variation selector
export const SYMBOL = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u2190-\u21FF\u2300-\u23FF\u2460-\u27BF\u2900-\u297F\u2B00-\u2BFF\u3030\u303D\uFE0F\u20E3]/u;
const files = dir => readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.(js|css|html|json|svg)$/.test(f) ? [p] : []; });
export function findSymbols() {
  return ['public', 'server'].flatMap(d => files(join(ROOT, d))).flatMap(p => readFileSync(p, 'utf8').split('\n').flatMap((line, i) => {
    const text = line.replace(/&#x?[0-9a-f]+;/gi, m => String.fromCodePoint(/x/i.test(m) ? parseInt(m.slice(3), 16) : parseInt(m.slice(2), 10))).replace(/\\u\{?([0-9a-f]{4,6})\}?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
    const m = text.match(SYMBOL); return m ? [`${p.slice(ROOT.length)}:${i + 1} ${m[0]} (U+${m[0].codePointAt(0).toString(16)})`] : [];
  }));
}
