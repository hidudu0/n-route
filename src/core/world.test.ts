import { describe, expect, it } from 'vitest'
import {
  createWorld, driverPay, myView, nightReport, reduce, riderFare, SEATS, spotPins, taxiFare, vehiclePins, DEFAULT_CONFIG,
} from './index.ts'
import type { Action, Config, DestinationPool, Hotspot, LatLng, Min, Place, Spot, World } from './index.ts'
import { driveKm, offsetM } from './geo.ts'

// 같은 경도 위의 점은 haversine 거리가 위도 차이 × 111.195km
const M_PER_DEG = (6371.0088 * 1000 * Math.PI) / 180
const C: LatLng = { lat: 37.5563, lng: 126.9236 }
const north = (m: number): LatLng => ({ lat: C.lat + m / M_PER_DEG, lng: C.lng })

const hotspot: Hotspot = { id: 'hongdae', name: '홍대', center: C, dongCode: '1144066000', radiusM: 50 }
const spots: Spot[] = [
  { id: 'A', name: '스팟 A', pos: north(200), safety: ['cctv'] },
  { id: 'B', name: '스팟 B', pos: north(-250), safety: ['cctv', 'streetlight'] },
  { id: 'far', name: '먼 스팟', pos: north(2000), safety: [] },
]
const destinations: DestinationPool = [
  { gu: '11440', guName: '마포구', share: 0.6, cells: [[north(4000).lat, C.lng, 300], [north(4500).lat, C.lng, 100]] },
  { gu: '11410', guName: '서대문구', share: 0.4, cells: [[north(-3000).lat, C.lng, 200]] },
]
const home: Place = { name: '집', pos: north(5000) }

const make = (config: Partial<Config> = {}, fakeRiders = false, seed = 7, extra: Partial<Hotspot> = {}) =>
  createWorld({ seed, startAt: 60, hotspot: { ...hotspot, ...extra }, spots, destinations, config, fakeRiders })
const act = (w: World, ...actions: Action[]) => actions.reduce(reduce, w)
const tickTo = (w: World, t: Min) => {
  while (w.now < t) w = reduce(w, { type: 'tick', dtMin: Math.min(1, t - w.now) })
  return w
}
const search = (origin: LatLng = C, dest: Place = home): Action => ({ type: 'search', origin, dest })
const reserve = (optionIndex = 0): Action => ({ type: 'reserve', optionIndex })

