import type { Config } from './config.ts'
import type { LatLng } from './types.ts'

const EARTH_KM = 6371.0088
const M_PER_DEG = (EARTH_KM * 1000 * Math.PI) / 180
const rad = (deg: number) => (deg * Math.PI) / 180

export function haversineKm(a: LatLng, b: LatLng): number {
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2
  return 2 * EARTH_KM * Math.asin(Math.sqrt(h))
}

/** 걷기는 직선거리 */
export const walkMin = (a: LatLng, b: LatLng, cfg: Config) => (haversineKm(a, b) / cfg.walkKmh) * 60
/** 차는 직선거리 × detourFactor */
export const driveKm = (a: LatLng, b: LatLng, cfg: Config) => haversineKm(a, b) * cfg.detourFactor
export const driveMin = (km: number, cfg: Config) => (km / cfg.driveKmh) * 60

/** from에서 stops를 차례로 들를 때 stops[i]까지 누적 km */
export function cumKm(from: LatLng, stops: LatLng[], cfg: Config): number[] {
  let km = 0
  let at = from
  return stops.map((s) => {
    km += driveKm(at, s, cfg)
    at = s
    return km
  })
}

export const lerp = (a: LatLng, b: LatLng, f: number): LatLng => ({
  lat: a.lat + (b.lat - a.lat) * f,
  lng: a.lng + (b.lng - a.lng) * f,
})

/** p에서 동쪽으로 eastM, 북쪽으로 northM 미터 */
export const offsetM = (p: LatLng, eastM: number, northM: number): LatLng => ({
  lat: p.lat + northM / M_PER_DEG,
  lng: p.lng + eastM / (M_PER_DEG * Math.cos(rad(p.lat))),
})
