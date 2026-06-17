// RL 가중치 생성기 — LQR 모방 tanh MLP를 최소제곱으로 피팅, 폐루프 검증 통과 시드만 채택
// node tools/gen-rl-weights.mjs → tools/weights.json
import * as C from './core.mjs';
import { writeFileSync } from 'node:fs';

const DT = 0.005;
const deg = d => d * Math.PI / 180;

// 시드 고정 의사난수 (mulberry32) + Box-Muller 가우시안
function makeRng(seed) {
  let a = seed >>> 0;
  const rnd = () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let spare = null;
  const gauss = () => {
    if (spare !== null) { const v = spare; spare = null; return v; }
    const u1 = Math.max(rnd(), 1e-12), u2 = rnd();
    const r = Math.sqrt(-2 * Math.log(u1));
    spare = r * Math.sin(2 * Math.PI * u2);
    return r * Math.cos(2 * Math.PI * u2);
  };
  return { rnd, gauss };
}

const round4 = v => Math.round(v * 10000) / 10000;
const roundW = w => ({
  layers: w.layers.map(l => ({
    act: l.act,
    W: l.W.map(r => r.map(round4)),
    b: l.b.map(round4),
  })),
});

// 은닉 2층까지 forward (피팅용)
function hidden2(w, z) {
  let h = z;
  for (let l = 0; l < 2; l++) {
    const { W, b } = w.layers[l];
    const out = new Array(W.length);
    for (let i = 0; i < W.length; i++) {
      let s = b[i];
      for (let j = 0; j < W[i].length; j++) s += W[i][j] * h[j];
      out[i] = Math.tanh(s);
    }
    h = out;
  }
  return h;
}

// 폐루프 검증
function testPolicy(sys, w, ics, noise) {
  const deriv = sys.id === 'single' ? C.derivSingle : C.derivDouble;
  const { gauss } = makeRng(777);
  for (const ic of ics) {
    let s = [...ic];
    for (let i = 0; i < Math.round(10 / DT); i++) {
      const obs = noise ? s.map(v => v + gauss() * noise) : s;
      const u = C.nnForce(w, sys, obs).u;
      s = C.rk4(deriv, sys, s, u, DT);
      if (C.isFailed(sys, s) || s.some(v => !Number.isFinite(v))) return false;
    }
    const ang = sys.id === 'single' ? Math.abs(s[2]) : Math.max(Math.abs(s[2]), Math.abs(s[4]));
    if (ang > deg(2) || Math.abs(s[0]) > 0.8) return false;
  }
  return true;
}

function buildTrained(sys, hiddenN, seed) {
  const { gauss } = makeRng(seed);
  const n = sys.n;
  const K = C.computeK(sys, C.LQR_DEFAULTS[sys.id].Q, C.LQR_DEFAULTS[sys.id].R, 400);
  const s1 = 1.2 / Math.sqrt(n), s2 = 1.0 / Math.sqrt(hiddenN);
  const w = { layers: [
    { act: 'tanh', W: Array.from({ length: hiddenN }, () => Array.from({ length: n }, () => gauss() * s1)), b: Array.from({ length: hiddenN }, () => gauss() * 0.05) },
    { act: 'tanh', W: Array.from({ length: hiddenN }, () => Array.from({ length: hiddenN }, () => gauss() * s2)), b: Array.from({ length: hiddenN }, () => gauss() * 0.05) },
    { act: 'linear', W: [new Array(hiddenN).fill(0)], b: [0] },
  ] };
  // 샘플 상태 → (h2, u_LQR) 쌍 생성, w3·h2 + b3 ≈ u_LQR 릿지 최소제곱
  const NS = 3000, m = hiddenN + 1; // +1: bias 열
  const G = Array.from({ length: m }, () => new Array(m).fill(0)); // HᵀH
  const gvec = new Array(m).fill(0); // Hᵀy
  for (let k = 0; k < NS; k++) {
    const z = Array.from({ length: n }, () => Math.max(-1, Math.min(1, gauss() * 0.35)));
    const s = z.map((v, i) => v * sys.normScale[i]);
    let y = 0;
    for (let i = 0; i < n; i++) y -= K[i] * s[i]; // 클램프 없는 선형 목표
    const h = hidden2(w, z); h.push(1);
    for (let i = 0; i < m; i++) {
      gvec[i] += h[i] * y;
      for (let j = i; j < m; j++) G[i][j] += h[i] * h[j];
    }
  }
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < i; j++) G[i][j] = G[j][i];
    G[i][i] += 1e-3 * NS; // 릿지
  }
  const sol = C.matSolve(G, gvec.map(v => [v])).map(r => r[0]);
  w.layers[2].W[0] = sol.slice(0, hiddenN);
  w.layers[2].b[0] = sol[hiddenN];
  return w;
}

function buildRandom(sys, hiddenN, seed) {
  const { gauss } = makeRng(seed);
  const n = sys.n;
  // 미학습: 작은 랜덤 — 출력이 0 아님(시각화), 안정화 실패
  return { layers: [
    { act: 'tanh', W: Array.from({ length: hiddenN }, () => Array.from({ length: n }, () => gauss() * 0.5)), b: Array.from({ length: hiddenN }, () => gauss() * 0.1) },
    { act: 'tanh', W: Array.from({ length: hiddenN }, () => Array.from({ length: hiddenN }, () => gauss() * 0.3)), b: Array.from({ length: hiddenN }, () => gauss() * 0.1) },
    { act: 'linear', W: [Array.from({ length: hiddenN }, () => gauss() * 2.0)], b: [gauss() * 0.5] },
  ] };
}

const icsSingle = [
  [0, 0, deg(10), 0], [0, 0, deg(-10), 0], [0, 0, deg(6), 0.3],
  [0.5, 0, deg(-8), 0], [-0.5, 0, deg(8), 0],
];
const icsDouble = [
  [0, 0, deg(4), 0, deg(6), 0], [0, 0, deg(-4), 0, deg(-6), 0],
  [0, 0, deg(5), 0, deg(-8), 0], [0.4, 0, deg(-3), 0, deg(5), 0],
  [0, 0, deg(3), 0.2, deg(4), -0.2],
];

function findWeights(sys, hiddenN, ics) {
  for (let seed = 1; seed <= 60; seed++) {
    const w = buildTrained(sys, hiddenN, seed * 1000 + 7);
    const wr = roundW(w); // 반올림된 최종본 기준으로 검증
    if (testPolicy(sys, wr, ics, 0) && testPolicy(sys, wr, ics, 0.015)) {
      console.log(`${sys.id}: seed=${seed} 통과`);
      return wr;
    }
  }
  throw new Error(sys.id + ': 통과 시드 없음');
}

const out = {
  single: {
    trained: findWeights(C.SINGLE, 32, icsSingle),
    random: roundW(buildRandom(C.SINGLE, 32, 42)),
  },
  double: {
    trained: findWeights(C.DOUBLE, 64, icsDouble),
    random: roundW(buildRandom(C.DOUBLE, 64, 43)),
  },
};

// 미학습 가중치는 실제로 실패해야 의미 있음 (학습 리플레이 초반 넘어짐)
console.log('random single fails:', !testPolicy(C.SINGLE, out.single.random, [icsSingle[0]], 0));
console.log('random double fails:', !testPolicy(C.DOUBLE, out.double.random, [icsDouble[0]], 0));

writeFileSync(new URL('./weights.json', import.meta.url), JSON.stringify(out));
console.log('weights.json 저장 완료');