describe('my ride, happy path', () => {
  // 걷기 0.2km ÷ 3.75km/h = 3.2분. 차: 4.8km × 1.3 = 6.24km, 30km/h → 12.48분
  it('idle → choosing → reserved → boarding → onboard → arrived', () => {
    let w = make()
    expect(myView(w)).toEqual({ tag: 'idle' })

    w = act(w, search())
    const v = myView(w)
    if (v.tag !== 'choosing') throw new Error(v.tag)
    expect(v.options).toHaveLength(1)
    const o = v.options[0]
    expect(o.tripId).toBeNull()
    expect(o.spot.id).toBe('A') // 가장 가까운 스팟
    expect(o.walkMin).toBeCloseTo(3.2, 6)
    expect(o.departAt).toBe(70) // 10의 배수 ≥ 60 + 3.2 + 1
    expect(o.joined).toBe(0)
    expect(o.seats).toBe(12)
    expect(o.needed).toBeUndefined()
    expect(o.km).toBeCloseTo(6.24, 6)
    expect(o.rideMin).toBeCloseTo(12.48, 6)
    expect(o.arriveAt).toBeCloseTo(82.48, 6)
    expect(o.fare).toBe(2_500)
    expect(o.soloTaxiFare).toBe(11_600) // 4,800 + 35칸 × 100 = 8,300, 심야 ×1.4 = 11,620

    w = act(w, reserve())
    expect(myView(w)).toMatchObject({ tag: 'reserved', departAt: 70, joined: 1, seats: 12 })
    expect(myView(w)).not.toHaveProperty('needed')
    expect(spotPins(w)).toMatchObject([{ joined: 1, seats: 12, departAt: 70, spot: { id: 'A' } }])
    expect(vehiclePins(w).filter((p) => p.busy)).toHaveLength(1)

    w = tickTo(w, 69.5)
    expect(myView(w).tag).toBe('reserved')
    w = tickTo(w, 70.5)
    expect(myView(w)).toEqual({ tag: 'boarding', spot: spots[0], secondsLeft: 90 }) // 마감 72분

    w = act(w, { type: 'board' })
    const onboard = myView(w)
    if (onboard.tag !== 'onboard') throw new Error(onboard.tag)
    expect(onboard.stopsAhead).toBe(0)
    expect(onboard.arriveAt).toBeCloseTo(70.5 + 12.48, 6) // 다 탔으니 바로 출발
    expect(spotPins(w)).toEqual([])

    w = tickTo(w, 84)
    const arrived = myView(w)
    if (arrived.tag !== 'arrived') throw new Error(arrived.tag)
    // 기사: 스팟 → 집 6.24km + 집 → 핫플 5km × 1.3 = 6.5km, 25.48분
    const pay = driverPay(25.48, DEFAULT_CONFIG)
    expect(arrived.receipt).toMatchObject({ fare: 2_500, costShare: pay, subsidy: pay - 2_500 })
    expect(arrived.receipt.km).toBeCloseTo(6.24, 6)
    expect(w.ledger).toHaveLength(1)
    expect(w.ledger[0]).toMatchObject({ driverPay: pay, fareTotal: 2_500, subsidyTotal: pay - 2_500 })
    expect(w.ledger[0].driverMin).toBeCloseTo(25.48, 6)

    w = act(w, { type: 'reset' })
    expect(myView(w)).toEqual({ tag: 'idle' })
  })

  it('the vehicle drives to the spot, then home with me, then back to the hotspot', () => {
    let w = act(make(), search(), reserve())
    const approachMin = driveMin(0.2 * 1.3)
    w = tickTo(w, 60 + approachMin / 2)
    const halfway = vehiclePins(w).find((p) => p.busy)!
    expect(halfway.pos.lat).toBeCloseTo(north(100).lat, 9)
    w = tickTo(w, 70)
    w = act(w, { type: 'board' })
    w = tickTo(w, 70 + 12.48 + 10)
    expect(myView(w).tag).toBe('arrived')
    const returning = vehiclePins(w).find((p) => p.pos.lat !== C.lat)!
    expect(returning.busy).toBe(false)
    expect(returning.pos.lat).toBeGreaterThan(C.lat)
    expect(returning.pos.lat).toBeLessThan(home.pos.lat)
    w = tickTo(w, 100)
    expect(vehiclePins(w).every((p) => !p.busy && p.pos.lat === C.lat && p.pos.lng === C.lng)).toBe(true)
  })
})

const driveMin = (km: number) => (km / DEFAULT_CONFIG.driveKmh) * 60

describe('cancel and no-show', () => {
  it('cancel removes my empty trip and frees the vehicle', () => {
    let w = act(make(), search(), reserve(), { type: 'cancel' })
    expect(myView(w)).toEqual({ tag: 'cancelled', reason: 'user' })
    expect(spotPins(w)).toEqual([])
    expect(Object.keys(w.trips)).toEqual([])
    w = tickTo(w, 75)
    expect(vehiclePins(w).every((p) => !p.busy && p.pos.lat === C.lat)).toBe(true)
    w = act(w, { type: 'reset' })
    expect(myView(w)).toEqual({ tag: 'idle' })
  })

  it('not boarding by the deadline is a no-show; the third one blocks me', () => {
    let w = make()
    for (let i = 1; i <= 3; i++) {
      w = act(w, search(), reserve())
      w = tickTo(w, w.now + 15)
      expect(myView(w)).toEqual({ tag: 'cancelled', reason: 'noShow' })
      expect(Object.keys(w.trips)).toEqual([]) // 아무도 안 탄 운행은 없어진다
      w = act(w, { type: 'reset' })
      expect(myView(w)).toEqual({ tag: 'idle' })
    }
    w = act(w, search())
    expect(myView(w)).toEqual({ tag: 'blocked' })
    w = act(w, reserve())
    expect(myView(w)).toEqual({ tag: 'blocked' })
  })
})

