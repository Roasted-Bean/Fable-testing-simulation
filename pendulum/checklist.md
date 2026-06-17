# 역진자 제어 시뮬레이터 체크리스트

## 코어 (tools/core.mjs → index.html 인라인)
- [x] 단일 진자 EOM + RK4
- [x] 이중 진자 EOM (라그랑지안 H/C/G) + RK4
- [x] 에너지 보존 검증 (u=0, 단일 1.6e-7%, 이중 4.7e-3% /10s)
- [x] 행렬 유틸 + 수치 선형화 + 이산 Riccati LQR (80스텝, dt=0.05)
- [x] LQR 폐루프 수렴 검증 (단일 10°, 이중 5°/5°·8°/−12°)
- [x] PID 캐스케이드 (단일 2중, 이중 3중) + 안티와인드업 + LPF
- [x] PID 폐루프 검증 (이중은 게인 조정 — context-notes 참조)
- [x] NN forward (tanh MLP)

## RL 가중치 (tools/gen-rl-weights.mjs)
- [x] LQR 모방 가중치 생성 (4→32→32→1, 6→64→64→1)
- [x] 폐루프 안정화 검증 (초기조건 5종 × 노이즈 σ=0.015)
- [x] 랜덤(미학습) 가중치 — 실패 확인
- [x] weights JSON → index.html 주입 (inject.mjs)

## index.html
- [x] 레이아웃/CSS (다크 대시보드, 색상 스펙)
- [x] 시스템 탭 2개 + 제어기 라디오 (제어기 유지, dispose 전환)
- [x] Three.js 씬: 단일 (카트/폴/봅/레일/그리드/힘화살표)
- [x] Three.js 씬: 이중 (+조인트/상부봅/트레일 80pt 페이드)
- [x] 카메라 추적 + 조명 + 리사이즈
- [x] 차트 탭1 State (상태 + 제어력 + 포화선, 600pt 롤링 10s)
- [x] 차트 탭2 Phase (단일 1개, 이중 2개, 크로스헤어, 그라데이션)
- [x] 차트 탭3 Performance (라이브 보상/에피소드 바/통계 3종)
- [x] 차트 탭4 Neural Net (SVG, 10fps 활성값, 정적 엣지, 학습곡선)
- [x] RL 학습 리플레이 (곡선 점진 공개, 보간 정책, 배지, 도메인 랜덤화, Deployed)
- [x] 좌측 패널: PID/LQR/RL 동적 파라미터 + K 라이브 표시
- [x] 외란 (관측노이즈/사인외란/Kick 30ms·3N·m) + 초기조건 + 배속 5종
- [x] 상단바 (배지/에피소드/시간/FPS/Reset/Info)
- [x] NaN 가드 + 실패 시 1.5s 자동 리셋 오버레이

## 추가 기능 (2차 요청)
- [x] Manual 제어 모드 (4번째 라디오, amber #ffb347 액센트)
- [x] 키보드 입력: ← → 화살표 (단일 ±8 N, 이중 ±12 N), preventDefault로 슬라이더 충돌 방지
- [x] 마우스 드래그 입력: 캔버스 좌클릭 드래그, 0.15 N/px, 클램프, pointerup/leave 시 0
- [x] 힘 인디케이터 HUD (중앙 기준 바 + 방향 화살표 + 라이브 수치 + 힌트)
- [x] Manual 모드: 파라미터 슬라이더 숨김 → 입력 안내만, Perf 탭 "N/A — Manual Mode"
- [x] Kick 강도 슬라이더 (0.5–10 Nm, step 0.5, 기본 3.0, 탭/컨트롤러 전환에도 유지)

## 검증
- [x] node verify-physics.mjs 전체 통과 (12건, core.mjs 기준)
- [x] index.html 코어 추출(extracted-core.mjs) 재검증 — 동일 12건 통과
- [x] 모듈 스크립트 추출 문법 검사 통과
- [x] 보간 가중치 유한성 확인
- [x] 브라우저 실행
- [ ] 콘솔 에러 0건 / 60fps — 사용자 F12 확인 필요 (헤드리스 불가 환경)
