// index.html에서 모듈 스크립트 추출 → 문법 검사 + 코어 추출 재검증용 모듈 생성
import { readFileSync, writeFileSync } from 'node:fs';

const u = p => new URL(p, import.meta.url);
const html = readFileSync(u('../index.html'), 'utf8');

// 1) 코어 추출 (배포 코드 동일성 검증용)
const m = html.match(/\/\/ === CORE START ===[\s\S]*?\/\/ === CORE END ===/);
if (!m) throw new Error('CORE 마커를 찾을 수 없음');
writeFileSync(u('./extracted-core.mjs'),
  '// index.html에서 추출된 코어 (자동 생성 — 수정 금지)\n' + m[0] + '\n');
console.log('extracted-core.mjs 생성');

// 2) 모듈 스크립트 전체 추출 → 문법 검사 (THREE/Chart/DOM은 스텁 처리 불가하므로 파싱만)
const sm = html.match(/<script type="module">([\s\S]*?)<\/script>/);
if (!sm) throw new Error('module script 없음');
try {
  new Function('"use strict";' + sm[1]
    .replace(/^import .*$/m, '')          // import 문은 Function 안에서 불가 → 제거 후 파싱
    .replace(/\bexport\s+(const|function|class)/g, '$1'));
  console.log('모듈 스크립트 문법 OK (' + Math.round(sm[1].length / 1024) + ' KB)');
} catch (e) {
  console.error('문법 오류:', e.message);
  process.exit(1);
}
