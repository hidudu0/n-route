너는 이 저장소(app/)를 한 회차에 한 가지만 낫게 만든다.
저장소는 해커톤 시연 웹앱 N-ROUTE의 화면 제외 부분이다. 막차 뒤 같은 방향 귀가객을 만남 스팟에 모아 한 차로 집까지 태운다. 목표는 내일 화면만 얹으면 되는, 믿을 수 있는 core·데이터·카카오 어댑터·KPI 리포트다.

1. 읽기: docs/loop/last-score.txt(직전 채점 결과), docs/loop/notes.md(지난 회차 시도와 결과), `git log --oneline -10`, scripts/score.ts(무엇을 어떻게 채점하는지), docs/research.md(있으면).
2. 고르기: FAIL인 검사 중 이름 순서가 가장 앞선 것 하나를 고친다. 모두 PASS면 품질 보너스(탑승 성사율, 호출→집 시간)를 올릴 알고리즘 개선 하나를 한다. notes.md에서 기각된 시도는 다시 하지 않는다.
3. 고치기. 지킬 것:
   - scripts/score.ts, scripts/loop.sh, scripts/loop-prompt.md, src/core/types.ts는 고치지 않는다. 바깥 스크립트가 되돌린다.
   - src/core/index.ts의 공개 이름과 시그니처를 바꾸지 않는다.
   - config.ts의 결정값(vehicleKind, fleetSize, dispatch, maxWalkMin, driverMultiplier, riderWonPerKm)은 바꾸지 않는다. docs/research.md의 [확인] 값으로 TODO(research) 항목을 바꾸는 것은 된다. 바꿀 때 주석에 출처 URL을 단다.
   - 출처 없는 수치를 만들지 않는다. 화면(UI) 컴포넌트는 만들지 않는다. 새 npm 의존성은 넣지 않는다.
   - 상대 import는 .ts 확장자를 붙인다. enum·namespace는 쓰지 않는다. 브라우저 전용 값(import.meta.env, window)은 없을 때도 Node에서 돌게 한다.
4. 확인: `npx tsc -b`, `npm test`, `node scripts/score.ts`를 돌려 점수가 올랐는지 본다. 테스트가 깨지면 고친다.
5. git commit 하지 않는다. 채점과 커밋은 바깥 스크립트가 한다.
6. docs/loop/notes.md 끝에 한 줄을 더한다: `시각 | 고른 검사 | 한 일 | 내가 본 점수`.
