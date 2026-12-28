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

console.log(`Built static frontend into ${out}${apiBase ? ` (API_BASE=${apiBase})` : ''}`);