describe('dispatch rules', () => {
  it('fixedSlot: departs at the next slot even when alone', () => {
    let w = act(make({ dispatch: { kind: 'fixedSlot', everyMin: 15 } }), search())
    expect(myView(w)).toMatchObject({ options: [{ departAt: 75 }] })
    w = tickTo(act(w, reserve()), 74.9)
    expect(myView(w).tag).toBe('reserved')
    w = tickTo(w, 75)
    expect(myView(w).tag).toBe('boarding')
  })

  it('whenFull alone: waits until departAt = now + walk + maxWaitMin', () => {
    let w = act(make({ dispatch: { kind: 'whenFull', minRiders: 2, maxWaitMin: 10 } }), search())
    const v = myView(w)
    if (v.tag !== 'choosing') throw new Error(v.tag)
    expect(v.options[0].departAt).toBeCloseTo(73.2, 6)
    expect(v.options[0].needed).toBe(2)
    w = act(w, reserve())
    expect(myView(w)).toMatchObject({ tag: 'reserved', joined: 1, needed: 2 })
    w = tickTo(w, 73)
    expect(myView(w).tag).toBe('reserved')
    w = tickTo(w, 74)
    const b = myView(w)
    if (b.tag !== 'boarding') throw new Error(b.tag)
    expect(b.secondsLeft).toBeCloseTo((75.2 - 74) * 60, 6)
  })

  it('whenFull: once full it starts as soon as the last rider can walk there', () => {
    let w = act(make({ dispatch: { kind: 'whenFull', minRiders: 1, maxWaitMin: 10 } }), search())
    expect(myView(w)).toMatchObject({ options: [{ needed: 1 }] })
    const v = myView(w)
    if (v.tag !== 'choosing') throw new Error(v.tag)
    expect(v.options[0].departAt).toBeCloseTo(63.2, 6)
    w = tickTo(act(w, reserve()), 63)
    expect(myView(w).tag).toBe('reserved')
    w = tickTo(w, 64)
    const b = myView(w)
    if (b.tag !== 'boarding') throw new Error(b.tag)
    expect(b.secondsLeft).toBeCloseTo((65.2 - 64) * 60, 6)
  })
})

