// 반복 개선용 채점기. 실행: node scripts/score.ts [--quiet]
// 반복하는 Claude는 이 파일을 고치지 못한다 (loop.sh가 매 회차 되돌린다).
// 점수 = 통과한 검사 × 10 + 품질 보너스(최대 20). 타입 검사나 테스트가 깨지면 0점.
import { execSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const quiet = process.argv.includes('--quiet')
const rows: [string, boolean, string][] = []
const log = (...a: unknown[]) => { if (!quiet) console.log(...a) }

function sh(cmd: string, timeoutMs = 180_000): [boolean, string] {
  try {
    return [true, execSync(cmd, { cwd: ROOT, stdio: 'pipe', timeout: timeoutMs }).toString()]
  } catch (e) {
    const err = e as { stdout?: Buffer; stderr?: Buffer; message: string }
    return [false, `${err.stdout ?? ''}${err.stderr ?? ''}`.slice(-1500) || err.message]
  }
}

const json = (p: string) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'))
const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

async function check(name: string, fn: () => unknown | Promise<unknown>) {
  try {
    const r = await fn()
    rows.push([name, r !== false, typeof r === 'string' ? r : ''])
  } catch (e) {
    rows.push([name, false, String((e as Error).message ?? e).split('\n')[0].slice(0, 160)])
  }
}
function assert(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error(msg) }

// ---- 관문: 타입 검사와 테스트 ----
const [tscOk, tscOut] = sh('npx tsc -b')
const [testOk, testOut] = sh('npx vitest run --reporter=dot')
if (!tscOk || !testOk) {
  log(!tscOk ? `관문 실패: tsc\n${tscOut}` : `관문 실패: vitest\n${testOut}`)
  console.log(quiet ? 0 : 'SCORE 0')
  process.exit(0)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const core: any = await import('../src/core/index.ts')
const cfg = core.DEFAULT_CONFIG
const D = (p: string) => (existsSync(join(ROOT, p)) ? json(p) : null)
const hotspots = D('src/data/hotspots.json')
const spots = D('src/data/spots.hongdae.json')
const dests = D('src/data/destinations.hongdae.json')
const hong = hotspots?.[0]

// 결정값은 채점기가 고정한다. 알고리즘만 점수를 바꿀 수 있다.
const FIXED = {
  vehicleKind: 'van', fleetSize: 3, dispatch: { kind: 'fixedSlot', everyMin: 10 }, maxWalkMin: 5,
  walkKmh: 3.75, driveKmh: 30, detourFactor: 1.3, boardingGraceMin: 2, maxNoShows: 3,
  maxDetourMin: 10, maxRideRatio: 1.5, demandPerHour: 60, noShowRate: 0.05,
}
const world = (over: object = {}, fakeRiders = true, seed = 1, startAt = 30) =>
  core.createWorld({ seed, startAt, hotspot: hong, spots, destinations: dests, fakeRiders, config: { ...FIXED, ...over } })
const tick = (w: unknown, n = 1) => { for (let i = 0; i < n; i++) w = core.reduce(w, { type: 'tick', dtMin: 1 }); return w }
const runNight = (over: object = {}, seed = 1) => {
  let w = world(over, true, seed, 30)
  for (let t = 30; t < 240; t++) w = core.reduce(w, { type: 'tick', dtMin: 1 })
  return w
}
const farHome = () => {
  for (const g of dests) for (const [lat, lng] of g.cells) {
    const d = km(hong.center, { lat, lng })
    if (d > 4 && d < 8) return { name: '테스트 집', pos: { lat, lng } }
  }
  throw new Error('4~8km 목적지 없음')
}
const ledgerOk = (s: any) => {
  const share = s.riders.reduce((a: number, r: any) => a + r.costShare, 0)
  const fare = s.riders.reduce((a: number, r: any) => a + r.fare, 0)
  const sub = s.riders.reduce((a: number, r: any) => a + r.subsidy, 0)
  assert(s.driverPay === core.driverPay(s.driverMin, cfg) || s.driverPay === core.driverPay(s.driverMin, { ...cfg, ...FIXED }), `driverPay ${s.tripId}`)
  assert(share === s.driverPay, `Σshare ${share} ≠ driverPay ${s.driverPay}`)
  assert(fare === s.fareTotal && s.subsidyTotal === s.driverPay - s.fareTotal && sub === s.subsidyTotal, `정산 불일치 ${s.tripId}`)
  for (const r of s.riders) assert(r.subsidy === r.costShare - r.fare, `subsidy ${r.id}`)
}

// ---- 데이터 ----
await check('D1 hotspots.json: 홍대 먼저, 서울 안', () => {
  assert(hong && /hongdae/i.test(hong.id), '첫 핫플이 hongdae 아님')
  assert(hong.center.lat > 37.4 && hong.center.lat < 37.7 && hong.center.lng > 126.7 && hong.center.lng < 127.2, '좌표가 서울 밖')
})
await check('D2 spots.hongdae.json: 10곳 이상, 1.3km 안, id 고유', () => {
  assert(Array.isArray(spots) && spots.length >= 10, `스팟 ${spots?.length ?? 0}곳`)
  assert(new Set(spots.map((s: any) => s.id)).size === spots.length, 'id 중복')
  for (const s of spots) assert(km(hong.center, s.pos) < 1.3, `${s.name} 너무 멂`)
  return `${spots.length}곳`
})
await check('D3 destinations.hongdae.json: 비율 합 1, 구 10개 이상', () => {
  const sum = dests.reduce((a: number, g: any) => a + g.share, 0)
  assert(Math.abs(sum - 1) < 0.01, `합 ${sum}`)
  assert(dests.length >= 10 && dests.every((g: any) => g.cells.length > 0), '구 또는 격자 부족')
})

// ---- 돈 ----
await check('M1 승객 요금 = 거리 비례, 기사 = 1.5배', () => {
  assert(core.riderFare(10, cfg) === Math.round(10 * cfg.pricing.riderWonPerKm / cfg.pricing.roundWon) * cfg.pricing.roundWon, 'riderFare(10)')
  assert(core.riderFare(5, cfg) * 2 === core.riderFare(10, cfg), '거리 비례 아님')
  assert(core.driverPay(60, cfg) === Math.round(cfg.pricing.driverMultiplier * cfg.pricing.taxiRevenuePerHour), 'driverPay(60)')
})
await check('M2 택시 요금: 01:00 기본요금에 심야할증, 거리 늘면 안 줄어듦', () => {
  const n = cfg.taxi.night.find((x: any) => x.from <= 60 && 60 < x.to)
  assert(n, '01:00 할증 구간 없음')
  assert(core.taxiFare(cfg.taxi.baseKm, 5, 60, cfg) === Math.round(cfg.taxi.baseWon * (1 + n.rate) / 100) * 100, '기본요금')
  let prev = 0
  for (let k = 0; k <= 30; k += 0.5) { const f = core.taxiFare(k, k * 2, 60, cfg); assert(f >= prev, `${k}km에서 줄어듦`); prev = f }
})
await check('M3 정산 불변식: 기사 = 승객 요금 + 서울시 지원', () => {
  ledgerOk(core.settle('t', 50, [{ id: 'a', km: 3, soloTaxiFare: 9000 }, { id: 'b', km: 7.3, soloTaxiFare: 15000 }], cfg))
  ledgerOk(core.settle('u', 17, [{ id: 'a', km: 1.1, soloTaxiFare: 7000 }, { id: 'b', km: 1.1, soloTaxiFare: 7000 }, { id: 'c', km: 1.1, soloTaxiFare: 7000 }], cfg))
})

// ---- 승객 흐름 ----
await check('F1 호출 → 제안 → 예약 → 탑승 → 도착', () => {
  let w = world({}, false, 1, 65)
  assert(core.myView(w).tag === 'idle', '처음이 idle 아님')
  w = core.reduce(w, { type: 'search', origin: hong.center, dest: farHome() })
  const v = core.myView(w)
  assert(v.tag === 'choosing' && v.options.length >= 1 && v.options.length <= 3, `제안 ${v.tag}`)
  for (const o of v.options) {
    assert(o.walkMin <= FIXED.maxWalkMin + 1e-9, `도보 ${o.walkMin}분`)
    assert(o.fare === core.riderFare(o.km, cfg) || o.fare === core.riderFare(o.km, { ...cfg, ...FIXED }), '제안 요금')
  }
  w = core.reduce(w, { type: 'reserve', optionIndex: 0 })
  assert(core.myView(w).tag === 'reserved', '예약 안 됨')
  for (let i = 0; i < 60 && core.myView(w).tag === 'reserved'; i++) w = tick(w)
  assert(core.myView(w).tag === 'boarding', `탑승 대기 안 옴: ${core.myView(w).tag}`)
  w = core.reduce(w, { type: 'board' })
  assert(core.myView(w).tag === 'onboard', '탑승 안 됨')
  for (let i = 0; i < 120 && core.myView(w).tag === 'onboard'; i++) w = tick(w)
  const a = core.myView(w)
  assert(a.tag === 'arrived', `도착 안 함: ${a.tag}`)
  assert(a.receipt.subsidy === a.receipt.costShare - a.receipt.fare, '영수증 불일치')
  assert(a.receipt.fare < a.receipt.soloTaxiFare, '혼자 택시보다 비쌈')
})
await check('F2 노쇼 3회면 차단', () => {
  let w = world({}, false, 2, 65)
  for (let n = 0; n < 3; n++) {
    w = core.reduce(w, { type: 'search', origin: hong.center, dest: farHome() })
    w = core.reduce(w, { type: 'reserve', optionIndex: 0 })
    for (let i = 0; i < 90 && core.myView(w).tag !== 'cancelled'; i++) w = tick(w)
    const v = core.myView(w)
    assert(v.tag === 'cancelled' && v.reason === 'noShow', `${n + 1}번째 노쇼 처리 안 됨: ${v.tag}`)
    w = core.reduce(w, { type: 'reset' })
  }
  w = core.reduce(w, { type: 'search', origin: hong.center, dest: farHome() })
  assert(core.myView(w).tag === 'blocked', '차단 안 됨')
})
await check('F3 같은 시드는 같은 결과, 입력은 안 바뀜', () => {
  const a = world({}, true, 7), b = world({}, true, 7)
  const before = JSON.stringify(a)
  const wa = tick(a, 60), wb = tick(b, 60)
  assert(JSON.stringify(a) === before, 'reduce가 입력을 바꿈')
  assert(JSON.stringify(wa) === JSON.stringify(wb), '결과가 다름')
})

// ---- 하룻밤 시뮬레이션 ----
let night: any = null
await check('N1 승합 하룻밤: 정원·정산·리포트', () => {
  night = runNight()
  const rep = core.nightReport(night)
  assert(night.ledger.length > 0, '운행 0건')
  for (const s of night.ledger) { assert(s.riders.length <= 12, '정원 초과'); ledgerOk(s) }
  for (const k of Object.keys(rep)) assert(Number.isFinite(rep[k]), `${k} 숫자 아님`)
  assert(rep.subsidyTotal === rep.driverPayTotal - rep.fareTotal, '리포트 지원금')
  return `운행 ${night.ledger.length}건, 승객 ${rep.served}명`
})
await check('N2 택시 4인승이면 4명 넘게 안 태움', () => {
  const w = runNight({ vehicleKind: 'taxi', fleetSize: 6 })
  assert(w.ledger.length > 0, '운행 0건')
  for (const s of w.ledger) assert(s.riders.length <= 4, '4명 초과')
})
await check('N3 whenFull 규칙도 돈다', () => {
  const w = runNight({ dispatch: { kind: 'whenFull', minRiders: 4, maxWaitMin: 15 } })
  assert(w.ledger.length > 0, '운행 0건')
})
await check('N4 수요 120/시간 하룻밤 2초 안', () => {
  const t = performance.now(); runNight({ demandPerHour: 120 }); const ms = performance.now() - t
  assert(ms < 2000, `${Math.round(ms)}ms`)
  return `${Math.round(ms)}ms`
})

// ---- 붙일 것들 ----
await check('K1 카카오 어댑터: 키 없으면 추정값으로 대신', async () => {
  const k = await import('../src/kakao/index.ts')
  const r = await k.getRoute([hong.center, farHome().pos])
  assert(r.source === 'estimate' && r.km > 0 && r.min > 0 && r.path.length >= 2, '대체 경로 이상')
  assert(typeof k.searchPlaces === 'function', 'searchPlaces 없음')
})
await check('K2 KPI 리포트: 규칙 2개 × 도보 3·5·7분', () => {
  const [ok, out] = sh('node scripts/kpi.ts', 120_000)
  assert(ok, out.split('\n').slice(-3).join(' '))
  const md = readFileSync(join(ROOT, 'docs/kpi.md'), 'utf8')
  for (const s of ['fixedSlot', 'whenFull', '3분', '5분', '7분']) assert(md.includes(s), `${s} 없음`)
})
await check('K3 앱 껍데기: 한국어, 노치, manifest, 빌드', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8')
  for (const s of ['lang="ko"', 'viewport-fit=cover', 'theme-color', 'manifest']) assert(html.includes(s), `index.html에 ${s} 없음`)
  const m = json('public/manifest.webmanifest')
  assert(m.name && m.icons?.length, 'manifest 이름·아이콘 없음')
  const [ok, out] = sh('npx vite build', 120_000)
  assert(ok, out.split('\n').slice(-3).join(' '))
})
await check('K4 조사값 반영: config에 TODO(research) 없음', () => {
  assert(!readFileSync(join(ROOT, 'src/core/config.ts'), 'utf8').includes('TODO(research)'), '아직 남음')
})
await check('K5 README: 실행법, 데이터 출처·수집 기간', () => {
  const r = readFileSync(join(ROOT, 'README.md'), 'utf8')
  for (const s of ['npm run dev', '출처', '수집 기간', '열린데이터']) assert(r.includes(s), `${s} 없음`)
})

// ---- 품질 보너스: 결정값 고정, 시드 3개 평균 ----
let bonus = 0
if (rows.find(r => r[0].startsWith('N1'))?.[1]) {
  let match = 0, door = 0, n = 0
  for (const seed of [1, 2, 3]) {
    const w = runNight({}, seed)
    const rs = Object.values(w.riders) as any[]
    const served = rs.filter(r => r.status.tag === 'dropped')
    const noShow = rs.filter(r => r.status.tag === 'noShow').length
    // 포기한 호출도 분모에 넣는다. 요청 수는 core가 세지만, 실제 하차 수와 맞는지와 최소 기대치(수요 60 × 3.5시간의 70%)를 채점기가 따로 본다
    const rep = core.nightReport(w)
    assert(rep.served === served.length, 'nightReport.served가 실제 하차 수와 다름')
    const requests = Math.max(rep.requests, rs.length, 0.7 * 60 * 3.5)
    match += served.length / Math.max(1, requests - noShow)
    for (const r of served) { door += r.status.at - r.request.at; n++ }
  }
  const matchRate = match / 3, doorMin = door / Math.max(1, n)
  bonus = Math.round(matchRate * 10) + Math.round(Math.max(0, Math.min(10, 10 - (doorMin - 30) / 3)))
  log(`품질: 탑승 성사율 ${(matchRate * 100).toFixed(1)}%, 호출→집 평균 ${doorMin.toFixed(1)}분 → 보너스 ${bonus}`)
}

const passed = rows.filter(r => r[1]).length
const score = passed * 10 + bonus
for (const [name, ok, note] of rows) log(`${ok ? 'PASS' : 'FAIL'}  ${name}${note ? `  (${note})` : ''}`)
console.log(quiet ? score : `SCORE ${score}  (검사 ${passed}/${rows.length}, 보너스 ${bonus})`)
