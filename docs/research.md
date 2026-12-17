# N-ROUTE 비UI 코드용 사실 조사

조사일: 2026-12-18. 목적: 요금 계산, 지도·검색·경로 연동에 필요한 값을 원문에서 확인한다.

표시 규칙
- [확인] 원문 페이지를 직접 열어 봤다. 보도기사는 기사 원문을 열어 본 것이다.
- [요약만] 검색 결과 요약만 봤다.
- [추론] 내 추정이다. 근거를 같이 쓴다.

---

## 1. 서울 중형택시 요금 (2026년 12월 기준)

### 1-1. 현재 요금표

출처: 서울시 교통 누리집 "서울 택시요금" (수정일 2026-10-14) https://news.seoul.go.kr/traffic/archives/1659
교차 확인: 서울시 물가정보 택시 요금 https://sftc.seoul.go.kr/seoul/mulga/main/contents.do?menuNo=200023

| 구분 | 시간대 | 기본요금 (1.6km까지) | 거리요금 | 시간요금 |
|---|---|---|---|---|
| 주간 | 04~22시 | 4,800원 | 131m당 100원 | 30초당 100원 |
| 심야 20% | 22~23시, 02~04시 | 5,800원 | 131m당 120원 | 30초당 120원 |
| 심야 40% | 23~02시 | 6,700원 | 131m당 140원 | 30초당 140원 |

- 위 표 전체 [확인] 두 페이지 모두 같은 값이다. 적용 시작은 2023-02-01 04시다.
- 시간요금은 시속 15.72km 미만일 때 거리요금과 함께 붙는다. 원문 표현은 "시간·거리 부분 동시병산(15.72㎞/h 미만시)"이다. [확인]
- 15.72km/h는 131m ÷ 30초 = 4.367m/s 와 같은 값이다. [추론] 단순 환산이다.
- 시계외 할증 20%. 심야와 겹치면 최대 60%. [확인]
- 반올림: "최종 지불요금 미터기에서 산정된 요금의 십원단위에서 반올림하여 결정". 즉 100원 단위로 반올림한다. [확인]
- 심야 기본요금은 4,800 × 1.2 = 5,760 → 5,800, 4,800 × 1.4 = 6,720 → 6,700 으로 같은 반올림 규칙을 따른 값이다. [추론] 표 값과 계산이 맞는다.

### 1-2. 코드에 넣을 값

| 상수 | 주간 | 심야 20% | 심야 40% |
|---|---|---|---|
| 기본요금(원) | 4800 | 5800 | 6700 |
| 기본거리(m) | 1600 | 1600 | 1600 |
| 거리 단위(m) | 131 | 131 | 131 |
| 거리 단위당(원) | 100 | 120 | 140 |
| 원/m 환산 | 0.763 | 0.916 | 1.069 |
| 시간 단위(초) | 30 | 30 | 30 |
| 시간 단위당(원) | 100 | 120 | 140 |
| 시간요금 적용 속도 | < 15.72 km/h | 같음 | 같음 |

- 기본거리를 넘은 뒤 131m를 다 달릴 때마다 한 단위가 붙는다고 보고 `floor((거리 - 1600) / 131)`을 쓴다. [추론] 원문은 "131m당"만 적고 올림/내림을 밝히지 않는다. 차이는 최대 한 단위(100~140원)다.
- 운행 중 시간대가 바뀌면 미터기는 그 순간부터 새 요율을 쓴다. 데모는 탑승 시각 하나로 요율을 고르면 충분하다. [추론] 원문은 시간대 경계 처리를 따로 적지 않는다.
- 저속 구간 시간요금은 카카오모빌리티 응답의 `roads[].traffic_speed`(km/h)와 `roads[].duration`(초)로 근사할 수 있다. 15.72 미만인 도로의 duration을 더해 30초 단위로 나눈다. [추론]
- 검산 예: 주간 10km, 저속 없음 → 4,800 + floor(8,400/131)=64 × 100 = 11,200원. 23시 30분 같은 거리 → 6,700 + 64 × 140 = 15,660 → 15,700원. [추론] 위 공식 적용.

### 1-3. 2023년 2월 이후 바뀐 것이 있나

