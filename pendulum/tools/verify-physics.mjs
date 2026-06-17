// 물리·제어기 헤드리스 검증 — node tools/verify-physics.mjs [코어모듈경로]
// 기본은 ./core.mjs, index.html 추출본 경로를 인자로 주면 배포 코드 검증
import { pathToFileURL } from 'node:url';

const corePath = process.argv[2] ?? new URL('./core.mjs', import.meta.url).href;
const C = await import(corePath.startsWith('file:') ? corePath : pathToFileURL(corePath).href);

const DT = 0.005;
const deg = d => d * Math.PI / 180;
let fails = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
  if (!ok) fails++;
}

// ---------- 1. 에너지 보존 (u=0, 실패판정 무시, 10s) ----------
{
  let s = [0, 0, deg(8), 0];
  const e0 = C.energySingle(C.SINGLE, s);
  for (let i = 0; i < 2000; i++) s = C.rk4(C.derivSingle, C.SINGLE, s, 0, DT);
  const drift = Math.abs((C.energySingle(C.SINGLE, s) - e0) / e0);
  check('energy single (8°, 10s)', drift < 1e-3, `drift=${(drift * 100).toExponential(2)}%`);
}
{
  let s = [0, 0, deg(6), 0, deg(10), 0];
  const e0 = C.energyDouble(C.DOUBLE, s);
  let maxDrift = 0;
  for (let i = 0; i < 2000; i++) {
    s = C.rk4(C.derivDouble, C.DOUBLE, s, 0, DT);
    maxDrift = Math.max(maxDrift, Math.abs((C.energyDouble(C.DOUBLE, s) - e0) / e0));
  }
  check('energy double (6°/10°, 10s)', maxDrift < 1e-3, `maxDrift=${(maxDrift * 100).toExponential(2)}%`);
}

