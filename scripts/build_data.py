#!/usr/bin/env python3
"""N-ROUTE 시뮬레이터 데이터 빌드. 표준 라이브러리만 쓴다.

실행: python3 app/scripts/build_data.py
입력: analysis/raw/ (다운로드 캐시, git 밖), 작업 폴더의 .env (SEOUL_API_KEY), app/.env.local (KAKAO_REST_KEY)
출력: app/src/data/{hotspots,destinations.<id>,spots.hongdae,meta}.json

없는 캐시는 내려받는다 (서울 열린데이터광장 API, 카카오 로컬 API, OSM Overpass, 대도시권 생활인구 월 파일).
각 데이터셋의 OA 번호·제공기관·기간은 아래 INPUTS와 app/docs/data.md.
"""
import csv
import io
import json
import math
import os
import re
import sys
import time
import zipfile
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(APP)
RAW = os.path.join(ROOT, "analysis", "raw")
DATA = os.path.join(APP, "src", "data")

SALES_QUARTER = "20262"  # 상권 추정매출 분기
NIGHT_HOURS = ("01", "02", "03")
OD_DAYS = ("20261121", "20261122")  # 01~03시. 11/21(토) = 금요일 밤, 11/22(일) = 토요일 밤
BASELINE_OD_DAYS = ("20261118", "20261119")  # 수·목 01~03시. 평소 그 동에 있는 사람 (진단용)
RESIDENCE_DAYS = ("261117", "261118", "261119", "261124", "261125")  # 화·수·목 01~03시 = 평일 밤. 방문객이 적어 집 분포에 가깝다
N_HOTSPOTS = 5
WHOLESALE = ("가락시장", "노량진", "청과")  # 도매시장은 핫플이 아니다
OVERLAP_M = 1000  # 이미 뽑은 핫플과 이 거리 안이면 같은 상권으로 본다 (이태원역 / 이태원 관광특구)
RADIUS_M = 700
WALK_HOME_M = 1500  # 핫플 중심에서 이 안의 집은 걸어서 간다
SPOT_RADIUS_M = 1200
DEDUPE_M = 40
MAX_SPOTS = 60
SAFETY_M = 50
MIN_CELL_POP = 5  # 01~03시 평균 5명 미만 격자는 버린다 (파일 크기)
SIZE_LIMIT = 1_500_000

# TRDAR_CD → (id, 화면 이름, OSM 지하철역 이름). 핫플 중심 = 이 이름의 역 중 상권 중심에서 가장 가까운 역
NAMING = {
    "3120103": ("hongdae", "홍대입구", "홍대입구"),
    "3120046": ("itaewon", "이태원", "이태원"),
    "3001493": ("dongdaemun", "동대문", "동대문역사문화공원"),
    "3120189": ("gangnam", "강남역", "강남"),
    "3001492": ("myeongdong", "명동", "명동"),
}

OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
            "https://overpass.private.coffee/api/interpreter"]
OD_CT_URL = "https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?&useCache=false"

# 입력 데이터셋. 문서(app/docs/data.md)와 meta.json이 같이 쓴다.
INPUTS = [
    {"name": "서울시 상권분석서비스(추정매출-상권)", "oa": "OA-15572", "service": "VwsmTrdarSelngQq",
     "provider": "서울신용보증재단", "period": "2026년 2분기 (20262)", "use": "핫플 순위 (00~06시 매출)"},
    {"name": "서울시 상권분석서비스(영역-상권)", "oa": "OA-15560", "service": "TbgisTrdarRelm",
     "provider": "서울신용보증재단", "period": "조회일 기준 최신 (분기 갱신)", "use": "상권 중심 좌표, 구 이름·코드"},
    {"name": "행정동별 서울시 관내이동 생활인구(250m)", "oa": "OA-22851", "file": "250_ORGN_CT_IN_SE_YYYYMMDD.csv",
     "provider": "서울특별시·KT", "period": "2026-11-21, 11-22 01~03시 (비교용 11-18, 11-19)", "use": "목적지 구 비율 (서울 거주자)"},
    {"name": "행정동별 서울시 대도시권 생활인구(250m)", "oa": "OA-22850", "file": "250_ORGN_CT_202611.zip",
     "provider": "서울특별시·KT", "period": "2026-11-21, 11-22 01~03시", "use": "서울 밖 거주자 비율"},
    {"name": "[내국인] 서울 생활인구(250m)", "oa": "OA-22784", "file": "files/YYMMDD.zip",
     "provider": "서울특별시·KT", "period": "2026-11-17, 18, 19, 24, 25 01~03시", "use": "목적지 250m 격자 (집 분포)"},
    {"name": "서울시 안심귀갓길 안전시설물", "oa": "OA-21696", "service": "tbSafeReturnItem",
     "provider": "서울특별시", "period": "데이터 기준일 2022-11-09, 갱신 2023-04-21", "use": "스팟 safeRoute·streetlight·cctv 태그"},
    {"name": "OpenStreetMap (Overpass API)", "oa": None, "service": "overpass",
     "provider": "OpenStreetMap 기여자 (ODbL)", "period": "조회일 기준", "use": "스팟 후보 (편의점, 지하철 출구), 핫플 중심 (지하철역)"},
]


