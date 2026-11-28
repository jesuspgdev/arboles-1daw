// Genera app/index.html a partir de src/index.html para el programa de escritorio:
// fuentes locales (funciona sin internet), puente nativo y política de seguridad.
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8').replace(/\r\n/g, '\n');

// Fuentes locales desde @fontsource
const fontDir = path.join(root, 'node_modules', '@fontsource', 'schibsted-grotesk', 'files');
const outFonts = path.join(root, 'app', 'fonts');
fs.mkdirSync(outFonts, { recursive: true });
let faces = '';
for (const w of [400, 500, 600, 700, 800]) {
  const f = `schibsted-grotesk-latin-${w}-normal.woff2`;
  const ext = `schibsted-grotesk-latin-ext-${w}-normal.woff2`;
  for (const [file, range] of [[f, 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'], [ext, 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF']]) {
    const from = path.join(fontDir, file);
    if (!fs.existsSync(from)) continue;
    fs.copyFileSync(from, path.join(outFonts, file));
    faces += `@font-face{font-family:"Schibsted Grotesk";font-style:normal;font-display:swap;font-weight:${w};src:url(fonts/${file}) format("woff2");unicode-range:${range}}\n`;
  }
}
fs.writeFileSync(path.join(root, 'app', 'fonts.css'), faces);

let html = src
  .replace(/<link rel="preconnect"[^>]*>\s*/g, '')
  .replace(/<link href="https:\/\/fonts\.googleapis\.com[^>]*>/, '<link rel="stylesheet" href="fonts.css">')
  .replace(/<script type="application\/json" id="claude-artifacts-manifest">.*?<\/script>\s*/s, '')
  .replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'none'">`)
  .replace(/<script>\r?\n\{/, '<script src="native.js"></script>\n<script>\n{');
if (!html.includes('native.js')) throw new Error('No se pudo insertar native.js');
fs.writeFileSync(path.join(root, 'app', 'index.html'), html);
fs.copyFileSync(path.join(root, 'build', 'icon.png'), path.join(root, 'app', 'icon.png'));
console.log('app/index.html preparado');
