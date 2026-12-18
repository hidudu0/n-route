// 배차 규칙·도보 한도·차량 대수·수요를 바꿔 하룻밤을 돌리고 docs/kpi.md 표를 만든다.
// 실행: node scripts/kpi.ts
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createWorld, DEFAULT_CONFIG, nightReport, reduce } from '../src/core/index.ts'
import type { Config, DestinationPool, DispatchRule, Hotspot, Spot } from '../src/core/index.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const json = (p: string) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'))
const hotspot: Hotspot = json('src/data/hotspots.json')[0]
const spots: Spot[] = json('src/data/spots.hongdae.json')
const destinations: DestinationPool = json('src/data/destinations.hongdae.json')

const SEEDS = [1, 2, 3]
const START = 30 // 00:30
const END = 240 // 04:00
const DEMAND = 60 // 가정. scripts/score.ts 품질 보너스와 같은 값
const GATHER: DispatchRule = DEFAULT_CONFIG.dispatch // 확정안: 7분 모으고 최소 3명
const FIXED_SLOT: DispatchRule = { kind: 'fixedSlot', everyMin: 10 } // 비교용
const WHEN_FULL: DispatchRule = { kind: 'whenFull', minRiders: 4, maxWaitMin: 15 } // 가정. score.ts N3와 같은 값

type Row = { label: string; over: Partial<Config> }

function run(over: Partial<Config>) {
  let requests = 0, served = 0, match = 0, perVehHour = 0, subsidy = 0, payPerHour = 0, door = 0
  for (const seed of SEEDS) {
    let w = createWorld({ seed, startAt: START, hotspot, spots, destinations, config: { demandPerHour: DEMAND, ...over } })
    for (let t = START; t < END; t++) w = reduce(w, { type: 'tick', dtMin: 1 })
    const rep = nightReport(w)
    requests += rep.requests
    served += rep.served
    match += rep.matchRate
    perVehHour += rep.ridersPerVehicleHour
    subsidy += rep.subsidyPerRider
    payPerHour += rep.driverPayTotal / (w.config.fleetSize * (END - START) / 60)
    for (const r of Object.values(w.riders)) if (r.status.tag === 'dropped') door += r.status.at - r.request.at
  }
  const n = SEEDS.length
  return {
    requests: requests / n, served: served / n, match: match / n, door: served ? door / served : NaN,
    perVehHour: perVehHour / n, subsidy: subsidy / n, payPerHour: payPerHour / n,
  }
}

const won = (x: number) => `${Math.round(x).toLocaleString('ko-KR')}원`
const HEAD = '| 조건 | 요청 | 탑승 | 탑승 성사율 | 호출→집 평균 | 차량 1대 시간당 탑승 | 승객 1명당 서울시 지원금 | 기사 시간당 지급액 |\n|---|---:|---:|---:|---:|---:|---:|---:|'
function table(rows: Row[]): string {
  return [HEAD, ...rows.map(({ label, over }) => {
    const k = run(over)
    return `| ${label} | ${k.requests.toFixed(0)} | ${k.served.toFixed(1)} | ${(k.match * 100).toFixed(1)}% | ${Number.isFinite(k.door) ? `${k.door.toFixed(1)}분` : '-'} | ${k.perVehHour.toFixed(2)}명 | ${won(k.subsidy)} | ${won(k.payPerHour)} |`
  })].join('\n')
}

const ruleName = (d: DispatchRule) => (d.kind === 'fixedSlot' ? `fixedSlot ${d.everyMin}분마다`
  : d.kind === 'whenFull' ? `whenFull ${d.minRiders}명 또는 ${d.maxWaitMin}분` : `gather(확정) ${d.windowMin}분·최소 ${d.minRiders}명`)
const RULES = [GATHER, FIXED_SLOT, WHEN_FULL]
const base = DEFAULT_CONFIG

const byWalk = RULES.flatMap((dispatch) => [3, 3.75, 5, 7].map((maxWalkMin) => ({ label: `${ruleName(dispatch)}, 도보 ${maxWalkMin === 3.75 ? '3.75분(250m, 확정)' : `${maxWalkMin}분`}`, over: { dispatch, maxWalkMin } })))
const byFleet = RULES.flatMap((dispatch) => [3, 6, 10, 20].map((fleetSize) => ({ label: `${ruleName(dispatch)}, 승합 ${fleetSize}대`, over: { dispatch, fleetSize } })))
const byDemand = [40, 60, 120, 300].map((demandPerHour) => ({ label: `수요 ${demandPerHour}명/시간`, over: { demandPerHour } }))

const md = `# KPI 리포트 (scripts/kpi.ts가 만든다. 손으로 고치지 않는다)

- 홍대입구, 00:30~04:00 하룻밤, 시드 ${SEEDS.join('·')} 평균. 기본값은 src/core/config.ts (${base.vehicleKind === 'van' ? '승합' : '택시'} ${base.fleetSize}대, 도보 한도 ${base.maxWalkMin}분)
- 수요 ${DEMAND}명/시간은 가정이다 (채점기 품질 보너스와 같은 값). whenFull 4명·15분도 가정이다
- 탑승 성사율 = 집에 내린 승객 ÷ (호출 − 노쇼). 포기한 호출과 7분 안에 3명이 안 모인 호출(매칭 실패)도 분모에 들어간다
- 확정안(gather) 손익분기 = 시간당 37,500원 ÷ 평균 요금. 06 최종안의 목표 6.3명과 같은 식
- 호출→집 평균 = 호출 시각부터 집에 내린 시각까지, 내린 승객만
- 승객 1명당 서울시 지원금 = (기사 교대 전체 지급액 − 승객 요금 합) ÷ 내린 승객. 빈 차로 기다린 시간도 들어간다
- 기사 시간당 지급액 = 택시 시간당 수입 ${won(base.pricing.taxiRevenuePerHour)} × ${base.pricing.driverMultiplier}배 (교대 전체)

## 1. 배차 규칙 × 도보 한도 (승합 ${base.fleetSize}대)

${table(byWalk)}

## 2. 배차 규칙 × 차량 대수 (도보 ${base.maxWalkMin}분)

${table(byFleet)}

## 3. 수요 (${ruleName(base.dispatch)}, 승합 ${base.fleetSize}대, 도보 ${base.maxWalkMin}분)

${table(byDemand)}
`

writeFileSync(join(ROOT, 'docs/kpi.md'), md)
console.log(md)
