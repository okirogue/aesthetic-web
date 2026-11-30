#!/usr/bin/env python3
"""재무제표 수집기 — DART OpenAPI(단일회사 전체 재무제표, 연결)에서 추적 6사의 최근 분기 재무를 financials.json으로 저장.

- 환경변수 DART_API_KEY 필요 (GitHub Actions 시크릿)
- 분기 라벨은 기간 종료일 기준 달력 분기(예: 2026-09-30 → 3Q26). 9월 결산 법인(한스바이오메드)도 같은 축에 맞춤
- 손익: 분기·반기 보고서의 3개월 금액 사용, 결산 분기 = 연간 − 3분기 누적
- 현금흐름: 누적 공시 → 직전 누적과의 차이로 분기값 계산
- 단위 억원(소수 1자리). 계정은 표준 계정ID 우선, 없으면 계정명으로 매칭한 주요 항목만
사용: python scripts/fin_collect.py [연수=6]
"""
import io, json, os, re, sys, time, zipfile, datetime, pathlib, urllib.request, urllib.parse
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "financials.json"
API = "https://opendart.fss.or.kr/api"
KEY = os.environ.get("DART_API_KEY", "").strip()
YEARS = 6
FULL = len(sys.argv) > 1 and sys.argv[1] == "full"
KEEP_Q = 20
COMPANIES = [("파마리서치", "214450"), ("휴젤", "145020"), ("클래시스", "214150"),
             ("에이피알", "278470"), ("엘앤씨바이오", "290650"), ("한스바이오메드", "042520")]
REPRTS = ["11013", "11012", "11014", "11011"]   # 1분기, 반기, 3분기, 사업보고서 (회계연도 내 순서)

# (표시명, [계정ID...], 계정명 정규식)
ROWS = {
 "IS": [("매출액", ["ifrs-full_Revenue"], r"^(매출액|영업수익|수익\(매출액\))$"),
        ("매출원가", ["ifrs-full_CostOfSales"], r"^매출원가$"),
        ("매출총이익", ["ifrs-full_GrossProfit"], r"^매출총이익"),
        ("판매비와관리비", ["dart_TotalSellingGeneralAdministrativeExpenses"], r"^판매비와관리비$"),
        ("영업이익", ["dart_OperatingIncomeLoss"], r"^영업이익"),
        ("법인세차감전이익", ["ifrs-full_ProfitLossBeforeTax"], r"^법인세(비용)?차감전"),
        ("당기순이익", ["ifrs-full_ProfitLoss"], r"^(분기|반기|당기)?순이익"),
        ("지배주주순이익", ["ifrs-full_ProfitLossAttributableToOwnersOfParent"], r"지배기업.*소유주")],
 "BS": [("자산총계", ["ifrs-full_Assets"], r"^자산총계$"),
        ("유동자산", ["ifrs-full_CurrentAssets"], r"^유동자산$"),
        ("현금및현금성자산", ["ifrs-full_CashAndCashEquivalents"], r"^현금및현금성자산$"),
        ("매출채권", ["dart_ShortTermTradeReceivable", "ifrs-full_TradeAndOtherCurrentReceivables", "ifrs-full_CurrentTradeReceivables"], r"^매출채권"),
        ("재고자산", ["ifrs-full_Inventories"], r"^재고자산$"),
        ("비유동자산", ["ifrs-full_NoncurrentAssets"], r"^비유동자산$"),
        ("유형자산", ["ifrs-full_PropertyPlantAndEquipment"], r"^유형자산$"),
        ("무형자산", ["ifrs-full_IntangibleAssetsOtherThanGoodwill", "ifrs-full_IntangibleAssetsAndGoodwill"], r"^무형자산"),
        ("부채총계", ["ifrs-full_Liabilities"], r"^부채총계$"),
        ("유동부채", ["ifrs-full_CurrentLiabilities"], r"^유동부채$"),
        ("비유동부채", ["ifrs-full_NoncurrentLiabilities"], r"^비유동부채$"),
        ("자본총계", ["ifrs-full_Equity"], r"^자본총계$"),
        ("지배주주지분", ["ifrs-full_EquityAttributableToOwnersOfParent"], r"지배기업.*소유주"),
        ("이익잉여금", ["ifrs-full_RetainedEarnings"], r"^이익잉여금")],
 "CF": [("영업활동현금흐름", ["ifrs-full_CashFlowsFromUsedInOperatingActivities"], r"^영업활동.*현금흐름"),
        ("투자활동현금흐름", ["ifrs-full_CashFlowsFromUsedInInvestingActivities"], r"^투자활동.*현금흐름"),
        ("재무활동현금흐름", ["ifrs-full_CashFlowsFromUsedInFinancingActivities"], r"^재무활동.*현금흐름"),
        ("유형자산의 취득", ["ifrs-full_PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities"], r"^유형자산의?취득$"),
        ("배당금 지급", ["ifrs-full_DividendsPaidClassifiedAsFinancingActivities"], r"^배당금의?지급$")],
}


