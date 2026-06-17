// 진자 물리·제어 핵심 로직 — index.html에 그대로 인라인되는 코어 (DOM 의존 금지)
// === CORE START ===

// ---------- 시스템 파라미터 ----------
export const SINGLE = {
  id: 'single', n: 4,
  M: 1.0, m: 0.1, L: 0.5, g: 9.81,
  fmax: 15, failTheta: 0.2618, failX: 2.4,
  normScale: [2.4, 3.0, 0.2618, 3.0],
};

export const DOUBLE = {
  id: 'double', n: 6,
  M: 1.0, m1: 0.1, L1: 0.4, m2: 0.05, L2: 0.3, g: 9.81,
  fmax: 25, failT1: 0.3, failT2: 0.5, failX: 2.4,
  normScale: [2.4, 3.0, 0.3, 3.0, 0.5, 3.0],
};

export const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;

// ---------- 동역학 ----------
// 단일: 상태 [x, dx, th, dth], kick = 폴 추가 토크(N·m)
export function derivSingle(P, s, F, kick = 0) {
  const Mt = P.M + P.m;
  const th = s[2], dth = s[3];
  const sin = Math.sin(th), cos = Math.cos(th);
  const tmp = (F + P.m * P.L * dth * dth * sin) / Mt;
  const Jp = P.L * (4 / 3 - P.m * cos * cos / Mt);
  const thAcc = (P.g * sin - cos * tmp) / Jp + kick / ((4 / 3) * P.m * P.L * P.L);
  const xAcc = tmp - P.m * P.L * thAcc * cos / Mt;
  return [s[1], xAcc, s[3], thAcc];
}

// 이중: 상태 [x, dx, th1, dth1, th2, dth2] (th2는 하부 폴 기준 상대각)
// 라그랑지안 유도 상수
export function doubleConsts(P) {
  return {
    mt: P.M + P.m1 + P.m2,
    h1: P.L1 * (P.m1 + 2 * P.m2),
    h2: P.m2 * P.L2,
    h3: 2 * P.m2 * P.L1 * P.L2,
    J1: (4 / 3) * P.m1 * P.L1 * P.L1 + 4 * P.m2 * P.L1 * P.L1,
    J2: (4 / 3) * P.m2 * P.L2 * P.L2,
  };
}

export function derivDouble(P, s, F, kick = 0) {
  const { mt, h1, h2, h3, J1, J2 } = doubleConsts(P);
  const t1 = s[2], w1 = s[3], t2 = s[4], w2 = s[5];
  const s1 = Math.sin(t1), c1 = Math.cos(t1);
  const s2 = Math.sin(t2), c2 = Math.cos(t2);
  const s12 = Math.sin(t1 + t2), c12 = Math.cos(t1 + t2);
  const w12 = w1 + w2;
  // H(q) 대칭 3x3
  const H11 = mt, H12 = h1 * c1 + h2 * c12, H13 = h2 * c12;
  const H22 = J1 + J2 + 2 * h3 * c2, H23 = J2 + h3 * c2, H33 = J2;
  // bias = C(q,q̇)q̇ + G(q)
  const b1 = -h1 * s1 * w1 * w1 - h2 * s12 * w12 * w12;
  const b2 = -h3 * s2 * w2 * (2 * w1 + w2) - P.g * (h1 * s1 + h2 * s12);
  const b3 = h3 * s2 * w1 * w1 - P.g * h2 * s12;
  // H·qdd = [F,kick,0] − bias (kick는 하부 폴 토크)
  const r1 = F - b1, r2 = kick - b2, r3 = -b3;
  // 3x3 대칭 — 크래머 공식
  const A = H22 * H33 - H23 * H23;
  const B = H13 * H23 - H12 * H33;
  const C = H12 * H23 - H13 * H22;
  const det = H11 * A + H12 * B + H13 * C;
  const D = H11 * H33 - H13 * H13;
  const E = H12 * H13 - H11 * H23;
  const G = H11 * H22 - H12 * H12;
  const xAcc = (A * r1 + B * r2 + C * r3) / det;
  const a1 = (B * r1 + D * r2 + E * r3) / det;
  const a2 = (C * r1 + E * r2 + G * r3) / det;
  return [s[1], xAcc, w1, a1, w2, a2];
}

