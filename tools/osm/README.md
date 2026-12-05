# 수원 통합 오픈월드 맵 데이터 파이프라인

**수원시 전체**(OSM 행정 경계 relation, admin_level 6 — 경계를 감싼 사각형 + 300m)를 OpenStreetMap에서 받아
청크 스트리밍용 정적 JSON으로 변환합니다. 데이터 출처: © OpenStreetMap contributors (ODbL 1.0).

```bash
# 1) 원본 캐시 만들기 (tools/osm/cache/, git 제외) — 둘 중 하나
#    a. Geofabrik 한국 전체 파일에서 자르기 (권장: 서버 상태와 무관, 10초 안팎)
curl -L -o tools/osm/cache/south-korea-latest.osm.pbf https://download.geofabrik.de/asia/south-korea-latest.osm.pbf
npm run map:extract   # → suwon-raw / crossings / shops / grounds / places .json
#    b. Overpass API로 직접 받기 (붐비면 502/504로 자주 실패)
npm run map:fetch     # → cache/suwon-raw.json (--force로 재다운로드, 6x6 조각)
node tools/osm/fetch-suwon.mjs --crossings   # 횡단보도 → cache/suwon-crossings.json
node tools/osm/fetch-suwon.mjs --shops       # 상호(가게·병원·은행·사무실 이름) → cache/suwon-shops.json
node tools/osm/fetch-suwon.mjs --grounds     # 노상 주차장·운동장/코트·담장/울타리 → cache/suwon-grounds.json
node tools/osm/fetch-suwon.mjs --places      # 동·구 이름(place=quarter/neighbourhood/suburb) · 전철/철도역(railway=station) → cache/suwon-places.json
#    수원시 경계: cache/suwon-boundary.json (relation["boundary"="administrative"]["admin_level"="6"]["name"="수원시"], out geom)
# 2) 변환
npm run map:build     # 캐시 → public/map/suwon/world.json + public/map/suwon/chunks/c_<ix>_<iz>.json
```

## PBF에서 자르기 ([extract-pbf.mjs](./extract-pbf.mjs), [pbf.mjs](./pbf.mjs))

외부 패키지 없이(Node `zlib` + 작은 protobuf 디코더) `.osm.pbf`를 한 번 훑어, 범위(+약 2km 여유) 안 노드 좌표와 그
노드를 쓰는 길·관계만 메모리에 두고, Overpass 쿼리(`fetch-suwon.mjs`)와 같은 태그 조건(`OUTPUTS`)으로 캐시 5개를
Overpass `out body geom` 모양 그대로 씁니다(길은 `nodes` + `geometry`, 관계는 멤버 `geometry`). 그래서
`build-suwon-map.mjs`는 어느 쪽 캐시든 똑같이 읽습니다. 태그 조건을 바꿀 땐 두 파일을 함께 고칩니다.

## 수원시 경계로 자르기 ([cityClip.mjs](./cityClip.mjs))

받은 사각형에는 용인·화성·의왕 일부가 들어 있어, 빌드할 때 경계를 50m 격자로 칠한 마스크로 잘라 냅니다. 도로·하천·
담장 같은 선은 경계에서 300m(도로)·100m 안에 한 점이라도 있으면, 건물·공원 같은 면은 중심이 경계 50m 안이면
남깁니다(경계를 따라 도로망이 끊기지 않게). 처음 4개 구역 범위(`DISTRICTS_BBOX`) 안은 경계와 상관없이 모두 남깁니다.
월드 원점(`WORLD_ORIGIN`)은 처음 맵의 중심으로 고정해, 맵이 커져도 좌표·스폰·저장 위치가 바뀌지 않습니다.

## 출력
| 파일 | 내용 | 로딩 |
|---|---|---|
| `public/map/suwon/world.json` | 메타(원점·범위·청크 격자), 도로 그래프(nodes/edges/신호), 버스정류장, 기존 4개 구역의 가게·배달지·주유소·정비소·스폰 위치(월드 좌표로 이동)와 오픈월드가 쓰는 구역 지도 일부(구역 좌표의 역·이름 있는 건물·건물 외곽 박스 — 게임이 구역별 지도 전체를 내려받지 않도록), 맵 전체에서 생성한 가게·배달지(`generatedShops`/`generatedResidences`), 청크 목록 — 게임 번들 밖의 파일로, `main.ts`가 시작할 때 받아 `provideOpenWorld`로 넘김(요청에 빌드 때 내용 해시 `?v=`) | 항상 |
| `public/map/suwon/chunks/c_<ix>_<iz>.json` | 200m 청크별 건물·공원·수면·하천선·보행광장 | 플레이어 주변만 |