describe('shared trips', () => {
  // 모두 같은 동네로 가니 같은 운행에 합류한다
  const sameWay: DestinationPool = [{ gu: '11440', guName: '마포구', share: 1, cells: [[north(4000).lat, C.lng, 1]] }]
  const crowd = (vehicleKind: Config['vehicleKind'], demandPerHour = 600) => createWorld({
    seed: 3, startAt: 60, hotspot, spots, destinations: sameWay, fakeRiders: true,
    config: { vehicleKind, demandPerHour, dispatch: { kind: 'fixedSlot', everyMin: 30 } },
  })

  for (const kind of ['taxi', 'van'] as const) {
    it(`never seats more than ${SEATS[kind]} in a ${kind}, and fills up to it`, () => {
      let w = crowd(kind)
      let most = 0
      while (w.now < 150) {
        w = reduce(w, { type: 'tick', dtMin: 1 })
        for (const t of Object.values(w.trips)) most = Math.max(most, t.riderIds.length)
      }
      expect(most).toBe(SEATS[kind])
      expect(nightReport(w).served).toBeGreaterThan(SEATS[kind])
    })
  }

  it('I can join an open trip, and my stop is inserted into its route', () => {
    let w = tickTo(crowd('van', 60), 75)
    const pin = spotPins(w)[0]
    const other = w.riders[w.trips[pin.tripId].riderIds[0]]
    w = act(w, search(pin.spot.pos, other.request.dest))
    const v = myView(w)
    if (v.tag !== 'choosing') throw new Error(v.tag)
    const i = v.options.findIndex((o) => o.tripId === pin.tripId)
    expect(v.options[i]).toMatchObject({ joined: pin.joined, walkMin: 0, departAt: 90 })
    w = act(w, reserve(i))
    expect(myView(w)).toMatchObject({ tag: 'reserved', joined: pin.joined + 1, departAt: 90 })
    const trip = w.trips[pin.tripId]
    const me = Object.values(w.riders).find((r) => r.isMe)!
    expect(trip.dropOrder).toContain(me.request.id)
    expect(trip.dropOrder).toHaveLength(trip.riderIds.length)
  })

  it('a trip I cannot walk to before boarding starts is not offered', () => {
    const open = (w: World) => spotPins(w).filter((p) => p.departAt === 90)
    // 그 운행의 스팟에서 남쪽으로 200m (걷기 3.2분) 떨어진 곳에서 부른다. 어느 스팟에 운행이 열렸는지는 상관없다
    const offered = (w: World, pin: ReturnType<typeof spotPins>[number]) => {
      const origin = { lat: pin.spot.pos.lat - 200 / M_PER_DEG, lng: pin.spot.pos.lng }
      const v = myView(act(w, search(origin, { name: '집', pos: north(4000) })))
      return v.tag === 'choosing' ? v.options.map((o) => o.tripId) : []
    }
    const early = tickTo(crowd('van', 60), 86) // 86 + 3.2분 걷기 < 90
    const [pin] = open(early)
    expect(pin).toBeDefined()
    expect(offered(early, pin)).toContain(pin.tripId)
    const late = tickTo(early, 87.5) // 87.5 + 3.2분 > 90
    expect(open(late).map((p) => p.tripId)).toContain(pin.tripId)
    expect(offered(late, pin)).not.toContain(pin.tripId)
  })
})

describe('the quote is the price', () => {
  // 나는 정북 5km 집. 가짜 승객들은 동쪽 3km·북쪽 2.5km 동네로 가서, 그들이 합류하면 내 길이 돌아간다.
  const off: DestinationPool = [{ gu: '11440', guName: '마포구', share: 1, cells: [[offsetM(C, 3000, 2500).lat, offsetM(C, 3000, 2500).lng, 1]] }]
  const config: Partial<Config> = { demandPerHour: 120, noShowRate: 0, maxDetourMin: 15, dispatch: { kind: 'fixedSlot', everyMin: 15 } }

  it('fare and km on the receipt equal the quote, even when others join and my route gets longer', () => {
    let w = createWorld({ seed: 7, startAt: 60, hotspot, spots, destinations: off, config })
    w = act(w, search())
    const v = myView(w)
    if (v.tag !== 'choosing') throw new Error(v.tag)
    const quote = v.options[0]
    expect(quote.tripId).toBeNull()
    expect(quote.km).toBeCloseTo(driveKm(spots[0].pos, home.pos, w.config), 9) // 직행 거리
    expect(quote.fare).toBe(riderFare(quote.km, w.config))

    w = act(w, reserve(0))
    for (let i = 0; i < 90 && myView(w).tag !== 'arrived'; i++) {
      w = reduce(w, { type: 'tick', dtMin: 0.5 })
      if (myView(w).tag === 'boarding') w = act(w, { type: 'board' })
    }
    const done = myView(w)
    if (done.tag !== 'arrived') throw new Error(done.tag)
    const me = Object.values(w.riders).find((r) => r.isMe)!
    const trip = w.trips[(me.status as { tripId: string }).tripId]
    expect(trip.riderIds.length).toBeGreaterThan(1) // 정말 합류가 있었다
    const arrivedAt = (me.status as { at: Min }).at
    expect(arrivedAt).toBeGreaterThan(quote.arriveAt + 1) // 정말 돌아갔다
    expect(arrivedAt).toBeLessThanOrEqual(quote.arriveAt + w.config.maxDetourMin + 1e-9)
    expect(done.receipt.km).toBeCloseTo(quote.km, 9)
    expect(done.receipt.fare).toBe(quote.fare)
  })

  it('every rider on a trip pays for the direct km to their own home', () => {
    let w = createWorld({ seed: 7, startAt: 60, hotspot, spots, destinations: off, config })
    w = tickTo(w, 200)
    expect(w.ledger.length).toBeGreaterThan(0)
    for (const s of w.ledger) {
      for (const r of s.riders) {
        const q = w.riders[r.id].request
        const spot = w.trips[s.tripId].spot
        expect(r.km).toBeCloseTo(driveKm(spot.pos, q.dest.pos, w.config), 9)
        expect(r.fare).toBe(riderFare(r.km, w.config))
      }
    }
  })
})