def http(url, raw=False, timeout=20):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=timeout) as r:
        b = r.read()
    return b if raw else json.loads(b.decode("utf-8"))


def corp_codes():
    z = zipfile.ZipFile(io.BytesIO(http(f"{API}/corpCode.xml?crtfc_key={KEY}", raw=True, timeout=90)))
    root = ET.fromstring(z.read(z.namelist()[0]))
    want = {c for _, c in COMPANIES}
    return {e.findtext("stock_code").strip(): e.findtext("corp_code").strip()
            for e in root.iter("list") if (e.findtext("stock_code") or "").strip() in want}


def num(s):
    s = (s or "").replace(",", "").strip()
    if not s or s == "-":
        return None
    try:
        return float(s)
    except ValueError:
        return None


def period_end(year, reprt, acc_mt, shift=0):
    """보고서의 기간 종료일. 전체 재무제표 API에는 기간 날짜가 없어 사업연도·보고서 코드·결산월로 계산한다.
    사업연도 시작월 = 결산월 다음 달. 1분기/반기/3분기/사업보고서 = 시작 후 3/6/9/12개월째 말일."""
    import calendar
    months = {"11013": 3, "11012": 6, "11014": 9, "11011": 12}[reprt]
    start_m = acc_mt % 12 + 1
    y, m = year + shift, start_m + months - 1
    y += (m - 1) // 12; m = (m - 1) % 12 + 1
    return f"{y:04d}-{m:02d}-{calendar.monthrange(y, m)[1]:02d}"


def pick(items, sj_list, ids, name_re):
    """첫 매칭 항목. 손익은 IS 우선, 없으면 CIS(단일 포괄손익계산서)."""
    for sj in sj_list:
        cand = [it for it in items if it.get("sj_div") == sj]
        for aid in ids:
            for it in cand:
                if it.get("account_id") == aid:
                    return it
        rx = re.compile(name_re)
        for it in cand:
            if rx.search(re.sub(r"\s+", "", it.get("account_nm") or "")):
                return it
    return None


def qlabel(end):
    y, m = int(end[:4]), int(end[5:7])
    return f"{(m - 1) // 3 + 1}Q{str(y)[2:]}"


def build(fetch, this_year, years, acc_mt, today):
    """fetch(year, reprt) → list|None. 회계연도 단위로 분기값(원)을 만들어 {종료일: {IS,BS,CF}} 로 돌려준다."""
    raw = {}   # (year, reprt) -> {"IS":{},"BS":{},"CF":{}}
    for year in range(this_year - years + 1, this_year + 1):
        cum_is, cum_cf = {}, {}
        for reprt in REPRTS:
            items = fetch(year, reprt)
            if not items:
                continue
            p = raw.setdefault((year, reprt), {"IS": {}, "BS": {}, "CF": {}})
            for name, ids, rx in ROWS["BS"]:
                it = pick(items, ["BS"], ids, rx)
                if it and num(it.get("thstrm_amount")) is not None:
                    p["BS"][name] = num(it["thstrm_amount"])
            for name, ids, rx in ROWS["IS"]:
                it = pick(items, ["IS", "CIS"], ids, rx)
                if not it:
                    continue
                amt, add = num(it.get("thstrm_amount")), num(it.get("thstrm_add_amount"))
                if amt is None:
                    continue
                if reprt == "11011":                      # 연간 → 결산 분기 = 연간 − 직전 누적
                    if name in cum_is:
                        p["IS"][name] = amt - cum_is[name]
                    cum_is[name] = amt
                else:
                    p["IS"][name] = amt                  # 3개월 금액
                    cum_is[name] = add if add is not None else cum_is.get(name, 0) + amt
            for name, ids, rx in ROWS["CF"]:
                it = pick(items, ["CF"], ids, rx)
                if not it or num(it.get("thstrm_amount")) is None:
                    continue
                cum = num(it["thstrm_amount"])
                if reprt == "11013":
                    p["CF"][name] = cum
                elif name in cum_cf:
                    p["CF"][name] = cum - cum_cf[name]
                cum_cf[name] = cum
    # 12월 결산이 아닌 법인은 사업연도 표기가 시작연도/종료연도 중 무엇인지 불확실 → 미래 날짜가 나오면 1년 당김
    shift = 0
    if raw and max(period_end(y, r, acc_mt) for (y, r) in raw) > today:
        shift = -1
    return {period_end(y, r, acc_mt, shift): v for (y, r), v in raw.items()}


