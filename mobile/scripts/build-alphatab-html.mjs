// Inlines alphaTab and its music font into one HTML file, so the tab view needs no network.
import { readFileSync, writeFileSync } from 'node:fs';

const at = (path) => new URL(path, import.meta.url);
const dist = '../node_modules/@coderline/alphatab/dist/';

// Both sequences only occur inside string literals, where the added backslash changes nothing.
const script = readFileSync(at(`${dist}alphaTab.min.js`), 'utf8').replace(/<(?=\/script|!--)/gi, '<\\');
const font = readFileSync(at(`${dist}font/Bravura.woff2`)).toString('base64');

const html = readFileSync(at('../assets/alphatab.template.html'), 'utf8')
  .replace('/*ALPHATAB*/', () => script)
  .replace('%BRAVURA%', () => `data:font/woff2;base64,${font}`);
writeFileSync(at('../assets/alphatab.html'), html);