describe('pooling and giving up', () => {
  const everyHour: Partial<Config> = { dispatch: { kind: 'fixedSlot', everyMin: 60 } } // 다음 출발이 한 시간 뒤

  it('a fake rider whose first option boards later than riderMaxWaitMin reserves nothing, but still counts as a request', () => {
    let w = make({ ...everyHour, demandPerHour: 60 }, true)
    w = tickTo(w, 99) // 가장 이른 출발 120 > 99 + 20
    expect(w.sim.requests).toBeGreaterThan(20)
    expect(Object.keys(w.riders)).toEqual([])
    expect(Object.keys(w.trips)).toEqual([])
    expect(nightReport(w)).toMatchObject({ requests: w.sim.requests, served: 0, matchRate: 0 })
    w = tickTo(w, 105) // 120 ≤ 105 + 20이 되면 예약한다
    expect(Object.keys(w.riders).length).toBeGreaterThan(0)
  })

  it('riderMaxWaitMin is the limit: 61 minutes of patience books the same night', () => {
    const w = tickTo(make({ ...everyHour, demandPerHour: 60, riderMaxWaitMin: 61 }, true), 70)
    expect(Object.keys(w.riders).length).toBeGreaterThan(0)
  })

  it('my own search shows an option however late it is', () => {
    const w = act(make(everyHour), search())
    expect(myView(w)).toMatchObject({ tag: 'choosing', options: [{ departAt: 120 }] })
  })

  // 가짜 승객으로 열린 운행이 있는 밤. 그 운행의 스팟에서, 그들의 집보다 동쪽으로 1.5km 더 간 곳이 집인 사람이 부른다.
  const pooledNight = () => {
    const sameWay: DestinationPool = [{ gu: '11440', guName: '마포구', share: 1, cells: [[north(4000).lat, C.lng, 1]] }]
    const w = tickTo(createWorld({
      seed: 3, startAt: 60, hotspot, spots, destinations: sameWay,
      config: { demandPerHour: 60, maxDetourMin: 5, dispatch: { kind: 'fixedSlot', everyMin: 30 } }, // 5분이면 앞사람들을 늦추며 먼저 내릴 수 없다
    }), 86)
    const [pin] = spotPins(w)
    const farEast: Place = { name: '집', pos: offsetM(north(4000), 1500, 0) }
    const options = (poolPreferMin: number) => {
      const v = myView(reduce({ ...w, config: { ...w.config, poolPreferMin } }, { type: 'search', origin: pin.spot.pos, dest: farEast }))
      if (v.tag !== 'choosing') throw new Error(v.tag)
      return v.options
    }
    return { pin, options }
  }

  it('an option that joins a trip goes first when it arrives within poolPreferMin of the fastest', () => {
    const { pin, options } = pooledNight()
    const plain = options(-1) // 선호 끔: 도착이 이른 순
    expect(plain[0].tripId).toBeNull()
    const pooled = plain.find((o) => o.tripId === pin.tripId)!
    const lag = pooled.arriveAt - plain[0].arriveAt
    expect(lag).toBeGreaterThan(1) // 합류 쪽이 정말 더 늦다
    expect(lag).toBeLessThan(5)

    expect(options(5)[0].tripId).toBe(pin.tripId)
    expect(options(lag + 0.01)[0].tripId).toBe(pin.tripId)
    expect(options(lag - 0.01)[0].tripId).toBeNull() // 한계 밖이면 그대로
    expect(options(5).map((o) => o.tripId).sort()).toEqual(plain.map((o) => o.tripId).sort()) // 순서만 바뀐다
  })
})

