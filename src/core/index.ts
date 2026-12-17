// 공개 API 계약. 화면과 scripts/score.ts는 이 파일의 이름만 쓴다.
// 구현은 같은 폴더의 다른 파일에 두고 여기서 다시 내보낸다. 이름과 시그니처는 바꾸지 않는다.
import type { Config } from './config.ts'
import type {
  DestinationPool, Hotspot, LatLng, Min, Place, Rider, Settlement, Spot, Trip, Won,
} from './types.ts'
import type { Sim } from './world.ts'

export type * from './types.ts'
export { DEFAULT_CONFIG, SEATS } from './config.ts'
export type { Config } from './config.ts'

/** 시뮬레이션 전체 상태. 구현이 필드를 더해도 된다. reduce는 순수 함수라 새 객체를 돌려준다. */
export type World = {
  now: Min
  config: Config
  hotspot: Hotspot
  spots: Spot[]
  riders: Record<string, Rider>
  trips: Record<string, Trip>
  ledger: Settlement[]
  destinations: DestinationPool // 가짜 승객 목적지 분포 (바뀌지 않아 복사하지 않는다)
  sim: Sim // 구현 내부 상태 (차, 운행 진행, 난수, 내 화면 흐름). 화면은 selector만 쓴다
}

export type Action =
  | { type: 'tick'; dtMin: number } // 시계를 dtMin만큼 진행 (가짜 승객 생성, 출발, 하차, 노쇼 처리)
  | { type: 'search'; origin: LatLng; dest: Place } // 나의 호출 → myView가 'choosing'
  | { type: 'reserve'; optionIndex: number } // 제안 중 하나 예약 → 'reserved'
  | { type: 'board' } // 차에 탐 → 'onboard'
  | { type: 'cancel' } // 내 예약 취소 → 'cancelled'
  | { type: 'reset' } // 도착·취소 화면에서 처음으로 → 'idle' (노쇼 횟수는 유지)

export type WorldInit = {
  seed: number
  startAt: Min
  hotspot: Hotspot
  spots: Spot[]
  destinations: DestinationPool
  config?: Partial<Config>
  fakeRiders?: boolean // 기본 true. false면 나 혼자만 있는 세계
}

export type SpotPin = { spot: Spot; tripId: string; joined: number; seats: number; departAt: Min }
export type VehiclePin = { id: string; pos: LatLng; busy: boolean }

/** 하룻밤 결과. kpi.ts와 발표 숫자가 여기서 나온다. */
export type NightReport = {
  requests: number
  served: number // 집에 내린 승객
  noShows: number
  matchRate: number // served ÷ (requests − noShows)
  avgWalkMin: number
  avgWaitMin: number // 예약 → 출발
  ridersPerVehicleHour: number
  driverPayTotal: Won // 교대 전체(대기 시간 포함) 기사 지급액
  fareTotal: Won
  subsidyTotal: Won // driverPayTotal − fareTotal
  subsidyPerRider: Won
}

// createWorld(init): World, reduce(world, action): World
export { createWorld, reduce } from './world.ts'
// myView(world): MyView, spotPins(world): SpotPin[], vehiclePins(world): VehiclePin[], nightReport(world): NightReport
export { myView, nightReport, spotPins, vehiclePins } from './view.ts'

// 돈 계산: taxiFare(km, min, at, cfg), riderFare(km, cfg), driverPay(min, cfg), settle(tripId, driverMin, kms, cfg)
export { driverPay, riderFare, settle, taxiFare } from './money.ts'