- 중형택시 요금은 2023-02-01 이후 그대로다. 서울시 요금 페이지 수정일이 2026-10-14인데 값이 같다. [확인] https://news.seoul.go.kr/traffic/archives/1659
- 2022-12 결정 내역(심야 22~04시로 확대, 23~02시 40%, 기본 3,800 → 4,800원)이 현재 요금의 근거다. [확인] https://news.seoul.go.kr/traffic/archives/508758
- 2026-04 보도: 3년 동결, 업계는 5,500원 안팎 인상 요구, 서울시는 당장 올리지 않겠다고 했다. [확인] https://www.hankyung.com/article/202603319934i
- 2026-12-01 보도: 4,800원 유지 중. 서울시는 2027년 1월부터 요금 검토 용역을 시작한다고 밝혔다. 서울연구원은 5,300원 안을 제시했다. [확인] https://www.greened.kr/news/articleView.html?idxno=355995
- 결론: 해커톤 시점(2026-12-19)에는 2023년 요금이 유효하다. 요금표는 상수 한 곳에 모아 두면 2027년 변경에 대응하기 쉽다.

---

## 2. 서울 택시 시간당 운송수입 (야간)

### 2-1. 찾은 숫자

| 값 | 기준 | 출처 | 표시 |
|---|---|---|---|
| 법인택시 1대당 하루 운송수입금 416,616원 | 2025년, 서울시가 언론에 낸 운송원가 분석 | https://www.greened.kr/news/articleView.html?idxno=355995 | [확인] 기사 원문. 서울시 원자료는 공개본을 못 찾았다. 부가세 포함 여부가 기사에 없다. |
| 법인택시 1대당 하루 운송수입금 363,506원 (부가세 제외) | 2023년, 서울연구원 "코로나19 이후 서울 택시 운송수지 분석" | https://www.yna.co.kr/view/AKR20231122119200004 | [확인] 기사 원문. 2교대 기준. |
| 같은 지표 2022년 1~6월 399,857원 (부가세 포함) | 같은 보고서 | 같은 기사 | [확인] |
| 법인택시 하루 평균 운송수입 313,485원, 시간당 14,537원 | 2011~2013년 평균 | https://data.si.re.kr/data-seoul/%ED%86%B5%EA%B3%84%EB%A1%9C-%EB%B3%B8-%EC%84%9C%EC%9A%B8-%EA%B5%90%ED%86%B5/303 | [확인] |
| 법인택시 기사 1인 하루 10시간 40분 근무, 시간당 14,500원 | 2012년 택시정보시스템 분석 | https://news.seoul.go.kr/traffic/archives/11838 | [확인] |
| 심야전용 개인택시 하루 147,000원, 8.7시간 운행 | 2012-12~2013-06 | https://news.seoul.go.kr/traffic/archives/12446 | [확인] |
| 같은 심야전용택시 시간대별 수입: 23시대 19,404원, 0시대 25,539원, 1시대 24,118원, 2시대 20,702원 | 같은 자료 | 같은 페이지 | [확인] |
| 개인택시 하루 평균 수입 153,000원, 월 18.7일 운행 | 2017년 보도 | https://www.yna.co.kr/view/AKR20170412178100004 | [요약만] |
| 2023년 운송수입금 총액: 개인 2조2,997억원, 법인 1조2,369억원 | 블로그 인용 | https://m.blog.naver.com/breakdown0123/224431813376 | [요약만] 원자료 미확인 |

최근(2023년 이후) 시간당 운송수입을 직접 밝힌 공개 자료는 찾지 못했다. 그래서 아래처럼 추정한다.

### 2-2. 추정 과정 [추론]

1. 차량 하루 운행시간: 2011~2013년 자료에서 313,485 ÷ 14,537 = 21.6시간. 2교대 법인택시가 하루 약 21.6시간 굴러간다는 뜻이다.
2. 2025년 전일 평균 시간당: 416,616 ÷ 21.6 ≈ 19,300원.
3. 야간 배율: 2013년 심야전용택시의 23~03시 네 시간 평균은 22,441원이다. 같은 기사의 하루 평균 시간당(147,000 ÷ 8.7 ≈ 16,900원)의 1.33배다.
4. 2025년 야간(22~04시) 시간당: 19,300 × 1.33 ≈ 25,600원.
5. 하향 요인: 416,616원이 부가세 포함이면 약 10% 낮아진다. 22시대와 03시대는 2013년 자료에서 피크보다 낮다.
6. 상향 요인: 2013년에는 0~4시만 20% 할증이었다. 지금은 22~04시 할증, 23~02시 40%라 야간 배율이 더 클 수 있다.
7. 개인택시 별도 값: 같은 요금, 같은 도로를 쓰므로 운행 1시간당 수입은 법인과 크게 다르지 않다고 본다. 차이는 하루 운행시간에서 난다. 그래서 값 하나만 쓴다.