/** 기본 데이터보다 큰 가짜 동네: 스팟 30개, 구 25개 × 격자 200개 */
function bigTown(): { spots: Spot[]; destinations: DestinationPool } {
  const spots: Spot[] = Array.from({ length: 30 }, (_, i) => {
    const a = (i / 30) * 2 * Math.PI
    const r = 100 + (i % 3) * 120
    return { id: `s${i}`, name: `스팟 ${i}`, pos: { lat: C.lat + (r * Math.sin(a)) / M_PER_DEG, lng: C.lng + (r * Math.cos(a)) / (M_PER_DEG * 0.79) }, safety: i % 2 ? ['cctv'] : [] }
  })
  const destinations: DestinationPool = Array.from({ length: 25 }, (_, g) => {
    const a = (g / 25) * 2 * Math.PI
    const d = 3000 + (g % 5) * 2500
    return {
      gu: `${g}`, guName: `${g}구`, share: 1 + (g % 4),
      cells: Array.from({ length: 200 }, (_, c) => [C.lat + (d * Math.sin(a) + (c % 20) * 250) / M_PER_DEG, C.lng + (d * Math.cos(a) + Math.floor(c / 20) * 250) / (M_PER_DEG * 0.79), 1 + (c % 7)] as [number, number, number]),
    }
  })
  return { spots, destinations }
}

function fullNight(seed: number, config: Partial<Config> = {}): World {
  let w = createWorld({ seed, startAt: 30, hotspot: { ...hotspot, radiusM: 300 }, ...bigTown(), config: { demandPerHour: 120, ...config } })
  while (w.now < 240) w = reduce(w, { type: 'tick', dtMin: 1 })
  return w
}

describe('a full night', () => {
  it('runs 00:30 → 04:00 at 120 requests/h in under 2 s', () => {
    const t0 = performance.now()
    const w = fullNight(11)
    const ms = performance.now() - t0
    console.log(`full night: ${ms.toFixed(0)} ms, ${JSON.stringify(nightReport(w))}`)
    expect(ms).toBeLessThan(2_000)
    expect(nightReport(w).served).toBeGreaterThan(0)
  })

  for (const dispatch of [{ kind: 'fixedSlot', everyMin: 10 }, { kind: 'whenFull', minRiders: 4, maxWaitMin: 10 }] as const) {
    it(`settlements and report add up exactly (${dispatch.kind})`, () => {
      const w = fullNight(5, { dispatch })
      expect(w.ledger.length).toBeGreaterThan(0)
      for (const s of w.ledger) {
        expect(s.driverPay).toBe(driverPay(s.driverMin, w.config))
        expect(s.riders.reduce((a, r) => a + r.costShare, 0)).toBe(s.driverPay)
        expect(s.riders.reduce((a, r) => a + r.fare, 0)).toBe(s.fareTotal)
        expect(s.riders.reduce((a, r) => a + r.subsidy, 0)).toBe(s.subsidyTotal)
        expect(s.subsidyTotal).toBe(s.driverPay - s.fareTotal)
        for (const r of s.riders) expect(r.fare).toBe(riderFare(r.km, w.config))
        expect(s.riders.length).toBeLessThanOrEqual(SEATS[w.config.vehicleKind])
      }
      const rep = nightReport(w)
      expect(rep.driverPayTotal).toBe(driverPay(3 * 210, w.config))
      expect(rep.subsidyTotal).toBe(rep.driverPayTotal - rep.fareTotal)
      expect(rep.matchRate).toBeCloseTo(rep.served / (rep.requests - rep.noShows), 12)
      expect(rep.ridersPerVehicleHour).toBeCloseTo(rep.served / (3 * 3.5), 12)
      expect(rep.served + rep.noShows).toBeLessThanOrEqual(rep.requests)
      expect(rep.noShows).toBeGreaterThan(0)
      expect(rep.avgWalkMin).toBeLessThanOrEqual(w.config.maxWalkMin)
    })
  }
})