## 규칙 (기존 구역 데이터와 호환)
- 좌표: 미터, `+Z` = 북, `+X` = **서** (`x = -(lon - lon0) * mPerDegLon`, `z = (lat - lat0) * 111320`), 원점은 고정(`WORLD_ORIGIN`, 처음 4개 구역 맵의 중심)
- 도로 폭: trunk 16 · primary 14.5 · secondary 13 · tertiary 12 · 링크 9.5~11 · residential/unclassified 8.6 · living_street 7.2 (primary~tertiary = 간선)
- 다리·지하차도: OSM `bridge`·`tunnel` 태그(`building_passage` 제외)를 도로 그래프 간선에 `bridge: true` / `tunnel: true`로 남김
- 신호등: OSM `traffic_signals` + 간선 3개 이상 교차 또는 간선이 있는 4지 교차로
- 건물 높이: `building:levels × 3.2m`, 없으면 용도·면적별 기본값 (ID 해시로 결정적)
- 도로는 가장 큰 연결 요소만 유지(AI·내비가 모든 도로에 도달 가능), 3m 미만 구간은 병합
- 같은 원본이면 출력이 항상 동일(결정적)

## 생성 배달지 ([delivery-spots.mjs](./delivery-spots.mjs))
기존 4개 구역 밖의 맵 전체에도 콜이 생기도록, 손으로 다듬은 구역 데이터와 같은 규약으로 배달지를 만듭니다(구역 사각형 안은 기존 데이터만 사용).
- **가게:** 이름이 있는 OSM 음식점(`amenity=restaurant|fast_food|cafe|food_court|ice_cream|pub|bar`, `shop=bakery|pastry|confectionery|deli`). 이름 키워드 → `cuisine` → 태그 순으로 업종(치킨·피자·중식·국밥·카페 등 21종)을 정해 이모지와 메뉴 3개를 붙입니다. 메뉴 이름에는 음식 물리(보냉·국물 쏟음) 판정 키워드가 들어갑니다.
- **동네 가게 채우기:** OSM에 이름 있는 음식점이 수백 곳뿐이라, 150m 안에 가게가 없는 곳은 상업 건물 → 간선도로변 저층 건물(1층 상가) 순으로 일반 가게(예: `소문난 치킨`, `옛날 반점`)를 둡니다. 실제 브랜드 이름은 쓰지 않습니다.
- **배달지:** 주거 건물에서 아파트(큰 `apartments`)·빌라(저층 주택, 계단)·오피스텔(이름)로 나누고, `101동`처럼 동 번호만 있으면 이름 있는 주거단지(`landuse=residential`) 이름을 붙입니다. 이름 없는 건물은 OSM id 해시로 결정적인 이름(예: `햇살하이츠 B동`)을 만듭니다.
- **위치:** 가장 가까운 차도(간선 trunk·연결로 제외, 45m 이내) 가장자리에서 1m 바깥 인도에 서고, `facingHeading`은 건물 → 도로 방향(카운터·로비는 1.1m 뒤 건물 쪽). 다른 도로 위·교차로 중심 11m 안·건물 안이면 버리고, 가게 45m·배달지 40m·모든 지점 9m 간격, 200m 청크당 가게 3곳·배달지 4곳까지 둡니다.
- **주유소:** OSM `amenity=fuel`(250m 안 중복 제외)을 같은 방식으로 도로 가장자리 2.5m 바깥에 두고(캐노피 폭만큼 다른 도로·건물과 겹치지 않게), 1.1km 안에 주유소가 없는 간선도로변에는 동네 셀프주유소를 채웁니다(`generatedFuelStations`).
- 게임은 이 지점의 카운터·로비 소품을 플레이어 주변 청크에서만 만들고 멀어지면 해제합니다(`ProximityCuller.registerLazy`).

생성 파일(`public/map/` — `world.json`·청크)은 직접 수정하지 말고 스크립트를 고친 뒤 `npm run map:build`로 다시 만듭니다.

## 횡단보도 (crossings.mjs)

`highway=crossing` 노드와 `footway=crossing` 길을 도로 그래프에 붙여(`snapCrossings`) `world.json`의 `crossings`
(중심 · 도로 방향 · 도로 폭 · 자체 신호 여부)로 내보냅니다. 페인트가 없는(`unmarked`) 곳, 붙인 자리가 신호 교차로
14m 안(교차로 횡단보도는 따로 그림)인 곳, 6m 안에 겹치는 중복(노드 + 같은 길)은 뺍니다. 캐시 파일이 없으면 신호 교차로
횡단보도만 그립니다.

