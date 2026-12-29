import { OPEN_METEO } from '../weather/openMeteo'

/** 실제 자료의 공급자와 이용 조건. 비행 화면의 출처 창과 PROGRESS.md가 이 목록을 따른다. */
export interface DataSource { name: string; use: string; scope: string; termsUrl: string; limit: string; credit: string; caching: string }
export const SOURCES: readonly DataSource[] = [
  {
    name: 'Copernicus DEM GLO-30', use: '지면 높이 (EGM2008 정표고)', scope: '민간 노선 구역 여섯 곳 (동아시아, 유럽, 북미, 남미, 오세아니아, 아프리카)',
    termsUrl: 'https://spacedata.copernicus.eu/collections/copernicus-digital-elevation-model', limit: '무료. 가공과 재배포 허용',
    credit: 'produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.',
    caching: '가공한 타일을 앱에 포함',
  },
  {
    name: 'Copernicus Sentinel-2 L2A', use: '위성 영상 (2025년 촬영. 구역마다 여러 날의 영상을 이어 붙임)', scope: '민간 노선 구역 여섯 곳',
    termsUrl: 'https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice', limit: '무료. 가공과 재배포 허용',
    credit: 'Contains modified Copernicus Sentinel data 2025', caching: '가공한 타일을 앱에 포함',
  },
  {
    name: 'OpenStreetMap', use: '활주로, 유도로, 주기장, 건물의 위치', scope: '민간 공항 열두 곳',
    termsUrl: 'https://www.openstreetmap.org/copyright', limit: 'ODbL 1.0. 파생 자료도 같은 조건으로 제공',
    credit: '© OpenStreetMap contributors', caching: '가공한 공항 자료를 앱에 포함',
  },
  {
    name: 'OurAirports', use: '공항 목록과 활주로 끝 표고', scope: '민간 공항 열두 곳',
    termsUrl: 'https://ourairports.com/data/', limit: '공개 도메인. 정확도를 보장하지 않음', credit: 'OurAirports', caching: '가공한 공항 자료를 앱에 포함',
  },
  {
    name: 'NGA EGM2008', use: '평균 해면과 타원체 높이의 차이', scope: '지구 전체 (2.5분 격자에서 뽑음)',
    termsUrl: 'http://earth-info.nga.mil/GandG/wgs84/gravitymod/egm2008/egm08_wgs84.html', limit: '공개 도메인', credit: 'NGA EGM2008', caching: '격자를 앱에 포함',
  },
  {
    name: 'NOAA ETOPO 2022', use: '노선 구역 밖의 지면 높이', scope: '지구 전체 (약 5km 간격. 낮은 해상도라 실제 높이와 다를 수 있음)',
    termsUrl: 'https://www.ncei.noaa.gov/products/etopo-global-relief-model', limit: '무료 사용과 재배포 허용. 법적 용도로 쓸 수 없고 정확도를 보장하지 않음',
    credit: 'NOAA National Centers for Environmental Information. 2022: ETOPO 2022 15 Arc-Second Global Relief Model. DOI: 10.25921/fd45-gt74', caching: '가공한 타일을 앱에 포함',
  },
  {
    name: 'NASA Blue Marble Next Generation', use: '노선 구역 밖의 바탕 영상과 지구본', scope: '지구 전체 (낮은 해상도)',
    termsUrl: 'https://www.nasa.gov/nasa-brand-center/images-and-media/', limit: '미국 저작권 대상이 아닌 NASA 자료. NASA가 이 게임을 보증하지 않음',
    credit: "We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).", caching: '가공한 타일을 앱에 포함',
  },
  {
    name: OPEN_METEO.name, use: '온라인 날씨 (고를 때만 요청)', scope: '출발지와 도착지의 지표 예보',
    termsUrl: OPEN_METEO.termsUrl, limit: '비상업 이용 무료. 하루 10,000회 미만', credit: OPEN_METEO.credit, caching: '받은 값을 비행 저장에만 보관',
  },
]
/** 외부 자료가 아니라 이 프로젝트의 코드로 만든 것 */
export const MADE_HERE = '구호 지역 세 곳은 실제 분쟁 지역이 아니라 대서양에 절차 생성한 가상의 섬입니다. 여섯 기종의 외관과 조종석은 코드로 만든 가상의 모델이며 완성본이 아닙니다.'
/** 비행 화면에 늘 보이는 짧은 표기 */
export const SHORT_CREDIT = '지형 © DLR/Airbus, EU/ESA Copernicus, NOAA ETOPO · 영상 Copernicus Sentinel 2025, NASA Blue Marble · 공항 © OpenStreetMap contributors'