describe('delay limit against the quote', () => {
  for (const dispatch of [{ kind: 'fixedSlot', everyMin: 10 }, { kind: 'whenFull', minRiders: 4, maxWaitMin: 10 }] as const) {
    it(`nobody arrives later than their own quote + maxDetourMin (${dispatch.kind}, seeds 1-3, 3 vans)`, () => {
      let late = 0 // 견적보다 1분 넘게 늦은 승객 = 한도가 실제로 쓰였다
      let joined = 0
      for (const seed of [1, 2, 3]) {
        const w = fullNight(seed, { demandPerHour: 60, dispatch })
        for (const [id, r] of Object.entries(w.riders)) {
          if (r.status.tag !== 'dropped') continue
          const over = r.status.at - w.sim.quotes[id]
          expect(over).toBeLessThanOrEqual(w.config.maxDetourMin + 1e-9)
          if (over > 1) late++
        }
        joined += w.ledger.filter((s) => s.riders.length > 1).length
      }
      expect(joined).toBeGreaterThan(0)
      expect(late).toBeGreaterThan(0)
    })
  }
})

describe('determinism and purity', () => {
  const script = (seed: number) => {
    let w = make({}, true, seed, { radiusM: 150 })
    w = tickTo(w, 70)
    w = act(w, search(), reserve())
    for (let i = 0; i < 40; i++) {
      w = reduce(w, { type: 'tick', dtMin: 0.5 })
      if (myView(w).tag === 'boarding') w = act(w, { type: 'board' })
    }
    return w
  }

  it('same seed and actions give deep-equal worlds; another seed does not', () => {
    const a = script(1)
    expect(script(1)).toEqual(a)
    expect(script(2)).not.toEqual(a)
    expect(Object.keys(a.riders).length).toBeGreaterThan(1)
  })

  it('reduce never mutates its input', () => {
    const deepFreeze = <T>(x: T): T => {
      if (x && typeof x === 'object' && !Object.isFrozen(x)) {
        Object.freeze(x)
        for (const v of Object.values(x)) deepFreeze(v)
      }
      return x
    }
    let w = tickTo(make({}, true, 4, { radiusM: 150 }), 66)
    const steps: Action[] = [search(), reserve(), { type: 'tick', dtMin: 5 }, { type: 'tick', dtMin: 0.5 }, { type: 'board' }, { type: 'tick', dtMin: 30 }, { type: 'reset' }, search(), reserve(), { type: 'cancel' }]
    for (const a of steps) {
      const before = structuredClone(w)
      const next = reduce(deepFreeze(w), a)
      expect(next).not.toBe(w)
      expect(w).toEqual(before)
      w = next
    }
    expect(w.ledger.length).toBeGreaterThan(0)
  })
})

it('a broken tick (NaN, Infinity, negative) does not move the clock or hang', () => {
  const w = make({}, true)
  for (const dtMin of [NaN, Infinity, -5]) expect(reduce(w, { type: 'tick', dtMin }).now).toBe(60)
})

it('taxiFare uses the night surcharge at departure time', () => {
  expect(taxiFare(6.24, 0, 70, DEFAULT_CONFIG)).toBe(11_600)
})