# --- 좌표 ---------------------------------------------------------------
_A, _F = 6378137.0, 1 / 298.257222101
_E2 = _F * (2 - _F)
_EP2 = _E2 / (1 - _E2)
UTMK = dict(lon0=127.5, lat0=38.0, k0=0.9996, fe=1000000, fn=2000000)  # EPSG:5179 (격자 번호의 기준)
K2000 = dict(lon0=127.0, lat0=38.0, k0=1.0, fe=200000, fn=500000)  # EPSG:5181 (상권영역 좌표)
LETTERS = "가나다라마바사아자차카타파하"


def _meridian(p):
    return _A * ((1 - _E2 / 4 - 3 * _E2**2 / 64 - 5 * _E2**3 / 256) * p
                 - (3 * _E2 / 8 + 3 * _E2**2 / 32 + 45 * _E2**3 / 1024) * math.sin(2 * p)
                 + (15 * _E2**2 / 256 + 45 * _E2**3 / 1024) * math.sin(4 * p)
                 - (35 * _E2**3 / 3072) * math.sin(6 * p))


def tm_forward(lat, lng, lon0, lat0, k0, fe, fn):
    p, l = math.radians(lat), math.radians(lng)
    n = _A / math.sqrt(1 - _E2 * math.sin(p) ** 2)
    t, c = math.tan(p) ** 2, _EP2 * math.cos(p) ** 2
    a = (l - math.radians(lon0)) * math.cos(p)
    x = k0 * n * (a + (1 - t + c) * a**3 / 6 + (5 - 18 * t + t * t + 72 * c - 58 * _EP2) * a**5 / 120)
    y = k0 * (_meridian(p) - _meridian(math.radians(lat0)) + n * math.tan(p) * (
        a * a / 2 + (5 - t + 9 * c + 4 * c * c) * a**4 / 24 + (61 - 58 * t + t * t + 600 * c - 330 * _EP2) * a**6 / 720))
    return fe + x, fn + y


def tm_inverse(x, y, lon0, lat0, k0, fe, fn):
    mu = (_meridian(math.radians(lat0)) + (y - fn) / k0) / (_A * (1 - _E2 / 4 - 3 * _E2**2 / 64 - 5 * _E2**3 / 256))
    e1 = (1 - math.sqrt(1 - _E2)) / (1 + math.sqrt(1 - _E2))
    p1 = (mu + (3 * e1 / 2 - 27 * e1**3 / 32) * math.sin(2 * mu) + (21 * e1**2 / 16 - 55 * e1**4 / 32) * math.sin(4 * mu)
          + (151 * e1**3 / 96) * math.sin(6 * mu) + (1097 * e1**4 / 512) * math.sin(8 * mu))
    c1, t1 = _EP2 * math.cos(p1) ** 2, math.tan(p1) ** 2
    n1 = _A / math.sqrt(1 - _E2 * math.sin(p1) ** 2)
    r1 = _A * (1 - _E2) / (1 - _E2 * math.sin(p1) ** 2) ** 1.5
    d = (x - fe) / (n1 * k0)
    lat = p1 - (n1 * math.tan(p1) / r1) * (d * d / 2 - (5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * _EP2) * d**4 / 24
                                           + (61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * _EP2 - 3 * c1 * c1) * d**6 / 720)
    lng = math.radians(lon0) + (d - (1 + 2 * t1 + c1) * d**3 / 6
                                + (5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * _EP2 + 24 * t1 * t1) * d**5 / 120) / math.cos(p1)
    return math.degrees(lat), math.degrees(lng)


