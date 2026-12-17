import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, driverPay, riderFare, settle, taxiFare } from './index.ts'
import type { Config } from './index.ts'

// 이 파일의 숫자는 여기 적은 값으로만 나온다. DEFAULT_CONFIG의 요금을 바꿔도 깨지지 않는다.
const cfg: Config = {
  ...DEFAULT_CONFIG,
  pricing: { driverMultiplier: 1.5, taxiRevenuePerHour: 30_000, riderWonPerKm: 400, roundWon: 100 },
  taxi: {
    baseWon: 4_800, baseKm: 1.6, stepWon: 100, stepM: 131,
    night: [{ from: -120, to: -60, rate: 0.2 }, { from: -60, to: 120, rate: 0.4 }, { from: 120, to: 240, rate: 0.2 }],
  },
}

describe('money', () => {
  it('driverPay: 1.5 × 30,000원/h', () => {
    expect(driverPay(60, cfg)).toBe(45_000)
    expect(driverPay(25.48, cfg)).toBe(19_110)
  })

  it('riderFare: 400원/km, 100원 단위 반올림', () => {
    expect(riderFare(10, cfg)).toBe(4_000)
    expect(riderFare(6.24, cfg)).toBe(2_500) // 2,496
    expect(riderFare(7.125, cfg)).toBe(2_900) // 2,850 → 올림
  })

  it('taxiFare: 기본 1.6km 4,800원, 131m마다 100원, 심야할증 [from, to)', () => {
    expect(taxiFare(1.0, 0, 300, cfg)).toBe(4_800)
    expect(taxiFare(2.95, 0, 300, cfg)).toBe(5_800) // 1,350m → 10칸
    expect(taxiFare(2.95, 0, 60, cfg)).toBe(8_100) // ×1.4 = 8,120
    expect(taxiFare(2.95, 0, -90, cfg)).toBe(7_000) // ×1.2 = 6,960
    expect(taxiFare(2.95, 0, 120, cfg)).toBe(7_000) // 120은 0.4 구간이 아니라 0.2 구간
    expect(taxiFare(2.95, 0, 240, cfg)).toBe(5_800) // 할증 끝
  })

  it('settle: 거리 비례 분담, 합계가 정확히 맞는다', () => {
    const s = settle('t1', 40, [
      { id: 'a', km: 2, soloTaxiFare: 9_000 },
      { id: 'b', km: 3, soloTaxiFare: 10_000 },
      { id: 'c', km: 5, soloTaxiFare: 12_000 },
    ], cfg)
    expect(s.driverPay).toBe(30_000)
    expect(s.riders.map((r) => r.costShare)).toEqual([6_000, 9_000, 15_000])
    expect(s.riders.map((r) => r.fare)).toEqual([800, 1_200, 2_000])
    expect(s.riders.map((r) => r.subsidy)).toEqual([5_200, 7_800, 13_000])
    expect(s.riders[2].soloTaxiFare).toBe(12_000)
    expect(s.fareTotal).toBe(4_000)
    expect(s.subsidyTotal).toBe(26_000)
  })

  it('settle: 나머지는 최대잉여법으로 나눠 합이 driverPay와 같다', () => {
    const s = settle('t1', 4 / 3, [{ id: 'a', km: 1, soloTaxiFare: 0 }, { id: 'b', km: 2, soloTaxiFare: 0 }], cfg)
    expect(s.driverPay).toBe(1_000)
    expect(s.riders.map((r) => r.costShare)).toEqual([333, 667])
    const odd = settle('t2', 7.77, [1.1, 2.3, 0.7, 4.9].map((km, i) => ({ id: `${i}`, km, soloTaxiFare: 0 })), cfg)
    expect(odd.riders.reduce((a, r) => a + r.costShare, 0)).toBe(odd.driverPay)
    expect(odd.riders.reduce((a, r) => a + r.subsidy, 0)).toBe(odd.subsidyTotal)
    expect(odd.subsidyTotal).toBe(odd.driverPay - odd.fareTotal)
  })

  it('settle: 보조금은 음수가 될 수 있다 (남는 돈)', () => {
    const s = settle('t1', 1, [{ id: 'a', km: 10, soloTaxiFare: 0 }], cfg)
    expect(s.riders[0].subsidy).toBe(750 - 4_000)
    expect(s.subsidyTotal).toBe(-3_250)
  })
})
