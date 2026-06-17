// app.template.html에 core.mjs와 weights.json을 주입해 ../index.html 생성
import { readFileSync, writeFileSync } from 'node:fs';

const u = p => new URL(p, import.meta.url);
const tpl = readFileSync(u('./app.template.html'), 'utf8');
const core = readFileSync(u('./core.mjs'), 'utf8');
const weights = readFileSync(u('./weights.json'), 'utf8').trim();

if (!tpl.includes('/*__CORE__*/') || !tpl.includes('null/*__WEIGHTS__*/'))
  throw new Error('템플릿 마커 누락');

const out = tpl
  .replace('/*__CORE__*/', () => core)
  .replace('null/*__WEIGHTS__*/', () => weights);

writeFileSync(u('../index.html'), out);
console.log('index.html 생성 완료 (' + Math.round(out.length / 1024) + ' KB)');
