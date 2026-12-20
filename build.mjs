// Minifies the scripts and styles into dist/ and copies everything else the page needs.
// Run: npm install && npm run build. Deploy the dist/ folder.
import { build } from 'esbuild';
import { cp, mkdir, rm, copyFile } from 'node:fs/promises';

const out = 'dist';
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

await build({
  entryPoints: ['main.js', 'pages.js', 'pages-data.js', 'style.css', 'pages.css'],
  outdir: out, minify: true, target: ['es2020', 'chrome100', 'safari15', 'firefox100'],
  logLevel: 'info',
});

for (const f of ['index.html', 'favicon.svg', 'favicon.ico', 'apple-touch-icon.png', 'robots.txt', 'og-image.png']) {
  await copyFile(f, `${out}/${f}`).catch(() => {});
}
await cp('assets', `${out}/assets`, { recursive: true, filter: (f) => !f.endsWith('piyush-thakur.png') }); // the WebP versions are what the page uses
console.log('built into', out);