확신 정도: 중간. 2025년 하루 수입은 최근 값이지만, 하루 운행시간과 야간 배율은 2013년 자료에 기댄다.

### 2-3. 권장값

```
taxiRevenuePerHour = 25_000 // 원, 서울 야간(22~04시) 택시 1시간 총 운송수입, 빈차 시간 포함
```

- 2025년 법인택시 하루 수입 41.7만원을 차량 운행 21.6시간으로 나누고, 2013년 심야 실측 배율 1.33을 곱하면 약 25,600원이다.
- 부가세 포함 여부와 오래된 배율을 감안해 25,000원으로 내려 잡았다. 민감도 확인용 범위는 20,000~30,000원이다.
- 따라서 기사 보장 시급은 25,000 × 1.5 = 37,500원이다.

---

## 3. 카카오맵 JavaScript SDK (2026년)

### 3-1. 앱 등록 순서

출처: https://developers.kakao.com/docs/ko/kakaomap/common , https://apis.map.kakao.com/web/guide/

1. developers.kakao.com에서 앱을 만든다. [확인]
2. 앱 관리 페이지 [카카오맵] > [사용 설정] > [상태]를 ON으로 바꾼다. 이걸 안 하면 지도 SDK도 호출되지 않는다. [확인]
   - 2026-07-21부터 심사 없이 ON만 하면 된다. [확인] https://devtalk.kakao.com/t/api-notice-on-new-kakao-map-api-features-and-free-quota-policy/150222
   - 무료 쿼터는 개발자 계정 기준 "첫 번째로 카카오맵을 켠 앱"에만 준다. 두 번째 앱부터는 비즈월렛 연결과 유료 설정이 필요하다. [확인] 팀원 계정 하나에 앱 하나로 몰아야 한다.
   - 무료 쿼터를 받는 앱은 앱 정보에 [카카오맵 무료 쿼터] 뱃지가 붙는다. [확인]
3. [앱] > [플랫폼 키] > [JavaScript 키]를 고르고 [JavaScript SDK 도메인]을 등록한다. [확인]
4. 지도 SDK에는 JavaScript 키를 쓴다. REST API 키를 넣으면 에러가 난다. [확인]

### 3-2. JavaScript SDK 도메인 규칙

출처: https://developers.kakao.com/docs/ko/app-setting/app (JavaScript SDK 도메인, 와일드카드 문자 포함 도메인 등록)

- 최대 10개. 더 필요하면 데브톡 문의. [확인]
- `http://`, `https://`, `file://` 형식 가능. http와 https는 한쪽만 등록해도 둘 다 된다. [확인]
- 등록 안 된 도메인의 요청은 거절된다. [확인]
- 와일드카드(`https://*.sample.com`)는 비즈 앱만 등록할 수 있다. [확인] 개인 앱이면 `*.vercel.app`을 못 쓴다.
- 권장 등록 목록 [추론] Vite 기본 포트와 Vercel 고정 주소 기준이다.
  - `http://localhost:5173` (vite dev)
  - `http://localhost:4173` (vite preview)
  - `https://<프로젝트명>.vercel.app` (Vercel 프로덕션 고정 주소)
  - 프리뷰 배포 주소는 배포마다 바뀐다. 시연은 프로덕션 주소로 한다.
- 포트까지 정확히 맞춰야 하는지는 문서에 없다. localhost는 포트를 포함해 적는 것이 안전하다. [추론] 가이드 예시가 `http://localhost:8080`처럼 포트를 적는다.

### 3-3. 로딩 (`libraries=services&autoload=false`)

출처: https://apis.map.kakao.com/web/guide/ , https://apis.map.kakao.com/web/documentation/

- 스크립트 주소: `//dapi.kakao.com/v2/maps/sdk.js?appkey=<JS키>&libraries=services&autoload=false` [확인]
- `libraries`는 `services`, `clusterer`, `drawing`을 쉼표로 묶는다. `services`가 장소 검색(Places)과 주소 변환(Geocoder)이다. [확인]
- `autoload=false`로 넣으면 `kakao.maps.load(callback)` 안에서 지도를 만든다. 동적 삽입(React에서 script 태그를 붙이는 방식)에 쓰는 방법이다. [확인]