// ---------- 공통 폐루프 러너 ----------
function runClosedLoop(sys, s0, forceFn, T = 10, noise = 0) {
  const deriv = sys.id === 'single' ? C.derivSingle : C.derivDouble;
  let s = [...s0];
  let rnd = 12345;
  const gauss = () => {
    rnd = (rnd * 1103515245 + 12345) & 0x7fffffff;
    const u1 = (rnd / 0x7fffffff) || 1e-9;
    rnd = (rnd * 1103515245 + 12345) & 0x7fffffff;
    const u2 = rnd / 0x7fffffff;
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
  const steps = Math.round(T / DT);
  let maxU = 0;
  for (let i = 0; i < steps; i++) {
    const obs = noise ? s.map(v => v + gauss() * noise) : s;
    const u = forceFn(obs, i * DT);
    maxU = Math.max(maxU, Math.abs(u));
    s = C.rk4(deriv, sys, s, u, DT);
    if (C.isFailed(sys, s)) return { failed: true, t: i * DT, s, maxU };
    if (s.some(v => !Number.isFinite(v))) return { failed: true, t: i * DT, s, maxU, nan: true };
  }
  return { failed: false, s, maxU };
}
const angVal = (sys, s) => sys.id === 'single'
  ? Math.abs(s[2])
  : Math.max(Math.abs(s[2]), Math.abs(s[4]));

// ---------- 2. LQR ----------
const Ks = C.computeK(C.SINGLE, C.LQR_DEFAULTS.single.Q, C.LQR_DEFAULTS.single.R);
const Kd = C.computeK(C.DOUBLE, C.LQR_DEFAULTS.double.Q, C.LQR_DEFAULTS.double.R);
console.log('K single =', Ks.map(v => v.toFixed(2)).join(', '));
console.log('K double =', Kd.map(v => v.toFixed(2)).join(', '));
{
  const r = runClosedLoop(C.SINGLE, [0, 0, deg(10), 0],
    s => C.lqrForce(Ks, s, C.SINGLE.fmax));
  check('LQR single (θ₀=10°)', !r.failed && angVal(C.SINGLE, r.s) < deg(0.5) && Math.abs(r.s[0]) < 0.3,
    r.failed ? `failed t=${r.t.toFixed(2)}` : `θ_end=${(r.s[2] * 180 / Math.PI).toFixed(3)}° x_end=${r.s[0].toFixed(3)}`);
}
{
  const r = runClosedLoop(C.DOUBLE, [0, 0, deg(5), 0, deg(5), 0],
    s => C.lqrForce(Kd, s, C.DOUBLE.fmax));
  check('LQR double (5°/5°)', !r.failed && angVal(C.DOUBLE, r.s) < deg(0.5) && Math.abs(r.s[0]) < 0.3,
    r.failed ? `failed t=${r.t.toFixed(2)}` : `θ1=${(r.s[2] * 180 / Math.PI).toFixed(3)}° θ2=${(r.s[4] * 180 / Math.PI).toFixed(3)}° x=${r.s[0].toFixed(3)}`);
}
{
  const r = runClosedLoop(C.DOUBLE, [0, 0, deg(8), 0, deg(-12), 0],
    s => C.lqrForce(Kd, s, C.DOUBLE.fmax));
  check('LQR double (8°/−12°)', !r.failed && angVal(C.DOUBLE, r.s) < deg(0.5),
    r.failed ? `failed t=${r.t.toFixed(2)}` : `θ1=${(r.s[2] * 180 / Math.PI).toFixed(3)}°`);
}
{
  const r = runClosedLoop(C.SINGLE, [0, 0, deg(10), 0],
    s => C.lqrForce(Ks, s, C.SINGLE.fmax), 10, 0.01);
  check('LQR single + obs noise σ=0.01', !r.failed && angVal(C.SINGLE, r.s) < deg(2),
    r.failed ? `failed t=${r.t.toFixed(2)}` : '');
}

// ---------- 3. PID ----------
{
  const st = C.pidStateSingle();
  const r = runClosedLoop(C.SINGLE, [0, 0, deg(10), 0],
    s => C.pidForceSingle(st, C.PID_DEFAULTS.single, s, DT, C.SINGLE.fmax), 15);
  check('PID single (θ₀=10°)', !r.failed && angVal(C.SINGLE, r.s) < deg(1) && Math.abs(r.s[0]) < 1.0,
    r.failed ? `failed t=${r.t.toFixed(2)} s=${r.s.map(v => v.toFixed(2))}` : `θ_end=${(r.s[2] * 180 / Math.PI).toFixed(3)}° x_end=${r.s[0].toFixed(3)}`);
}
{
  const st = C.pidStateDouble();
  const r = runClosedLoop(C.DOUBLE, [0, 0, deg(4), 0, deg(6), 0],
    s => C.pidForceDouble(st, C.PID_DEFAULTS.double, s, DT, C.DOUBLE.fmax), 15);
  check('PID double (4°/6°)', !r.failed && angVal(C.DOUBLE, r.s) < deg(1.5),
    r.failed ? `failed t=${r.t.toFixed(2)} s=${r.s.map(v => v.toFixed(2))}` : `θ1=${(r.s[2] * 180 / Math.PI).toFixed(3)}° θ2=${(r.s[4] * 180 / Math.PI).toFixed(3)}° x=${r.s[0].toFixed(3)}`);
}

// ---------- 4. RL (가중치 파일 있으면) ----------
try {
  const { readFileSync } = await import('node:fs');
  const wPath = new URL('./weights.json', import.meta.url);
  const W = JSON.parse(readFileSync(wPath, 'utf8'));
  {
    const r = runClosedLoop(C.SINGLE, [0, 0, deg(10), 0],
      s => C.nnForce(W.single.trained, C.SINGLE, s).u, 10, 0.01);
    check('RL single (10° + noise)', !r.failed && angVal(C.SINGLE, r.s) < deg(3),
      r.failed ? `failed t=${r.t.toFixed(2)}` : `θ_end=${(r.s[2] * 180 / Math.PI).toFixed(3)}°`);
  }
  {
    const r = runClosedLoop(C.DOUBLE, [0, 0, deg(4), 0, deg(6), 0],
      s => C.nnForce(W.double.trained, C.DOUBLE, s).u, 10, 0.01);
    check('RL double (4°/6° + noise)', !r.failed && angVal(C.DOUBLE, r.s) < deg(3),
      r.failed ? `failed t=${r.t.toFixed(2)}` : `θ1=${(r.s[2] * 180 / Math.PI).toFixed(3)}°`);
  }
} catch {
  console.log('SKIP  RL weights (weights.json 아직 없음)');
}

console.log(fails === 0 ? '\n전체 통과' : `\n실패 ${fails}건`);
process.exit(fails === 0 ? 0 : 1);
