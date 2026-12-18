// Owly core types. 화면(UI)은 World를 받아 selector로 그리기만 한다.
// 시간은 모두 "토요일 00:00부터 지난 분" (금요일 밤 01:05 = 65). 돈은 원.

export type Min = number
export type Won = number
export type LatLng = { lat: number; lng: number }

export type Place = { name: string; pos: LatLng }

export type SafetyTag = 'cctv' | 'streetlight' | 'safeRoute' | 'open24h'

/** 만남 스팟 후보. data/spots.json */
export type Spot = { id: string; name: string; pos: LatLng; safety: SafetyTag[] }

/** 출발 핫플. data/hotspots.json */
export type Hotspot = { id: string; name: string; center: LatLng; dongCode: string; radiusM: number }

/** 가짜 승객 목적지 분포. data/destinations.json
 *  share = 핫플에 01~03시 머문 사람 중 이 구에 사는 비율 (생활인구 OD, 금·토 밤)
 *  cells = 이 구의 250m 격자 [위도, 경도, 01~03시 인구] (= 주거 분포) */
export type DestinationPool = { gu: string; guName: string; share: number; cells: [number, number, number][] }[]

export type VehicleKind = 'taxi' | 'van'

/** 배차 규칙은 아직 미정(12/18). 시뮬레이션으로 비교한 뒤 하나를 고른다. */
export type DispatchRule =
  | { kind: 'fixedSlot'; everyMin: number } // 정해진 시각에 출발, 모인 인원 무관
  | { kind: 'whenFull'; minRiders: number; maxWaitMin: number } // N명 모이면 출발, 늦어도 maxWaitMin 뒤 출발
  | { kind: 'gather'; windowMin: number; minRiders: number } // 확정안: 첫 호출부터 windowMin 동안 모으고(자리가 차면 바로), minRiders 미만이면 매칭 실패

export type Request = { id: string; origin: LatLng; dest: Place; at: Min }

/** 한 대가 한 스팟에서 출발해 여러 집을 도는 운행 */
export type Trip = {
  id: string
  spot: Spot
  createdAt: Min
  departAt: Min // whenFull이면 "늦어도" 시각
  vehicleId: string // '' = 아직 차가 안 붙음 (gather 규칙에서 모으는 중)
  riderIds: string[]
  dropOrder: string[] // riderIds를 하차 순서대로
  departed: boolean
}

export type RiderStatus =
  | { tag: 'reserved'; tripId: string } // 스팟으로 걷는 중이거나 기다리는 중
  | { tag: 'boarding'; tripId: string; deadline: Min } // 차 도착, deadline 전에 타야 함
  | { tag: 'onboard'; tripId: string }
  | { tag: 'dropped'; tripId: string; at: Min; receipt: Receipt }
  | { tag: 'noShow'; tripId: string; fee: Won }
  | { tag: 'cancelled'; fee: Won }
  | { tag: 'unmatched' } // 모으는 시간 안에 최소 인원이 안 모임. 요금 없음

export type Rider = { request: Request; status: RiderStatus; isMe: boolean }

/** 스팟 제안 하나. 화면에 1~3개 뜬다. */
export type Proposal = {
  tripId: string | null // null이면 새 운행을 연다
  spot: Spot
  walkMin: number
  departAt: Min
  joined: number // 이미 예약한 인원
  seats: number
  needed?: number // whenFull 규칙일 때만
  rideMin: number
  arriveAt: Min // 집 도착 예정
  km: number // 내 출발지에서 도착지까지 도로 추정 거리. 요금·영수증 기준이라 예약 뒤에도 안 바뀐다
  fare: Won
  soloTaxiFare: Won
}

/** 승객 1명 영수증. baseFare + distanceFare = fare */
export type Receipt = {
  km: number; fare: Won; baseFare: Won; distanceFare: Won
  costShare: Won; subsidy: Won; soloTaxiFare: Won
  spotName: string; boardAt: Min; dropAt: Min
}

/** 운행 1건 정산.
 *  driverPay = 기사 배수(1.5) × 같은 시간 택시 시간당 수입 × driverMin/60
 *  fare_i = 기본요금(4km까지) + 그 뒤 km당 요금. 거리는 내 출발지 → 도착지. 예약할 때 견적과 같다
 *  costShare_i = driverPay × km_i / Σkm,  subsidy_i = costShare_i − fare_i
 *  driverPay = Σfare + subsidyTotal 이 항상 성립한다 (음수 subsidy = 남는 돈) */
export type Settlement = {
  tripId: string
  driverMin: number // 출발 → 마지막 하차 → 핫플 복귀
  driverPay: Won
  riders: ({ id: string } & Omit<Receipt, 'spotName' | 'boardAt' | 'dropAt'>)[]
  fareTotal: Won
  subsidyTotal: Won
}

export type VehicleInfo = { id: string; plate: string; driver: string } // 데모용 예시 값

/** 타고 가는 동안 경유 목록 한 줄 */
export type Stop = { kind: 'board' | 'drop'; label: string; at: Min; me: boolean; done: boolean }

/** 화면 하나 = 이 값 하나. 05_UI_시안 A의 장면 순서 */
export type MyView =
  | { tag: 'idle' } // 1 호출 전
  | { tag: 'quote'; dest: Place; km: number; fare: Won; totalMin: number; arriveAt: Min; taxi: { fare: Won; min: number }; bus: { fare: Won; reachesHome: false } } // 1 요금 비교
  | { tag: 'noService' } // 250m 안 승차 지점이나 빈 차가 없음
  | { tag: 'searching'; dest: Place; elapsedSec: number; maxSec: number; found: number; needed: number; freeCancelSec: number } // 2 같이 갈 사람 찾기
  | { tag: 'walking'; spot: Spot; distM: number; walkMin: number; vehicle: VehicleInfo | null; vehicleInMin: number | null; boardAt: Min; leaveNow: boolean; riders: number; cancelFee: Won } // 3 승차 지점까지 걷기
  | { tag: 'boarding'; spot: Spot; vehicle: VehicleInfo | null; secondsLeft: number; cancelFee: Won } // 3 차 도착, 2분 안에 타기
  | { tag: 'onboard'; riders: number; arriveAt: Min; rideMin: number; stopsAhead: number; stops: Stop[] } // 4 타고 가기
  | { tag: 'arrived'; receipt: Receipt } // 5 내리고 결제
  | { tag: 'unmatched'; dest: Place } // 7분 안에 최소 인원이 안 모임
  | { tag: 'cancelled'; reason: 'user' | 'noShow'; fee: Won; noShows: number }
  | { tag: 'blocked'; noShows: number } // 노쇼 maxNoShows회