## 상호 간판 (storeSigns.mjs)

먼저 픽업 가게(생성 배달지의 가게 — 원래 OSM 위치, 그다음 픽업 자리)를, 그다음 원본의 `shop`/`amenity` 노드와 `--shops` 캐시의 이름 있는 가게·병원·은행·사무실(이름 + 5m 칸으로 중복 제거, 같은 이름은 40m 안에 한 번)을
`placeSigns`가 들어 있는(없으면 12m 안 가장 가까운) 5m 이상 건물의 가장 가까운 도로 쪽 벽에 붙여
청크 JSON의 `signs`(`{n, x, z, h, w}` — 이름·간판 중심·바깥쪽 방향·폭)로 내보냅니다. 간판 사이는 4m 이상 띄우고
이름은 14자까지 자릅니다. 게임은 `src/world/openworld/storeSigns.ts`가 주변 3×3 청크만 청크당 메시 1개(글자 아틀라스 1장)로 그립니다.

## 차선 수 · 일방통행 (roadLanes.mjs)

도로 간선에 OSM `lanes`(차로 수, 없으면 `lanes:forward`+`lanes:backward`)와 `oneway`(일방통행, `-1`/`reverse`면 방향을 뒤집어 `a -> b`가 항상 진행 방향,
회전교차로 포함)를 붙여 내보냅니다. 반대 방향 분리 차도가 60m 안에 있는데 한쪽 `oneway`에 전체 차선수(6~8)가 적힌 경우 절반으로 정규화하고(`fixDualCarriagewayLanes`),
같은 도로명·등급·방향의 태그된 구간 중앙값을 미태그 구간에 상속합니다(`propagateStreetLanes`). 폭은 `roadWidthOf`: 차로 수 x 3.2m + 1.4m(도로 등급 폭의 1.3배·22m까지),
차로 수가 없는 간선도로 일방통행(왕복 분리 도로의 한쪽 차도)은 등급 폭의 70%. 같은 구간이 양방향으로 따로 그려져
겹치면 양방향으로 합칩니다. 마지막으로 `relaxOneWays`가 강연결 요소(Tarjan)를 계산해, 일방통행 때문에 들어가면
나올 수 없는 교차로가 생기면 그 간선을 양방향으로 풀고 편도 차선수(1~4)를 2배로 보정해 모든 교차로가 서로 오갈 수 있게 합니다.

## 주차장 · 운동장 · 담장 (grounds.mjs)

`--grounds` 캐시의 `amenity=parking`(지하·주차 빌딩·옥상 제외, 120~40,000m²), `leisure=pitch|track`,
`barrier=wall|fence|retaining_wall`을 청크 JSON의 `lots`·`pitches`·`walls`로 내보냅니다. 주차장은 가장 긴 변 방향으로
2.5x5m 칸을 6m 통로 양쪽에 두 줄씩 깔고(`lotStalls`: 칸 네 귀퉁이가 주차장 안, 건물 밖, 도로 가장자리에서 1m 이상),
칸마다 위치 해시로 차(60%, 색 8가지)를 정합니다. 운동장은 바닥 종류(`pitchKind`: 흙 운동장 · 테니스 · 코트)와,
거의 직사각형이면 선을 그릴 사각형(중심·방향·길이·폭)을 붙입니다. 담장은 도로 가장자리 2.5m 안과 배달지·주유소
10m 안에서 잘라 내고(`wallPieces`) 2m보다 짧은 조각은 버립니다. 게임은 `src/world/openworld/chunkGrounds.ts`가
주차장 바닥은 도로 메시에, 나머지는 노면 표시(정점 색) 메시에 넣어 그리고, 주차된 차·담장을 충돌체로 더합니다.

## 출근 구역 (WORK_DISTRICTS)

`suwon-config.mjs`의 `WORK_DISTRICTS`(영통·성균관대·장안·호매실·세류 — 실제 역/구청 OSM 좌표)마다
`generateDeliverySpots`가 출발 위치(역에서 가장 가까운 40m 이상·신호 없는 도로의 우측 차로, 도보 위치는 1.9m 옆),
가장 가까운 주유소, 번개 오토바이 센터와 K-24 편의점 자리(주유소와 같은 `FUEL_FOOTPRINT`로 도로 가장자리에, 다른
지점·건물과 겹치지 않게), 랜드마크 자리(`LANDMARK_FOOTPRINT`, 역 근처 인도)를 골라 `world.json`의 `workDistricts`로 내보냅니다. 구역 이름·설명은
`src/data/suwonDistricts.ts`에 있습니다.

