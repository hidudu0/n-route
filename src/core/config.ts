import type { DispatchRule, VehicleKind } from './types.ts'

// 바뀔 수 있는 결정은 전부 여기 한 곳에 둔다. 멘토링 뒤에는 이 파일만 고친다.

export const SEATS: Record<VehicleKind, number> = { taxi: 4, van: 12 }

export type Config = {
  vehicleKind: VehicleKind
  fleetSize: number
  dispatch: DispatchRule
  maxWalkMin: number
  walkKmh: number
  driveKmh: number
  detourFactor: number // 직선거리 → 도로거리
  boardingGraceMin: number
  maxNoShows: number
  maxDetourMin: number // 새 승객을 태울 때 기존 승객이 늦어져도 되는 한도
  maxRideRatio: number // 내 탑승 시간 ≤ 직행 × 이 값 + 5분
  demandPerHour: number
  noShowRate: number
  pricing: {
    driverMultiplier: number
    taxiRevenuePerHour: number
    riderWonPerKm: number
    roundWon: number
  }
  taxi: {
    baseWon: number
    baseKm: number
    stepWon: number
    stepM: number
    night: { from: number; to: number; rate: number }[] // 분 (토 00:00 기준, 전날 22시 = -120)
  }
}

export const DEFAULT_CONFIG: Config = {
  vehicleKind: 'van', // 예선안: 13인승 이하 승합. 멘토링(12/18 19:30) 뒤 확정
  fleetSize: 3, // 예선안 실증: 승합 3대
  dispatch: { kind: 'fixedSlot', everyMin: 10 }, // 미정. scripts/kpi.ts가 규칙끼리 비교한다
  maxWalkMin: 5, // 회의 7번
  walkKmh: 3.75, // Uber 250m = 4분
  driveKmh: 30, // 가정. 카카오 경로가 있으면 그 값을 쓴다
  detourFactor: 1.3, // 가정
  boardingGraceMin: 2, // Uber: 차 도착 뒤 2분
  maxNoShows: 3, // 회의 8번
  maxDetourMin: 10, // 가정
  maxRideRatio: 1.5, // 가정
  demandPerHour: 40, // 가정. kpi.ts가 여러 값으로 돌린다
  noShowRate: 0.05, // 가정
  pricing: {
    driverMultiplier: 1.5, // 기사 = 같은 시간 택시로 벌 돈 × 1.5 (12/18 결정)
    taxiRevenuePerHour: 30_000, // TODO(research): 서울 택시 심야 시간당 수입 출처 확인 후 교체
    riderWonPerKm: 400, // 승객 = 탄 거리 비례. 10km = 4,000원 (예선 요금과 맞춤)
    roundWon: 100,
  },
  taxi: {
    // TODO(research): 서울 택시 요금 현행값 확인
    baseWon: 4_800,
    baseKm: 1.6,
    stepWon: 100,
    stepM: 131,
    night: [
      { from: -120, to: -60, rate: 0.2 },
      { from: -60, to: 120, rate: 0.4 },
      { from: 120, to: 240, rate: 0.2 },
    ],
  },
}