def cell_latlng(cell_id):
    """국가지점번호 격자(예: 다사54005350) → 셀 중심 (위도, 경도)"""
    x = 700000 + LETTERS.index(cell_id[0]) * 100000 + int(cell_id[2:6]) * 10 + 125
    y = 1300000 + LETTERS.index(cell_id[1]) * 100000 + int(cell_id[6:10]) * 10 + 125
    return tm_inverse(x, y, **UTMK)


def dist_m(a, b):
    """(lat, lng) 두 점 사이 거리(m)"""
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(b[1] - a[1]) / 2) ** 2
    return 2 * 6371008.8 * math.asin(math.sqrt(h))


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0  # "*" = 3명 이하 비식별


# --- 내려받기 (캐시는 analysis/raw) ---------------------------------------
def api_key():
    for line in open(os.path.join(ROOT, ".env")):
        if line.startswith("SEOUL_API_KEY="):
            return line.strip().split("=", 1)[1]
    sys.exit(".env 에 SEOUL_API_KEY 가 없다")


def seoul_rows(service, *args):
    """서울 열린데이터광장 API를 1000건씩 끝까지 받아 row 목록으로. 키는 출력하지 않는다."""
    cache = os.path.join(RAW, "_".join((service,) + args) + ".json")
    if os.path.exists(cache):
        return json.load(open(cache))
    key = api_key()
    tail = "".join(quote(a) + "/" for a in args)

    def page(start):
        url = f"http://openapi.seoul.go.kr:8088/{key}/json/{service}/{start}/{start + 999}/{tail}"
        err = None
        for _ in range(3):
            try:
                return json.load(urlopen(url, timeout=60))[service]
            except Exception as e:  # 일시 오류는 재시도
                err = str(e).replace(key, "***")
        raise RuntimeError(f"{service} {start}: {err}")

    first = page(1)
    total = first["list_total_count"]
    with ThreadPoolExecutor(8) as ex:
        rest = list(ex.map(page, range(1001, total + 1, 1000)))
    rows = first["row"] + [r for p in rest for r in p["row"]]
    assert len(rows) == total, (service, len(rows), total)
    json.dump(rows, open(cache, "w"), ensure_ascii=False)
    return rows


def overpass(query, cache_name):
    """Overpass 질의. 공용 서버가 꽉 차면 백오프로 재시도하고 미러로 넘어간다. 응답 전체를 캐시."""
    cache = os.path.join(RAW, cache_name)
    if os.path.exists(cache):
        return json.load(open(cache))
    body = urlencode({"data": query}).encode()
    for attempt in range(5):
        for url in OVERPASS:
            try:
                req = Request(url, body, {"User-Agent": "n-route-hackathon/1.0"})
                raw = urlopen(req, timeout=120).read().decode("utf8")
                if raw.lstrip().startswith("{"):
                    res = json.loads(raw)
                    res["_endpoint"] = url
                    json.dump(res, open(cache, "w"), ensure_ascii=False)
                    return res
            except Exception as e:
                print(f"  overpass {url.split('/')[2]} 실패: {type(e).__name__}", file=sys.stderr)
        time.sleep(10 * (attempt + 1))
    sys.exit("Overpass 응답을 못 받았다")


def kakao_key():
    for line in open(os.path.join(APP, ".env.local")):
        if line.startswith("KAKAO_REST_KEY="):
            return line.strip().split("=", 1)[1]
    sys.exit("app/.env.local 에 KAKAO_REST_KEY 가 없다")


