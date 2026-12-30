import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const src = path.join(root, 'apps/web');
const out = path.join(root, 'dist/web');

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, { recursive: true });

// If API_BASE is provided at build time (e.g., for S3+CloudFront/Amplify split hosting), inject it cleanly
const apiBase = (process.env.VITE_API_BASE || process.env.API_BASE || '').trim();
if (apiBase) {
  const indexPath = path.join(out, 'index.html');
  let html = fs.readFileSync(indexPath, 'utf8');
  html = html.replace(
    '</head>',
    `  <script>window.__SHASTHRA_API_BASE__ = ${JSON.stringify(apiBase)};</script>\n  </head>`
  );
  fs.writeFileSync(indexPath, html);
}

/**
 * Single-pass, zero-dependency CSS minifier that safely strips comments and
 * redundant whitespace while preserving strings, calc() spacing, custom
 * properties, @keyframes, @supports, and selectors verbatim.
 */
function minifyCss(css) {
  const strings = [];
  let stripped = '';
  let i = 0;
  const n = css.length;
  while (i < n) {
    const ch = css[i];
    // Skip /* ... */ comments before looking for quotes (apostrophes in comments won't swallow CSS)
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
      continue;
    }
    // Preserve quoted strings verbatim
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < n) {
        if (css[j] === '\\') { j += 2; continue; }
        if (css[j] === ch) { j += 1; break; }
        j += 1;
      }
      const id = strings.length;
      strings.push(css.slice(i, j));
      stripped += `__STR_${id}__`;
      i = j;
      continue;
    }
    stripped += ch;
    i += 1;
  }
  return stripped
    .replace(/\s+/g, ' ')
    .replace(/\s*([{};,])\s*/g, '$1')
    .replace(/:\s+/g, ':')
    .replace(/;}/g, '}')
    .replace(/^\s+|\s+$/g, '')
    .replace(/__STR_(\d+)__/g, (_, id) => strings[Number(id)]);
}

const cssPath = path.join(out, 'styles.css');
if (fs.existsSync(cssPath)) {
  const rawCss = fs.readFileSync(cssPath, 'utf8');
  const minCss = minifyCss(rawCss);
  fs.writeFileSync(cssPath, minCss);
  const saved = ((1 - minCss.length / rawCss.length) * 100).toFixed(1);
  console.log(`Minified styles.css: ${(rawCss.length / 1024).toFixed(1)} KB -> ${(minCss.length / 1024).toFixed(1)} KB (-${saved}%)`);
}

console.log(`Built static frontend into ${out}${apiBase ? ` (API_BASE=${apiBase})` : ''}`);