def main():
    if not KEY:
        print("DART_API_KEY 없음 — 저장소 Settings > Secrets and variables > Actions 에 DART_API_KEY 등록 필요"); sys.exit(1)
    codes = corp_codes()
    print("corp_code", len(codes), "개 확인", flush=True)
    now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9)))
    today = now.strftime("%Y-%m-%d")
    old = {}
    if OUT.exists():
        try:
            old = json.loads(OUT.read_text(encoding="utf-8")).get("companies", {})
        except Exception:
            old = {}
    doc = {"updated": now.strftime("%Y-%m-%d %H:%M"), "unit": "억원", "basis": "연결(CFS) · DART 공시", "order": [c for c, _ in COMPANIES], "companies": {}}
    for co, code in COMPANIES:
        cc = codes.get(code)
        if not cc:
            print(f"[skip] {co}: corp_code 없음"); continue
        try:
            acc_mt = int(http(f"{API}/company.json?crtfc_key={KEY}&corp_code={cc}").get("acc_mt") or 12)
        except Exception:
            acc_mt = 12
        stat = {"fail": 0, "streak": 0, "codes": {}}

        def fetch(year, reprt, cc=cc, stat=stat, co=co):
            if stat["streak"] >= 3:      # 연속 실패 → 이 회사는 더 시도하지 않음
                return None
            q = urllib.parse.urlencode({"crtfc_key": KEY, "corp_code": cc, "bsns_year": year, "reprt_code": reprt, "fs_div": "CFS"})
            t0 = time.time()
            try:
                j = http(f"{API}/fnlttSinglAcntAll.json?{q}", timeout=40)
            except Exception as e:
                stat["fail"] += 1; stat["streak"] += 1
                print(f"[fail] {co} {year} {reprt}: {type(e).__name__} ({time.time()-t0:.0f}s)", flush=True); return None
            stat["streak"] = 0
            st = j.get("status")
            stat["codes"][st] = stat["codes"].get(st, 0) + 1
            if st == "000":
                return j.get("list")
            if st != "013":              # 013 = 조회된 데이터 없음(정상)
                print(f"[dart] {co} {year} {reprt}: status {st} {str(j.get('message'))[:60]}", flush=True)
            return None

        # 기존 데이터가 충분하면 최근 2개 사업연도만 다시 받는다(호출이 건당 수 초라 전체는 15분 이상)
        prev = old.get(co) or {}
        merged = {}
        for i, e in enumerate(prev.get("ends") or []):
            merged[e] = {sj: {k: (v[i] * 1e8 if v[i] is not None else None) for k, v in (prev.get(sj) or {}).items()} for sj in ("IS", "BS", "CF")}
        years = 2 if len(merged) >= 16 and not FULL else YEARS
        t0 = time.time()
        fresh = build(fetch, now.year, years, acc_mt, today)
        for e, v in fresh.items():
            merged[e] = v
        ends = sorted(merged)[-KEEP_Q:]
        d = {"code": code, "acc_mt": acc_mt, "periods": [qlabel(e) for e in ends], "ends": ends}
        for sj in ("IS", "BS", "CF"):
            d[sj] = {}
            for name, _, _ in ROWS[sj]:
                vals = [merged[e][sj].get(name) for e in ends]
                if any(v is not None for v in vals):
                    d[sj][name] = [None if v is None else round(v / 1e8, 1) for v in vals]
        doc["companies"][co] = d
        print(f"{co}: {len(ends)}분기 {d['periods'][:1]}~{d['periods'][-1:]} IS {len(d['IS'])} BS {len(d['BS'])} CF {len(d['CF'])} · {years}개년 호출 {stat['codes']} 실패 {stat['fail']} · {time.time()-t0:.0f}s", flush=True)
        # 회사 하나 끝날 때마다 저장 — 중간에 시간 초과로 끊겨도 받은 만큼 남는다
        OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    if not any(v["periods"] for v in doc["companies"].values()):
        print("수집 0건 — 키 또는 API 상태 확인"); sys.exit(1)
    for co, v in old.items():            # 이번에 못 받은 회사는 기존 값 유지
        doc["companies"].setdefault(co, v)
    if old and {k: v for k, v in old.items()} == doc["companies"]:
        print("변경 없음"); OUT.write_text(json.dumps({**doc, "updated": json.loads(OUT.read_text(encoding="utf-8")).get("updated", doc["updated"])}, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8"); return
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
