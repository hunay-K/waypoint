import type { LonLat } from './airport/graph'

/**
 * operational은 실제 자료로 만들어 이착륙까지 확인한 공항, synthetic은 가상의 섬에 만든 거점, pending은 아직 확인하지 않은 공항이다.
 * pending인 공항은 지도에 남기고 그 공항을 오가는 의뢰는 닫는다.
 */
export type AirportCheck = 'operational' | 'synthetic' | 'pending'
export interface Airport { id: string; name: string; country: string; timezone: string; at: LonLat; check: AirportCheck }
export interface Region { id: string; name: string; relief: boolean; airports: readonly Airport[] }

/** 오로라는 지구 위에 있지 않으므로 좌표와 나라가 없다. */
export const AURORA = { id: 'aurora', name: '오로라 훈련 공역' }

type Row = [id: string, name: string, country: string, timezone: string, lonDeg: number, latDeg: number, check?: AirportCheck]
const region = (id: string, name: string, relief: boolean, ...airports: Row[]): Region =>
  ({ id, name, relief, airports: airports.map(([id, name, country, timezone, lon, lat, check]) => ({ id, name, country, timezone, at: [lon, lat], check: check ?? (relief ? 'synthetic' : 'operational') })) })

// 순서는 spec/balance.json의 regionsInLegacyOrder와 같다. V1 단축 코스와 구버전 거점 번호가 이 순서를 쓴다.
// 좌표는 공항 자료(airport/<id>.json)의 기준점이다. 구호 거점은 대서양의 가상의 섬에 있고 실제 분쟁 지역의 위치나 지형을 쓰지 않는다.
export const REGIONS: readonly Region[] = [
  region('asia-east', '동아시아', false, ['gimpo', '김포', '대한민국', 'Asia/Seoul', 126.79, 37.56], ['jeju', '제주', '대한민국', 'Asia/Seoul', 126.49, 33.51]),
  region('europe', '유럽', false, ['geneva', '제네바', '스위스', 'Europe/Zurich', 6.11, 46.24], ['nice', '니스', '프랑스', 'Europe/Paris', 7.216, 43.66]),
  region('america-north', '북미', false, ['seattle', '시애틀', '미국', 'America/Los_Angeles', -122.308, 47.447], ['vancouver', '밴쿠버', '캐나다', 'America/Vancouver', -123.184, 49.187]),
  region('america-south', '남미', false, ['lima', '리마', '페루', 'America/Lima', -77.125, -12.024], ['cusco', '쿠스코', '페루', 'America/Lima', -71.939, -13.536]),
  region('oceania', '오세아니아', false, ['sydney', '시드니', '오스트레일리아', 'Australia/Sydney', 151.176, -33.947], ['melbourne', '멜버른', '오스트레일리아', 'Australia/Melbourne', 144.838, -37.669]),
  region('africa', '아프리카', false, ['nairobi', '나이로비', '케냐', 'Africa/Nairobi', 36.931, -1.317], ['mombasa', '몸바사', '케냐', 'Africa/Nairobi', 39.599, -4.026]),
  region('relief-ua', '동유럽 구호', true, ['relief-ua-west', '우크라이나 서부', '가상 거점', 'UTC', -18.4, 46.2], ['relief-ua-medical', '지역 의료 거점', '가상 거점', 'UTC', -17.6, 45.8]),
  region('relief-sd', '북동아프리카 구호', true, ['relief-sd-east', '수단 동부', '가상 거점', 'UTC', -7.4, -2.3], ['relief-sd-hub', '지역 구호 거점', '가상 거점', 'UTC', -6.6, -1.9]),
  region('relief-gaza', '동지중해 구호', true, ['relief-gaza-sea', '동지중해', '가상 거점', 'UTC', -24.2, 30.2], ['relief-gaza-hub', '가자 구호 거점', '가상 거점', 'UTC', -23.4, 30.6]),
]

export const regionOf = (airportId: string, regions = REGIONS) =>
  regions.find(r => r.airports.some(a => a.id === airportId))
export const airportOf = (id: string, regions = REGIONS) => regionOf(id, regions)?.airports.find(a => a.id === id)

export const airportName = (id: string) =>
  id === AURORA.id ? AURORA.name : airportOf(id)?.name ?? id

/** 두 지점 사이의 대권 거리(km) */
export function distanceKm([lonA, latA]: LonLat, [lonB, latB]: LonLat) {
  const r = Math.PI / 180, h = Math.sin((latB - latA) * r / 2) ** 2 + Math.cos(latA * r) * Math.cos(latB * r) * Math.sin((lonB - lonA) * r / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))
}
