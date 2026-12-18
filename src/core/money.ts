import type { Config } from './config.ts'
import type { Min, Settlement, Won } from './types.ts'

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

/** 서울 택시 미터 요금 (심야할증 포함). at = 출발 시각.
 *  기본요금이 baseKm까지, 그 뒤 stepM을 다 달릴 때마다 stepWon. 시간요금은 아직 없다. */
export function taxiFare(km: number, _min: number, at: Min, cfg: Config): Won {
  const t = cfg.taxi
  const meter = t.baseWon + Math.floor((Math.max(0, km - t.baseKm) * 1000) / t.stepM) * t.stepWon
  const rate = t.night.find((n) => n.from <= at && at < n.to)?.rate ?? 0
  return Math.round((meter * (1 + rate)) / 100) * 100
}

/** 승객 요금 = 기본요금(baseKm까지) + 그 뒤 km당 요금. 거리 요금만 roundWon 단위 반올림 */
export function fareParts(km: number, cfg: Config): { base: Won; distance: Won } {
  const { baseWon, baseKm, perKmWon, roundWon } = cfg.pricing
  return { base: baseWon, distance: Math.round((Math.max(0, km - baseKm) * perKmWon) / roundWon) * roundWon }
}

export function riderFare(km: number, cfg: Config): Won {
  const { base, distance } = fareParts(km, cfg)
  return base + distance
}

/** 취소·노쇼 수수료. minSinceCall = 호출하고 지난 분 */
export function cancelFee(fare: Won, minSinceCall: number, noShow: boolean, cfg: Config): Won {
  const f = cfg.fees
  const share = noShow ? f.noShowShare : minSinceCall <= f.freeCancelMin ? 0 : f.lateCancelShare
  return Math.round((fare * share) / cfg.pricing.roundWon) * cfg.pricing.roundWon
}

/** 기사 지급액 = driverMultiplier × taxiRevenuePerHour × min/60 */
export function driverPay(min: number, cfg: Config): Won {
  const { driverMultiplier, taxiRevenuePerHour } = cfg.pricing
  return Math.round((driverMultiplier * taxiRevenuePerHour * min) / 60)
}

/** total(정수)을 weights 비율로 나눈 정수들. 최대잉여법이라 합이 정확히 total이다. */
function apportion(total: number, weights: number[]): number[] {
  const w = sum(weights) > 0 ? weights : weights.map(() => 1)
  const raw = w.map((x) => (total * x) / sum(w))
  const out = raw.map((x) => Math.floor(x))
  const byRemainder = raw.map((_, i) => i).sort((a, b) => raw[b] - out[b] - (raw[a] - out[a]) || a - b)
  for (let left = total - sum(out), j = 0; left > 0; left--, j++) out[byRemainder[j % out.length]]++
  return out
}

/** 운행 1건 정산. kms = 승객별 요금 기준 거리 (출발지 → 도착지).
 *  costShare_i = driverPay × km_i / Σkm (합이 driverPay와 정확히 같게), subsidy_i = costShare_i − fare_i */
export function settle(
  tripId: string,
  driverMin: number,
  kms: { id: string; km: number; soloTaxiFare: Won }[],
  cfg: Config,
): Settlement {
  const pay = driverPay(driverMin, cfg)
  const shares = apportion(pay, kms.map((k) => k.km))
  const riders = kms.map((k, i) => {
    const { base, distance } = fareParts(k.km, cfg)
    const fare = base + distance
    return { id: k.id, km: k.km, fare, baseFare: base, distanceFare: distance, costShare: shares[i], subsidy: shares[i] - fare, soloTaxiFare: k.soloTaxiFare }
  })
  const fareTotal = sum(riders.map((r) => r.fare))
  return { tripId, driverMin, driverPay: pay, riders, fareTotal, subsidyTotal: pay - fareTotal }
}