```ts
// 사용 예 [추론] 문서 예시를 React/Vite용으로 옮긴 것
const s = document.createElement('script')
s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${import.meta.env.VITE_KAKAO_JS_KEY}&libraries=services&autoload=false`
s.onload = () => kakao.maps.load(() => { /* new kakao.maps.Map(...) */ })
document.head.appendChild(s)
```

- JavaScript 키는 도메인으로 잠기므로 `VITE_` 변수로 번들에 넣어도 된다. [추론] 키 자체가 브라우저용이고 등록 도메인 밖에서는 거절된다.

### 3-4. `Places().keywordSearch`로 서울만 검색

출처: https://apis.map.kakao.com/web/documentation/ (services.Places)

- 시그니처: `keywordSearch(keyword, callback, options)`. 콜백 인자는 `(result, status, pagination)`. [확인]
- 범위 옵션 [확인]
  - `bounds`: `LatLngBounds` 사각형.
  - `rect`: `'좌x,좌y,우x,우y'` 문자열. `bounds`가 있으면 무시된다.
  - `location` + `radius`: 중심과 반경(m, 기본 5000, 최대 20000).
  - `useMapBounds: true`: 지도 화면 영역으로 검색.
  - `size` 1~15(기본 15), `page` 1~45, `sort`는 `ACCURACY`(기본) 또는 `DISTANCE`(`location` 필요).
- 서울 사각형 [추론] 서울 동서남북 끝(강서 개화동 ~ 강동 상일동, 서초 내곡동 ~ 도봉)에 여유를 둔 값이다.
  - `rect: '126.76,37.41,127.19,37.72'`
  - 또는 `bounds: new kakao.maps.LatLngBounds(new kakao.maps.LatLng(37.41, 126.76), new kakao.maps.LatLng(37.72, 127.19))`
- 사각형에는 고양·부천·광명·성남 일부가 들어간다. 결과를 `address_name.startsWith('서울')`로 한 번 더 거른다. [추론] REST 응답 예시의 `address_name`이 "서울 강남구 ..." 형식이다. [확인] https://developers.kakao.com/docs/ko/kakaomap/rest-api

### 3-5. 쿼터

출처: https://developers.kakao.com/docs/ko/getting-started/quota

| API | 일 무료 | 초과 요금 |
|---|---|---|
| 지도 Web(JavaScript) SDK | 300,000건 | 0.1원/건 |
| 키워드로 장소 검색 (REST, SDK의 Places도 이 API를 쓴다고 본다) | 100,000건 | 2원/건 |
| 전체 API 월간 | 3,000,000건 | - |

- 표의 숫자 [확인]. Places가 키워드 검색 쿼터를 쓴다는 부분은 [추론]이다. SDK 문서가 결과 형식을 "로컬 REST API 키워드 장소 검색 응답"으로 안내한다.
- 쿼터 초과 시 HTTP 400, 에러 코드 -10. [확인] https://developers.kakao.com/docs/ko/kakaomap/common

---

## 4. 카카오모빌리티 길찾기 API

출처: https://developers.kakaomobility.com/guide/navi-api/start , https://developers.kakaomobility.com/guide/navi-api/directions , https://developers.kakaomobility.com/guide/navi-api/waypoints

### 4-1. 엔드포인트

| 이름 | 메서드 | URL | 경유지 |
|---|---|---|---|
| 자동차 길찾기 | GET | https://apis-navi.kakaomobility.com/v1/directions | 최대 5개 |
| 다중 경유지 길찾기 | POST | https://apis-navi.kakaomobility.com/v1/waypoints/directions | 최대 30개 |

- 위 표 [확인]. 경유지 포함 총 거리 1,500km 미만. [확인]
- 인증 헤더: `Authorization: KakaoAK ${REST_API_KEY}`. POST는 `Content-Type: application/json`도 필요. [확인]
- 키는 카카오디벨로퍼스 앱의 REST API 키다. 앱 등록 시 회사명이 필수 항목이다. 팀 이름을 넣으면 된다. [확인] 필수 항목인 것은 확인, 팀 이름 사용 가능 여부는 [추론]

### 4-2. 요청 파라미터

GET /v1/directions (쿼리 문자열) [확인]
- `origin` 필수: `경도,위도` 또는 `경도,위도,name=이름` 또는 `경도,위도,angle=0~360`
- `destination` 필수: `경도,위도`
- `waypoints`: `경도,위도|경도,위도` (`|` 또는 `%7C`)
- `priority`: `RECOMMEND`(기본), `TIME`, `DISTANCE`
- `avoid`: `ferries|toll|motorway|schoolzone|uturn`
- `summary`: `true`면 `sections`의 `bound`, `roads`, `guides`를 뺀다. 기본 `false`.
- 그 밖에 `alternatives`, `road_details`, `roadevent`, `car_type`(기본 1), `car_fuel`(기본 GASOLINE), `car_hipass`

POST /v1/waypoints/directions (JSON 본문) [확인]
- `origin: {x, y, name?, angle?}`, `destination: {x, y, name?}`, `waypoints: [{x, y, name?}]`
- 나머지 옵션은 GET과 같다. `avoid`만 문자열 배열이다.
- x는 경도, y는 위도다. 순서를 헷갈리기 쉽다.

### 4-3. 응답 필드

`routes[0]` 아래 [확인]
- `result_code` (0이 성공), `result_msg`
- `summary.distance` 미터, `summary.duration` 초
- `summary.fare.taxi` 택시 요금(원), `summary.fare.toll` 통행료(원)
- `summary.origin`, `summary.destination`, `summary.waypoints`, `summary.bound`
- `sections[]`: 경유지 수 + 1개. 각 구간에 `distance`, `duration`
- `sections[].roads[]` (`summary=false`일 때): `name`, `distance`, `duration`, `traffic_speed`(km/h), `traffic_state`, `vertexes`
- `vertexes`는 `[x1, y1, x2, y2, ...]` 1차원 배열이다. 두 개씩 끊어 `LatLng(y, x)`로 만든다.
- 탑승자별 거리 비례 분배에는 `sections[i].distance`를 쓴다. 승객 i가 탄 구간들의 distance 합이 그 승객의 탑승 거리다. [추론]
- `fare.taxi`에 심야할증이 들어가는지는 문서에 없다. 요금은 1장 공식으로 직접 계산하고 `fare.taxi`는 검산용으로만 쓴다. [추론]

### 4-4. 무료 쿼터

출처: https://developers.kakao.com/docs/ko/getting-started/quota [확인]
- 자동차 길찾기: 일 10,000건
- 다중 경유지 길찾기: 일 5,000건
- 다중 출발지·다중 목적지 길찾기: 일 1,000건
- 쿼터 상향이나 경유지 개수 초과는 제휴 문의. [확인] https://developers.kakaomobility.com/guide/navi-api/start

### 4-5. 브라우저에서 직접 부를 수 있나 (CORS 실측)

2026-12-18 03:48 KST에 직접 실행했다. [확인]

```
curl -s -i -X OPTIONS -H "Origin: https://example.vercel.app" \
  -H "Access-Control-Request-Method: GET" -H "Access-Control-Request-Headers: authorization" \
  https://apis-navi.kakaomobility.com/v1/directions