// 에너지 (검증용)
export function energySingle(P, s) {
  const dx = s[1], th = s[2], dth = s[3];
  const vx = dx + P.L * dth * Math.cos(th);
  const vy = -P.L * dth * Math.sin(th);
  const T = 0.5 * P.M * dx * dx + 0.5 * P.m * (vx * vx + vy * vy)
    + 0.5 * (P.m * P.L * P.L / 3) * dth * dth;
  return T + P.m * P.g * P.L * Math.cos(th);
}

export function energyDouble(P, s) {
  const { mt, h1, h2, h3, J1, J2 } = doubleConsts(P);
  const dx = s[1], t1 = s[2], w1 = s[3], t2 = s[4], w2 = s[5];
  const c1 = Math.cos(t1), c2 = Math.cos(t2), c12 = Math.cos(t1 + t2);
  const T = 0.5 * mt * dx * dx
    + 0.5 * (J1 + J2 + 2 * h3 * c2) * w1 * w1
    + 0.5 * J2 * w2 * w2
    + (J2 + h3 * c2) * w1 * w2
    + (h1 * c1 + h2 * c12) * dx * w1
    + h2 * c12 * dx * w2;
  return T + P.g * (h1 * c1 + h2 * c12);
}

// RK4 고정 스텝
export function rk4(deriv, P, s, F, dt, kick = 0) {
  const n = s.length;
  const k1 = deriv(P, s, F, kick);
  const s2 = new Array(n), s3 = new Array(n), s4 = new Array(n);
  for (let i = 0; i < n; i++) s2[i] = s[i] + 0.5 * dt * k1[i];
  const k2 = deriv(P, s2, F, kick);
  for (let i = 0; i < n; i++) s3[i] = s[i] + 0.5 * dt * k2[i];
  const k3 = deriv(P, s3, F, kick);
  for (let i = 0; i < n; i++) s4[i] = s[i] + dt * k3[i];
  const k4 = deriv(P, s4, F, kick);
  const out = new Array(n);
  for (let i = 0; i < n; i++)
    out[i] = s[i] + (dt / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
  return out;
}

// ---------- 행렬 유틸 (행 배열) ----------
export function matMul(A, B) {
  const n = A.length, m = B[0].length, k = B.length;
  const C = [];
  for (let i = 0; i < n; i++) {
    const row = new Array(m).fill(0);
    for (let p = 0; p < k; p++) {
      const a = A[i][p];
      if (a === 0) continue;
      for (let j = 0; j < m; j++) row[j] += a * B[p][j];
    }
    C.push(row);
  }
  return C;
}
export const matT = A => A[0].map((_, j) => A.map(r => r[j]));
export const matAdd = (A, B) => A.map((r, i) => r.map((v, j) => v + B[i][j]));
export const matEye = n => Array.from({ length: n }, (_, i) =>
  Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));

