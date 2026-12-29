# WAYPOINT 본편 상세 설계 V2.0

이 폴더가 Claude Code의 프로젝트 루트입니다. 별도 Word 파일을 넣을 필요가 없습니다. 18쪽 기획서 본문을 Markdown 문서에 나누어 수록했고 기능별 구현 조건과 시험을 추가했습니다.

## 처음 시작할 때

1. 압축을 풀고 WAYPOINT 폴더를 여세요. 기존 프로젝트에서 따로 개발한 코드가 있다면 새 ZIP을 별도 폴더에서 먼저 열어 비교하세요.
2. V1 시제품은 WAYPOINT.html로 열 수 있습니다. [시제품 조작 안내](PROTOTYPE.md)를 참고하세요.
3. Claude Code에서 아래 요청을 입력하세요.

> CLAUDE.md와 docs/GAME_DESIGN.md, docs/BUILD_PLAN.md를 읽어 줘. 기존 시제품은 유지하고 M0 검사를 수행한 다음 app/에 M1을 구현해 줘. 첫 의뢰부터 정산, 기체 구매, 자유비행과 저장 복구까지 연결하고, 빌드와 테스트 결과를 실제로 확인한 뒤 app/PROGRESS.md에 남겨 줘.

이후 [개발 단계별 요청문](docs/BUILD_PLAN.md)에 따라 M2부터 차례대로 진행합니다. 3D 조종석과 정밀 비행 계산은 M2, 실제 지형을 이용한 김포와 제주 운항은 M3입니다. 본편 앱과 외부 지형 데이터는 이 ZIP에 포함되지 않습니다.

## 기존 프로젝트에 적용할 때

V1 상태 그대로라면 이 새 폴더를 사용하면 됩니다. 이미 별도의 변경을 했다면 docs/와 CLAUDE.md, README.md는 변경 내역을 비교해 병합하고 spec/과 test/spec-v2.cjs를 추가하세요. 개인 작업과 저장본을 덮어쓰지 마세요. 파일 경로나 실행 주소를 바꾸면 기존 브라우저 저장이 자동으로 따라오지 않을 수 있습니다.

## 무엇이 들어 있나요?

- [시스템 명세 목록](docs/GAME_DESIGN.md)과 [구현 및 검수 계획](docs/BUILD_PLAN.md)
- 12개 분야별 Markdown 명세. 각 문서 후반에 구현 규칙과 경계 시험을 추가했습니다.
- [기준 가격과 자격](spec/balance.json), [공통 TypeScript 형식](spec/contracts.d.ts), [이관 예시](spec/legacy-save.json), [본편 검수 사례](spec/scenarios.json)
- V1 시제품, 소스와 테스트. 화면과 기능은 V1과 동일합니다.

## 현재 실행 가능한 검사

    node test/core.cjs
    node test/spec-v2.cjs
    node build.cjs
    node serve.cjs

마지막 명령은 http://127.0.0.1:4173 에 시제품을 엽니다. 기존 게임 로직과 V2 문서 수치 간 대조는 본편 물리, 그래픽, 브라우저 통합 시험과 구분합니다.

## 라이선스

코드, 문서와 직접 만든 기체 모델은 [MIT 라이선스](LICENSE)입니다. 저장소에 함께 든 아래의 외부 자료에는 MIT가 적용되지 않고 각자의 조건을 따릅니다.

|자료|들어 있는 곳|조건|
|---|---|---|
|OpenStreetMap을 가공한 공항 자료와 공항 모델|app/tools/sources, app/src/world/airport, app/public/models의 공항|ODbL 1.0, © OpenStreetMap contributors|
|Copernicus DEM, Sentinel-2, NOAA ETOPO, NASA Blue Marble로 만든 지형과 영상|app/public/world|각 제공 기관의 조건과 출처 표기|
|OurAirports, NGA EGM2008|app/tools/sources, app/src/world|공개 도메인|

출처 표기의 정확한 문구와 조건은 [app/PROGRESS.md](app/PROGRESS.md)와 [app/src/world/sources.ts](app/src/world/sources.ts)에 있습니다. 게임이 쓰는 CesiumJS는 Apache-2.0입니다. 온라인 날씨(Open-Meteo)는 비상업 용도만 무료입니다.