def kakao_stores(center, cache_name):
    """카카오 로컬 카테고리 검색(CS2 편의점)으로 center 둘레 SPOT_RADIUS_M 정사각형 안 편의점을 전부 받는다.
    한 질의는 45개까지만 주므로, 45개를 넘는 칸은 4등분해서 다시 묻는다. 응답 전체를 캐시."""
    cache = os.path.join(RAW, cache_name)
    if os.path.exists(cache):
        return json.load(open(cache))
    key = kakao_key()
    dlat = SPOT_RADIUS_M / 111_320
    dlng = SPOT_RADIUS_M / (111_320 * math.cos(math.radians(center[0])))
    found = {}

    def get(rect, page):
        url = ("https://dapi.kakao.com/v2/local/search/category.json?category_group_code=CS2&size=15"
               f"&page={page}&rect={rect[1]:.6f},{rect[0]:.6f},{rect[3]:.6f},{rect[2]:.6f}")
        return json.load(urlopen(Request(url, headers={"Authorization": f"KakaoAK {key}"}), timeout=30))

    def walk(rect):  # rect = (lat1, lng1, lat2, lng2)
        first = get(rect, 1)
        if first["meta"]["total_count"] > 45:
            mla, mlo = (rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2
            for r in ((rect[0], rect[1], mla, mlo), (rect[0], mlo, mla, rect[3]),
                      (mla, rect[1], rect[2], mlo), (mla, mlo, rect[2], rect[3])):
                walk(r)
            return
        docs, page, meta = first["documents"], 1, first["meta"]
        while not meta["is_end"]:
            page += 1
            res = get(rect, page)
            docs, meta = docs + res["documents"], res["meta"]
        for d in docs:
            found[d["id"]] = d

    walk((center[0] - dlat, center[1] - dlng, center[0] + dlat, center[1] + dlng))
    res = {"documents": sorted(found.values(), key=lambda d: d["id"]), "_fetchedAt": datetime.now(timezone.utc).isoformat(timespec="seconds")}
    json.dump(res, open(cache, "w"), ensure_ascii=False)
    return res


def od_ct_zip():
    """대도시권 생활인구 11월 월 파일 (약 440MB). 없으면 받는다."""
    path = os.path.join(RAW, "od_ct", "250_ORGN_CT_202611.zip")
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        print("  대도시권 생활인구 11월 파일 내려받는 중 (약 440MB)", file=sys.stderr)
        body = urlencode({"infId": "OA-22850", "seqNo": "", "seq": "2611", "infSeq": "1"}).encode()
        tmp = path + ".part"
        with urlopen(Request(OD_CT_URL, body, {"User-Agent": "Mozilla/5.0"}), timeout=120) as r, open(tmp, "wb") as f:
            while True:
                chunk = r.read(1 << 20)
                if not chunk:
                    break
                f.write(chunk)
        zipfile.ZipFile(tmp).testzip()
        os.replace(tmp, path)
    return path


# --- 핫플 ---------------------------------------------------------------
def pick_hotspots(sales, relm, stations):
    """00~06시 추정매출 순위에서 도매시장·겹치는 상권을 빼고 N개. 중심 = 상권 중심에서 가장 가까운 같은 이름 지하철역."""
    total = {}
    for r in sales:
        t = total.setdefault(r["TRDAR_CD"], {"nm": r["TRDAR_CD_NM"], "amt": 0.0})
        t["amt"] += num(r["TMZON_00_06_SELNG_AMT"])
    out = []
    for cd, t in sorted(total.items(), key=lambda kv: -kv[1]["amt"]):
        if cd not in relm or any(w in t["nm"] for w in WHOLESALE):
            continue
        area = relm[cd]
        centroid = tm_inverse(float(area["XCNTS_VALUE"]), float(area["YDNTS_VALUE"]), **K2000)
        if any(dist_m(centroid, h["centroid"]) < OVERLAP_M for h in out):
            continue
        if cd not in NAMING:
            sys.exit(f"NAMING 에 {cd} {t['nm']} 가 없다. 순위가 바뀌었다. 이름·역을 추가하라")
        hid, name, station = NAMING[cd]
        st = min((s for s in stations if s["name"] == station), key=lambda s: dist_m(centroid, s["pos"]))
        assert dist_m(centroid, st["pos"]) < 1500, (name, "역이 상권 중심에서 너무 멀다")
        out.append({"id": hid, "name": name, "trdar": t["nm"], "sales00_06_eok": round(t["amt"] / 1e8, 1),
                    "centroid": centroid, "center": st["pos"], "station": station})
        if len(out) == N_HOTSPOTS:
            break
    return out


# --- 생활인구 -------------------------------------------------------------
def residence_cells(days):
    """days의 01~03시 평균 인구. {격자: (평균 인구, 행정동 코드)}. 격자가 동 경계에 걸리면 인구가 큰 동"""
    pop = defaultdict(float)
    by_dong = defaultdict(lambda: defaultdict(float))
    for day in days:
        z = zipfile.ZipFile(os.path.join(RAW, "files", day + ".zip"))
        with z.open(z.namelist()[0]) as f:
            rd = csv.reader(io.TextIOWrapper(f, encoding="cp949", newline=""))
            next(rd)
            for r in rd:
                if r[1] in NIGHT_HOURS:
                    v = num(r[4])
                    pop[r[3]] += v
                    by_dong[r[3]][r[2].strip()] += v
    n = len(days) * len(NIGHT_HOURS)
    return {c: (p / n, max(by_dong[c], key=by_dong[c].get)) for c, p in pop.items()}


def od_sums(open_member, dongs, code_col, val_col):
    """OD 파일 하나에서 01~03시 합계. {행정동: {거주지코드: 인구}}. 열 번호는 파일마다 다르다 (대도시권 파일은 '순위' 열이 하나 더 있다)"""
    out = {d: defaultdict(float) for d in dongs}
    with open_member() as f:
        rd = csv.reader(io.TextIOWrapper(f, encoding="cp949", newline=""))
        next(rd)
        for r in rd:
            if r[1] in NIGHT_HOURS and r[2].strip() in out:
                out[r[2].strip()][r[code_col].strip()] += num(r[val_col])
    return out


def merge(a, b):
    for d, m in b.items():
        for k, v in m.items():
            a[d][k] += v
    return a


def read_od(dongs):
    """(금·토 밤 서울 구별 합계, 평일 밤 서울 구별 합계, 금·토 밤 대도시권 거주지별 합계). 모두 01~03시"""
    seoul = {d: defaultdict(float) for d in dongs}
    base = {d: defaultdict(float) for d in dongs}
    metro = {d: defaultdict(float) for d in dongs}
    for days, acc in ((OD_DAYS, seoul), (BASELINE_OD_DAYS, base)):
        for day in days:
            path = os.path.join(RAW, "od", f"250_ORGN_CT_IN_SE_{day}.csv")
            merge(acc, od_sums(lambda: open(path, "rb"), dongs, 3, 4))
    z = zipfile.ZipFile(od_ct_zip())
    for day in OD_DAYS:
        member = next(n for n in z.namelist() if day in n)
        merge(metro, od_sums(lambda: z.open(member), dongs, 4, 5))
    return seoul, base, metro


# --- OSM 스팟 -------------------------------------------------------------
GENERIC_CHAINS = {"GS25", "CU", "세븐일레븐", "이마트24", "지에스25", "Ministop", "미니스톱", "eMart24", "NEWDAYS"}


def osm_pos(e):
    c = e if "lat" in e else e["center"]
    return (c["lat"], c["lon"])


def store_name(t):
    """편의점 이름. 체인 이름만 있으면 지점명, 없으면 도로명 주소로 구분한다. 구분할 수 없으면 None"""
    base = t.get("name:ko") or t.get("name")
    if not base:
        return None
    if base not in GENERIC_CHAINS and base != t.get("brand"):
        return base + " 앞"
    if t.get("branch"):
        return f"{base} {t['branch']} 앞"
    if t.get("addr:street") and t.get("addr:housenumber"):
        return f"{base} {t['addr:street']} {t['addr:housenumber']} 앞"
    return None


def spot_candidates(osm, center):
    out, skipped = [], 0
    for e in osm["elements"]:
        t, pos = e["tags"], osm_pos(e)
        if dist_m(center, pos) > SPOT_RADIUS_M:
            continue
        if t.get("railway") == "subway_entrance":
            m = re.match(r"^(.+?역)\s*(\d+(?:-\d+)?)\s*번\s*출구$", t.get("description:ko") or t.get("description") or "")
            name, prio, h24 = (f"{m[1]} {m[2]}번 출구", 0, False) if m else (None, 0, False)
        else:
            continue  # 편의점은 카카오에서 받는다 (kakao_store_candidates)
        if not name:
            skipped += 1
            continue
        out.append({"id": f"osm-{e['type'][0]}{e['id']}", "name": name, "pos": pos, "prio": prio, "h24": h24})
    return out, skipped


def kakao_store_candidates(kakao, osm, center):
    """카카오 편의점. 카카오는 영업시간을 주지 않아서, 30m 안에 opening_hours=24/7 인 OSM 편의점이 있으면 24시로 본다"""
    osm24 = [osm_pos(e) for e in osm["elements"]
             if e["tags"].get("shop") == "convenience" and e["tags"].get("opening_hours", "").strip() == "24/7"]
    out = []
    for d in kakao["documents"]:
        pos = (float(d["y"]), float(d["x"]))
        if dist_m(center, pos) > SPOT_RADIUS_M:
            continue
        h24 = any(dist_m(pos, p) <= 30 for p in osm24)
        out.append({"id": f"kakao-{d['id']}", "name": d["place_name"] + " 앞", "pos": pos, "prio": 1 if h24 else 2, "h24": h24})
    return out


def thin(cands, center):
    """우선순위(출구 > 24시 편의점 > 나머지) 순으로 고른다. 출구가 끼면 40m, 편의점끼리는 gap m 이상 떨어진 것만 남긴다.
    60개를 넘으면 편의점 gap을 10m씩 넓힌다. 출구는 줄이지 않는다."""
    cands = sorted(cands, key=lambda s: (s["prio"], dist_m(center, s["pos"])))
    gap = DEDUPE_M
    while True:
        kept = []
        for s in cands:
            if all(dist_m(s["pos"], k["pos"]) >= (DEDUPE_M if 0 in (s["prio"], k["prio"]) else gap) for k in kept):
                kept.append(s)
        if len(kept) <= MAX_SPOTS:
            return kept, gap
        gap += 10  # ponytail: 편의점 간격만 균등하게 넓힌다. 걸을 수 있는 거리(5분) 안에 스팟이 있는지는 따로 보장하지 않는다


def safety_facilities():
    """안심귀갓길 안전시설물 (lat, lng, 시설코드). 302 CCTV, 305 보안등. 시설은 모두 안심귀갓길에 속한다"""
    out = []
    for r in seoul_rows("tbSafeReturnItem"):
        m = re.search(r"POINT\s*\(\s*([\d.]+)\s+([\d.]+)", r["POINT_WKT"] or "")
        if m:
            out.append((float(m[2]), float(m[1]), r["FACI_CODE"]))
    return out


def safety_tags(spot, facilities):
    near = {code for lat, lng, code in facilities if dist_m(spot["pos"], (lat, lng)) <= SAFETY_M}
    tags = []
    if near:
        tags.append("safeRoute")
    if "305" in near:
        tags.append("streetlight")
    if "302" in near:
        tags.append("cctv")
    if spot["h24"]:
        tags.append("open24h")
    return tags


# --- 조립 -----------------------------------------------------------------
def dump(name, obj):
    path = os.path.join(DATA, name)
    with open(path, "w", encoding="utf8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    return os.path.getsize(path)


def selfcheck():
    x, y = tm_forward(37.5666, 126.9784, **UTMK)  # 서울시청은 UTM-K 약 (953900, 1952050)
    assert abs(x - 953900) < 300 and abs(y - 1952050) < 300, (x, y)
    lat, lng = tm_inverse(x, y, **UTMK)
    assert abs(lat - 37.5666) < 1e-6 and abs(lng - 126.9784) < 1e-6
    lat, lng = tm_inverse(*tm_forward(37.5566, 126.9234, **K2000), **K2000)
    assert abs(lat - 37.5566) < 1e-6 and abs(lng - 126.9234) < 1e-6
    assert dist_m(cell_latlng("다사54005350"), (37.5666, 126.9784)) < 3000  # 종로구 청운효자동


def check_inputs():
    """일별 원본은 포털이 월 파일로 합친 뒤 지운다. 이미 받아 둔 파일이 없으면 어디서 받는지 알려준다."""
    need = [os.path.join(RAW, "od", f"250_ORGN_CT_IN_SE_{d}.csv") for d in OD_DAYS + BASELINE_OD_DAYS]
    need += [os.path.join(RAW, "files", d + ".zip") for d in RESIDENCE_DAYS]
    missing = [p for p in need if not os.path.exists(p)]
    if missing:
        sys.exit("없는 파일. OA-22851(IN_SE csv)과 OA-22784(files/*.zip)의 11월 월 파일에서 해당 날짜를 꺼내 둔다:\n" + "\n".join(missing))


def main():
    selfcheck()
    check_inputs()
    os.makedirs(DATA, exist_ok=True)
    os.makedirs(RAW, exist_ok=True)

    sales = seoul_rows("VwsmTrdarSelngQq", SALES_QUARTER)
    relm_rows = seoul_rows("TbgisTrdarRelm")
    relm = {r["TRDAR_CD"]: r for r in relm_rows}
    gu_name = {r["SIGNGU_CD"]: r["SIGNGU_CD_NM"] for r in relm_rows}
    dong_name = {r["ADSTRD_CD"]: r["ADSTRD_CD_NM"] for r in relm_rows}
    assert len(gu_name) == 25, gu_name

    osm_st = overpass('[out:json][timeout:90];node["railway"="station"]["station"="subway"](37.41,126.76,37.72,127.19);out;',
                      "osm_subway_stations.json")
    stations = [{"name": e["tags"].get("name", ""), "pos": (e["lat"], e["lon"])} for e in osm_st["elements"]]
    hotspots = pick_hotspots(sales, relm, stations)
    assert hotspots[0]["id"] == "hongdae", [h["id"] for h in hotspots]

    # 행정동 = 핫플 중심이 놓인 250m 격자의 동
    cells = residence_cells(RESIDENCE_DAYS)
    latlng = {c: cell_latlng(c) for c in cells}
    for h in hotspots:
        near = min(cells, key=lambda c: dist_m(h["center"], latlng[c]))
        h["dong"] = cells[near][1]
    assert dong_name.get(hotspots[0]["dong"]) == "서교동", hotspots[0]["dong"]
    dongs = sorted({h["dong"] for h in hotspots})

    # 목적지 구 비율 (서울 거주자만) + 서울 밖 비율
    seoul, base, metro = read_od(dongs)

    by_gu = defaultdict(list)  # 구 코드 → [lat, lng, 인구]
    for c, (p, d) in cells.items():
        if round(p) >= MIN_CELL_POP:
            by_gu[d[:5]].append((latlng[c][0], latlng[c][1], p))

    sizes, meta_hot = {}, {}
    for h in hotspots:
        s = seoul[h["dong"]]
        seoul_total = sum(s.values())
        m = metro[h["dong"]]
        all_total = sum(m.values())
        assert abs(m["11000"] - seoul_total) / seoul_total < 0.02, (h["id"], m["11000"], seoul_total)  # 두 파일의 서울 거주자 합이 같아야 한다
        # 귀가 수요 = 금·토 밤에 평소(수·목 밤)보다 더 있는 사람. 01~03시 체류자 대부분은 그 동네 주민이라
        # 전체 체류자 비율을 쓰면 그 동네 구가 커진다(홍대 마포 69%). 늘어난 사람이 5% 미만이면 전체 비율로 대신한다
        extra = {g: max(0.0, v / len(OD_DAYS) - base[h["dong"]][g] / len(BASELINE_OD_DAYS)) for g, v in s.items()}
        extra_total = sum(extra.values())
        extra_ratio = round(extra_total / (seoul_total / len(OD_DAYS)), 4)
        weight, weight_total = (extra, extra_total) if extra_ratio >= 0.05 else (s, seoul_total)
        pool = []
        for gu, v in sorted(weight.items(), key=lambda kv: -kv[1]):
            far = [[round(la, 5), round(lo, 5), round(w)] for la, lo, w in by_gu.get(gu, [])
                   if dist_m(h["center"], (la, lo)) > WALK_HOME_M]
            if v > 0 and far:
                pool.append({"gu": gu, "guName": gu_name[gu], "share": v, "cells": far})
        kept_total = sum(p["share"] for p in pool)
        for p in pool:
            p["share"] = round(p["share"] / kept_total, 5)
        sizes[h["id"]] = dump(f"destinations.{h['id']}.json", pool)
        meta_hot[h["id"]] = {
            "dongName": dong_name.get(h["dong"], h["dong"]),
            "avgPresent": round(all_total / (len(OD_DAYS) * len(NIGHT_HOURS))),  # 6개 시각(2일 x 01·02·03시) 평균 체류 인구
            "seoulResidentShare": round(m["11000"] / all_total, 4),
            "outsideSeoulShare": round(sum(v for k, v in m.items() if k not in ("11000", "\\N")) / all_total, 4),
            "unknownResidenceShare": round(m["\\N"] / all_total, 4),
            "topGu": [[p["guName"], p["share"]] for p in pool[:5]],
            "extraVsWeekday": {
                "shareOfSeoulResidents": extra_ratio,
                # 늘어난 사람이 5% 미만이면 구별 분포는 잡음이라 싣지 않는다
                "topGu": [[gu_name[g], round(v / extra_total, 4)] for g, v in sorted(extra.items(), key=lambda kv: -kv[1])[:5]]
                if extra_ratio >= 0.05 else None},
        }

    hot_json = [{"id": h["id"], "name": h["name"], "center": {"lat": round(h["center"][0], 5), "lng": round(h["center"][1], 5)},
                 "dongCode": h["dong"], "radiusM": RADIUS_M} for h in hotspots]
    sizes["hotspots"] = dump("hotspots.json", hot_json)

    # 스팟 (홍대)
    hd = hotspots[0]
    la, lo = hd["center"]
    osm = overpass(f'[out:json][timeout:90];(node(around:{SPOT_RADIUS_M},{la:.5f},{lo:.5f})["shop"="convenience"];'
                   f'way(around:{SPOT_RADIUS_M},{la:.5f},{lo:.5f})["shop"="convenience"];'
                   f'node(around:{SPOT_RADIUS_M},{la:.5f},{lo:.5f})["railway"="subway_entrance"];);out center tags;',
                   f"osm_spots_{la:.4f}_{lo:.4f}.json")
    kakao = kakao_stores(hd["center"], f"kakao_cs2_{la:.4f}_{lo:.4f}.json")
    exits, skipped = spot_candidates(osm, hd["center"])
    cands = exits + kakao_store_candidates(kakao, osm, hd["center"])
    kept, gap = thin(cands, hd["center"])
    kept.sort(key=lambda s: dist_m(hd["center"], s["pos"]))
    fac = safety_facilities()
    spots = [{"id": s["id"], "name": s["name"], "pos": {"lat": round(s["pos"][0], 5), "lng": round(s["pos"][1], 5)},
              "safety": safety_tags(s, fac)} for s in kept]
    assert 20 <= len(spots) <= MAX_SPOTS, len(spots)
    sizes["spots.hongdae"] = dump("spots.hongdae.json", spots)
    tag_count = {t: sum(t in s["safety"] for s in spots) for t in ("safeRoute", "streetlight", "cctv", "open24h")}

    meta = {
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "script": "app/scripts/build_data.py",
        "inputs": INPUTS,
        "hotspotRanking": [{"id": h["id"], "name": h["name"], "trdar": h["trdar"], "sales00_06_eok": h["sales00_06_eok"],
                            "centerStation": h["station"]} for h in hotspots],
        "destinations": {
            "method": "OA-22851(서울 거주자 구별) 금·토 밤 01~03시 합. extraVsWeekday = 금·토 밤 일평균 − 수·목 밤(BASELINE) 일평균, 0 미만은 0 (앱 share에 씀. 5% 미만이면 전체 체류자 비율). 서울 밖 비율 = OA-22850 같은 시간대의 서울(11000) 외 거주지 합 / 전체",
            "cellsWeightDays": list(RESIDENCE_DAYS), "baselineDays": list(BASELINE_OD_DAYS), "walkHomeM": WALK_HOME_M, "minCellPop": MIN_CELL_POP,
            "perHotspot": meta_hot},
        "spots": {"source": "지하철 출구 = OSM, 편의점 = 카카오 로컬 카테고리 검색(CS2), 24시 여부 = OSM opening_hours 30m 매칭", "kakaoFetchedAt": kakao["_fetchedAt"], "kakaoStores": len(kakao["documents"]), "osmEndpoint": osm["_endpoint"], "osmBase": osm.get("osm3s", {}).get("timestamp_osm_base"),
                  "candidates": len(cands), "skippedNoName": skipped, "dedupeM": DEDUPE_M, "storeGapM": gap, "count": len(spots),
                  "safetyM": SAFETY_M, "tagCount": tag_count,
                  "safetyNote": "안심귀갓길 안전시설물(OA-21696)만 쓴다. safeRoute = 시설 아무거나 50m 안, streetlight = 보안등(305), cctv = CCTV(302). 이 데이터는 안심귀갓길 362곳만 담는다"},
        "files": {},
    }
    meta["files"] = dict(sizes)
    sizes["meta"] = dump("meta.json", meta)

    total = sum(os.path.getsize(os.path.join(DATA, f)) for f in os.listdir(DATA))
    assert total < SIZE_LIMIT, total
    print(json.dumps({"hotspots": [(h["id"], h["dong"], dong_name.get(h["dong"])) for h in hotspots], "files": sizes,
                      "totalBytes": total, "spots": len(spots), "tags": tag_count, "skippedNoName": skipped,
                      "storeGapM": gap, "perHotspot": meta_hot}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
