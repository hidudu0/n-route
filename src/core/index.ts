// 공개 API 계약. 화면과 scripts/score.ts는 이 파일의 이름만 쓴다.
// 구현은 같은 폴더의 다른 파일에 두고 여기서 다시 내보낸다. 이름과 시그니처는 바꾸지 않는다.
import type { Config } from './config.ts'
import type {
  DestinationPool, Hotspot, LatLng, Min, MyView, Place, Rider, Settlement, Spot, Trip, Won,
} from './types.ts'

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

const todo = (name: string): never => { throw new Error(`not implemented: ${name}`) }

export function createWorld(_init: WorldInit): World { return todo('createWorld') }
export function reduce(_world: World, _action: Action): World { return todo('reduce') }
export function myView(_world: World): MyView { return todo('myView') }
export function spotPins(_world: World): SpotPin[] { return todo('spotPins') }
export function vehiclePins(_world: World): VehiclePin[] { return todo('vehiclePins') }
export function nightReport(_world: World): NightReport { return todo('nightReport') }

/** 서울 택시 미터 요금 (심야할증 포함). at = 출발 시각 */
export function taxiFare(_km: number, _min: number, _at: Min, _cfg: Config): Won { return todo('taxiFare') }
/** 승객 요금 = 탄 거리 × km당 요금, roundWon 단위 반올림 */
export function riderFare(_km: number, _cfg: Config): Won { return todo('riderFare') }
/** 기사 지급액 = driverMultiplier × taxiRevenuePerHour × min/60 */
export function driverPay(_min: number, _cfg: Config): Won { return todo('driverPay') }
/** 운행 1건 정산. kms = 승객별 탄 거리 */
export function settle(_tripId: string, _driverMin: number, _kms: { id: string; km: number; soloTaxiFare: Won }[], _cfg: Config): Settlement { return todo('settle') }
