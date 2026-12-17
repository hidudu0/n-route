import { SEATS } from './config.ts'
import { cumKm, driveMin, walkMin } from './geo.ts'
import type { NightReport, SpotPin, VehiclePin, World } from './index.ts'
import { driverPay } from './money.ts'
import { startOf } from './plan.ts'
import type { Min, MyView, Rider, Trip } from './types.ts'
import { posAt } from './world.ts'

export function myView(w: World): MyView {
  const me = w.sim.me
  switch (me.tag) {
    case 'idle':
    case 'blocked':
      return { tag: me.tag }
    case 'choosing':
      return { tag: 'choosing', options: me.options }
    case 'rider':
      return riderView(w, w.riders[me.riderId])
  }
}

function riderView(w: World, r: Rider): MyView {
  const cfg = w.config
  const st = r.status
  switch (st.tag) {
    case 'reserved': {
      const trip = w.trips[st.tripId]
      return {
        tag: 'reserved', spot: trip.spot, walkMin: walkMin(r.request.origin, trip.spot.pos, cfg), departAt: startOf(w, trip),
        joined: trip.riderIds.length, seats: SEATS[cfg.vehicleKind],
        ...(cfg.dispatch.kind === 'whenFull' ? { needed: cfg.dispatch.minRiders } : {}),
      }
    }
    case 'boarding':
      return { tag: 'boarding', spot: w.trips[st.tripId].spot, secondsLeft: (st.deadline - w.now) * 60 }
    case 'onboard':
      return { tag: 'onboard', ...eta(w, w.trips[st.tripId], r.request.id) }
    case 'dropped':
      return { tag: 'arrived', receipt: st.receipt }
    case 'noShow':
      return { tag: 'cancelled', reason: 'noShow' }
    case 'cancelled':
      return { tag: 'cancelled', reason: 'user' }
  }
}

/** 내 앞에 남은 하차 수와 도착 시각. 아직 스팟이면 마감에 탄 사람만 태우고 떠난다고 본다. */
function eta(w: World, trip: Trip, riderId: string): { stopsAhead: number; arriveAt: Min } {
  const run = w.sim.runs[trip.id]
  if (run.phase === 'riding') {
    const i = run.drops.findIndex((d) => d.riderId === riderId)
    return { stopsAhead: i - run.next, arriveAt: run.drops[i].at }
  }
  const aboard = trip.dropOrder.filter((id) => w.riders[id].status.tag === 'onboard')
  const i = aboard.indexOf(riderId)
  const km = cumKm(trip.spot.pos, aboard.map((id) => w.riders[id].request.dest.pos), w.config)
  const leaveAt = run.phase === 'boarding' ? run.deadline : w.now
  return { stopsAhead: i, arriveAt: leaveAt + driveMin(km[i], w.config) }
}

/** 아직 떠나지 않았고 자리가 남은 운행 */
export function spotPins(w: World): SpotPin[] {
  const seats = SEATS[w.config.vehicleKind]
  return Object.values(w.trips)
    .filter((t) => !t.departed && t.riderIds.length < seats)
    .map((t) => ({ spot: t.spot, tripId: t.id, joined: t.riderIds.length, seats, departAt: startOf(w, t) }))
}

/** busy = 끝나지 않은 운행이 잡혀 있다 (빈 차로 핫플에 돌아가는 중이면 false) */
export function vehiclePins(w: World): VehiclePin[] {
  const busy = new Set(Object.values(w.trips).filter((t) => w.sim.runs[t.id].phase !== 'done').map((t) => t.vehicleId))
  return Object.values(w.sim.vehicles).map((v) => ({ id: v.id, pos: posAt(v.legs, w.now, w.hotspot.center), busy: busy.has(v.id) }))
}

export function nightReport(w: World): NightReport {
  const cfg = w.config
  const riders = Object.values(w.riders)
  const served = riders.flatMap((r) => (r.status.tag === 'dropped' ? [{ r, s: r.status }] : []))
  const noShows = riders.filter((r) => r.status.tag === 'noShow').length
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
  const shiftMin = w.now - w.sim.startAt
  const driverPayTotal = driverPay(cfg.fleetSize * shiftMin, cfg)
  const fareTotal = served.reduce((a, x) => a + x.s.receipt.fare, 0)
  const subsidyTotal = driverPayTotal - fareTotal
  const denom = w.sim.requests - noShows
  return {
    requests: w.sim.requests,
    served: served.length,
    noShows,
    matchRate: denom > 0 ? served.length / denom : 0,
    avgWalkMin: avg(served.map(({ r, s }) => walkMin(r.request.origin, w.trips[s.tripId].spot.pos, cfg))),
    avgWaitMin: avg(served.map(({ r, s }) => startOf(w, w.trips[s.tripId]) - r.request.at)),
    ridersPerVehicleHour: shiftMin > 0 ? served.length / (cfg.fleetSize * (shiftMin / 60)) : 0,
    driverPayTotal,
    fareTotal,
    subsidyTotal,
    subsidyPerRider: served.length ? Math.round(subsidyTotal / served.length) : 0,
  }
}