// 가우스 소거로 A·X = B 풀기 (부분 피벗)
export function matSolve(A, B) {
  const n = A.length, m = B[0].length;
  const M = A.map((r, i) => [...r, ...B[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++)
      if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
    const d = M[col][col];
    for (let j = col; j < n + m; j++) M[col][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      if (f === 0) continue;
      for (let j = col; j < n + m; j++) M[r][j] -= f * M[col][j];
    }
  }
  return M.map(r => r.slice(n));
}

// ---------- 선형화 + 이산화 + Riccati LQR ----------
export function linearize(deriv, P, n) {
  const d = 1e-5;
  const A = [], Bc = [];
  for (let i = 0; i < n; i++) A.push(new Array(n));
  for (let j = 0; j < n; j++) {
    const sp = new Array(n).fill(0), sm = new Array(n).fill(0);
    sp[j] = d; sm[j] = -d;
    const fp = deriv(P, sp, 0), fm = deriv(P, sm, 0);
    for (let i = 0; i < n; i++) A[i][j] = (fp[i] - fm[i]) / (2 * d);
  }
  const z = new Array(n).fill(0);
  const fp = deriv(P, z, d), fm = deriv(P, z, -d);
  for (let i = 0; i < n; i++) Bc.push([(fp[i] - fm[i]) / (2 * d)]);
  return { A, B: Bc };
}

// Ad = I + A·dt + (A·dt)²/2 + (A·dt)³/6, Bd = (I·dt + A·dt²/2 + A²·dt³/6)·B
export function discretize(A, B, dt) {
  const n = A.length;
  const Adt = A.map(r => r.map(v => v * dt));
  const A2 = matMul(Adt, Adt), A3 = matMul(A2, Adt);
  const Ad = matAdd(matAdd(matEye(n), Adt),
    matAdd(A2.map(r => r.map(v => v / 2)), A3.map(r => r.map(v => v / 6))));
  const S = matAdd(matEye(n).map(r => r.map(v => v * dt)),
    matAdd(Adt.map(r => r.map(v => v * dt / 2)), A2.map(r => r.map(v => v * dt / 6))));
  return { Ad, Bd: matMul(S, B) };
}

// 이산 Riccati 반복: P ← Q + Aᵀ P A − Aᵀ P B (R + Bᵀ P B)⁻¹ Bᵀ P A
// 반환: K (1×n), u = −K·s
export function dlqr(Ad, Bd, Qdiag, R, steps = 80) {
  const n = Ad.length;
  let Pm = Qdiag.map((q, i) => {
    const r = new Array(n).fill(0); r[i] = q; return r;
  });
  const At = matT(Ad), Bt = matT(Bd);
  let K = new Array(n).fill(0);
  for (let it = 0; it < steps; it++) {
    const PA = matMul(Pm, Ad);            // n×n
    const PB = matMul(Pm, Bd);            // n×1
    const BtPB = matMul(Bt, PB)[0][0];    // 스칼라
    const BtPA = matMul(Bt, PA);          // 1×n
    const inv = 1 / (R + BtPB);
    K = BtPA[0].map(v => v * inv);
    const AtPA = matMul(At, PA);
    const AtPB = matMul(At, PB);          // n×1
    const Pn = AtPA.map((row, i) => row.map((v, j) =>
      (i === j ? Qdiag[i] : 0) + v - AtPB[i][0] * K[j]));
    // 대칭화 (수치 드리프트 방지)
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const m = 0.5 * (Pn[i][j] + Pn[j][i]);
        Pn[i][j] = m; Pn[j][i] = m;
      }
    Pm = Pn;
  }
  return K;
}

// 시스템별 K 계산 (이산화 dt=0.05 → 80스텝이면 4s 호라이즌, 수렴 확인됨)
export const LQR_DT = 0.05;
export function computeK(sys, Qdiag, R, steps = 80) {
  const deriv = sys.id === 'single' ? derivSingle : derivDouble;
  const { A, B } = linearize(deriv, sys, sys.n);
  const { Ad, Bd } = discretize(A, B, LQR_DT);
  return dlqr(Ad, Bd, Qdiag, R, steps);
}

export const LQR_DEFAULTS = {
  single: { Q: [1, 0.1, 100, 10], R: 0.001 },
  double: { Q: [1, 0.1, 200, 20, 300, 30], R: 0.001 },
};

export function lqrForce(K, s, fmax) {
  let u = 0;
  for (let i = 0; i < K.length; i++) u -= K[i] * s[i];
  return clamp(u, -fmax, fmax);
}

// ---------- PID ----------
// 1축 PID: 적분 클램프 ±5, 미분(측정값 기준) 1차 LPF τ=0.05s
export function pidAxis() { return { i: 0, d: 0, prevMeas: null }; }

export function pidStep(st, g, err, meas, dt) {
  st.i = clamp(st.i + err * dt, -5, 5);
  const dRaw = st.prevMeas === null ? 0 : (meas - st.prevMeas) / dt;
  st.prevMeas = meas;
  const alpha = dt / (0.05 + dt);
  st.d += alpha * (dRaw - st.d);
  return g.kp * err + g.ki * st.i - g.kd * st.d;
}