→ 200, Access-Control-Allow-Origin: https://example.vercel.app
       Access-Control-Allow-Methods: OPTIONS,GET,POST
       Access-Control-Allow-Headers: authorization

같은 요청, POST + authorization,content-type → /v1/waypoints/directions
→ 200, Allow-Origin 반사, Allow-Headers: authorization, content-type

같은 요청 → https://dapi.kakao.com/v2/local/search/keyword.json
→ 204, Access-Control-Allow-Origin: *
       Access-Control-Allow-Headers: Authorization, KA, Origin, X-Requested-With, Content-Type, Accept
```

- 실제 GET(잘못된 키)도 두 서버 모두 CORS 헤더를 붙여 401을 돌려준다. 브라우저가 응답을 읽을 수 있다. [확인]
- 결론: CORS는 막히지 않는다. 문제는 REST API 키다. 브라우저 코드에 넣으면 누구나 키를 꺼내 쿼터를 쓸 수 있다. [추론]
- REST 키의 "호출 허용 IP 주소"는 서버 IP용이다. 사용자 브라우저 IP는 정할 수 없어서 브라우저 호출 보호에는 못 쓴다. [확인] 설정 방식은 확인, 브라우저에 못 쓴다는 판단은 [추론]
- 장소 검색은 3-4의 JS SDK(`Places`)로 하면 JS 키(도메인 잠금)만 쓴다. 프록시가 필요 없다. [추론]
- 길찾기는 REST 키가 필요하므로 아래 프록시를 둔다.

### 4-6. 가장 작은 Vercel 프록시

Vercel 문서: `api/` 폴더의 파일이 함수가 되고, `export default { fetch(request) }` 웹 표준 형식을 지원한다. [확인] https://vercel.com/docs/functions/runtimes/node-js

파일: `app/api/route.ts` → 배포 후 `/api/route`

```ts
// 카카오모빌리티 다중 경유지 길찾기 프록시. REST 키는 서버에만 둔다.
export default {
  async fetch(request: Request) {
    if (request.method !== 'POST') return new Response('POST only', { status: 405 })
    const upstream = await fetch('https://apis-navi.kakaomobility.com/v1/waypoints/directions', {
      method: 'POST',
      headers: {
        Authorization: `KakaoAK ${process.env.KAKAO_REST_KEY}`,
        'Content-Type': 'application/json',
      },
      body: await request.text(),
    })
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { 'Content-Type': 'application/json' },
    })
  },
}
```

- 이 프록시는 본문을 그대로 넘긴다. 같은 출처에서만 부르므로 CORS 헤더가 필요 없다. 남이 이 주소를 직접 부르면 쿼터를 쓸 수 있다. 데모 하루에는 감수하고, 오래 쓸 거면 경유지 수 검사나 간단한 토큰을 붙인다. [추론]
- 환경 변수 이름에 `VITE_`를 붙이지 않는다. Vite는 `VITE_` 변수를 번들에 넣는다. [추론] Vite의 알려진 동작이다. 이번 조사에서 문서를 다시 열지는 않았다.

Vercel 환경 변수 설정 [확인] https://vercel.com/docs/environment-variables/manage-across-environments
- CLI: `vercel env add KAKAO_REST_KEY --environment production` (값은 프롬프트에 붙여 넣는다). preview, development도 같은 방식으로 추가한다.
- 대시보드: Project > Settings > Environment Variables에서 추가한다.
- 변수를 바꾼 뒤에는 다시 배포해야 반영된다. [추론] 배포 시점에 변수를 읽는 Vercel 동작 기준이다.
- 로컬: `vite dev`는 `api/`를 실행하지 않는다. `vercel dev`로 띄우거나 `vercel env pull .env.local` 후 `vercel dev`를 쓴다. [추론]

---

## 5. vaul (React 바텀시트)

- npm 최신 버전 1.1.2, 배포일 2024-12-14. 그 뒤 배포 없음. [확인] `npm view vaul` 실행 결과
- peerDependencies: `react: ^16.8 || ^17.0 || ^18.0 || ^19.0.0 || ^19.0.0-rc` (react-dom 같음). React 19를 공식 범위에 넣었다. [확인]
- 의존성: `@radix-ui/react-dialog ^1.1.1`. 이 저장소에는 1.3.5가 깔렸다. [확인] `npm ls` 결과
- 이 저장소의 `npm ls vaul react`는 react 19.3.1과 함께 경고 없이 풀린다. [확인]
- README 첫 줄 (2025-10-03 커밋 "Explain maintenance"): "This repo is unmaintained. I might come back to it at some point, but not in the near future. This was and always will be a hobby project and I simply don't have the time or will to work on it right now." [확인] https://github.com/emilkowalski/vaul
- 판단: 데모용으로는 그대로 써도 된다. 버그가 나와도 고쳐지지 않으므로 버전을 1.1.2에 고정한다. [추론]

---

## 6. 한눈에 보는 권장값

| 이름 | 값 | 근거 |
|---|---|---|
| 주간 기본요금 / 기본거리 | 4,800원 / 1,600m | [확인] 1-1 |
| 거리요금 | 131m당 100 / 120 / 140원 (주간 / 22~23·02~04 / 23~02) | [확인] 1-1 |
| 시간요금 | 30초당 100 / 120 / 140원, 15.72km/h 미만 | [확인] 1-1 |
| 심야 기본요금 | 5,800원 (20%), 6,700원 (40%) | [확인] 1-1 |
| 반올림 | 100원 단위 반올림 | [확인] 1-1 |
| taxiRevenuePerHour | 25,000원 | [추론] 2-3 |
| 기사 보장 시급 (1.5배) | 37,500원 | [추론] 2-3 |
| 지도 SDK 일 무료 | 300,000건 | [확인] 3-5 |
| 키워드 장소 검색 일 무료 | 100,000건 | [확인] 3-5 |
| 자동차 / 다중 경유지 길찾기 일 무료 | 10,000 / 5,000건 | [확인] 4-4 |
| 브라우저 CORS | 길찾기·로컬 모두 허용 | [확인] 4-5 |
| 길찾기 호출 경로 | `/api/route` 프록시 (REST 키 보호) | [추론] 4-6 |
| vaul | 1.1.2 고정, 유지보수 중단, React 19 지원 | [확인] 5 |