export const PID_DEFAULTS = {
  single: {
    th: { kp: 50, ki: 1.0, kd: 10 },
    x: { kp: 1.0, ki: 0.05, kd: 5.0 },
  },
  // 스펙 기본값(80/15, 60/12)은 θ̇1 감쇠비 부족으로 어떤 캐스케이드 배치로도
  // 불안정 (선형 피드백 전수 탐색으로 확인) → 안정화 가능한 값으로 조정.
  double: {
    t2: { kp: 125, ki: 0.5, kd: 20 },
    t1: { kp: 17, ki: 1.0, kd: 14 },
    x: { kp: 1.5, ki: 0.05, kd: 6.0 },
  },
};

export function pidStateSingle() { return { th: pidAxis(), x: pidAxis() }; }
export function pidStateDouble() { return { t2: pidAxis(), t1: pidAxis(), x: pidAxis() }; }

// 단일 캐스케이드: 외부 x 루프 → θ 설정값, 내부 θ 루프 → 힘
// 단일은 +F가 θ>0 복원 (LQR K 부호로 확인). 카트를 −x로 보내려면 θref<0.
export function pidForceSingle(st, gains, s, dt, fmax) {
  const thRef = clamp(pidStep(st.x, gains.x, -s[0], s[0], dt) * 0.02, -0.1, 0.1);
  const u = pidStep(st.th, gains.th, s[2] - thRef, -s[2], dt);
  return clamp(u, -fmax, fmax);
}

// 이중 3중 캐스케이드: x → θ1ref, θ1 → θ2ref, θ2/θ1 루프 합산.
// 이중은 힘 부호 반전 (LQR K 전부 양수 → u = −Σk·s): θ>0 복원에 −F.
export function pidForceDouble(st, gains, s, dt, fmax) {
  const t1Ref = clamp(pidStep(st.x, gains.x, -s[0], s[0], dt) * 0.02, -0.06, 0.06);
  const e1 = s[2] - t1Ref;
  const u1 = -pidStep(st.t1, gains.t1, e1, -s[2], dt);
  const t2Ref = clamp(-0.05 * e1, -0.1, 0.1);
  const u2 = -pidStep(st.t2, gains.t2, s[4] - t2Ref, -s[4], dt);
  return clamp(u1 + u2, -fmax, fmax);
}

// ---------- 신경망 (tanh MLP) ----------
// W: [out][in] 행 배열. 반환 activations: 레이어별 출력 (시각화용)
export function nnForward(w, input) {
  const acts = [input];
  let h = input;
  for (let l = 0; l < w.layers.length; l++) {
    const { W, b, act } = w.layers[l];
    const out = new Array(W.length);
    for (let i = 0; i < W.length; i++) {
      let sum = b[i];
      const row = W[i];
      for (let j = 0; j < row.length; j++) sum += row[j] * h[j];
      out[i] = act === 'tanh' ? Math.tanh(sum) : sum;
    }
    acts.push(out);
    h = out;
  }
  return { u: h[0], acts };
}

export function normalizeState(sys, s) {
  return s.map((v, i) => v / sys.normScale[i]);
}

export function nnForce(weights, sys, s) {
  const { u, acts } = nnForward(weights, normalizeState(sys, s));
  return { u: clamp(u, -sys.fmax, sys.fmax), acts };
}

// 가중치 선형 보간 (학습 리플레이용)
export function lerpWeights(w0, w1, t) {
  return {
    layers: w0.layers.map((l0, li) => ({
      act: l0.act,
      W: l0.W.map((row, i) => row.map((v, j) => v + (w1.layers[li].W[i][j] - v) * t)),
      b: l0.b.map((v, i) => v + (w1.layers[li].b[i] - v) * t),
    })),
  };
}

// 실패 판정
export function isFailed(sys, s) {
  if (sys.id === 'single')
    return Math.abs(s[2]) > sys.failTheta || Math.abs(s[0]) > sys.failX;
  return Math.abs(s[2]) > sys.failT1 || Math.abs(s[4]) > sys.failT2
    || Math.abs(s[0]) > sys.failX;
}

// 보상
export function reward(sys, s, u) {
  if (sys.id === 'single')
    return -(s[2] * s[2] + 0.1 * s[3] * s[3] + 0.001 * u * u);
  return -(s[2] * s[2] + s[4] * s[4] + 0.1 * s[3] * s[3] + 0.1 * s[5] * s[5]
    + 0.001 * u * u);
}

// === CORE END ===
