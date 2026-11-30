#!/usr/bin/env python3
"""피어 리포트 수집기 — 한경 컨센서스 기업 리포트 목록에서 추적 종목의 신규 리포트를 peer_reports.json에 누적.

- 목록: consensus.hankyung.com/analysis/list?report_type=CO&search_text=<종목코드>&sdate=&edate=
  한 행에 작성일·제목·적정가격(목표가)·투자의견·작성자·제공출처·PDF가 다 들어 있음
- 추정치(est)는 여기서 채우지 않음(est_status=pending) — 별도 정리 작업이 PDF를 읽고 채움
- 기존 항목은 건드리지 않고 신규만 추가(est를 채운 내용 보존)
- (참고) 네이버 금융 리서치는 2026-11 기준 클라이언트 렌더링으로 바뀌어 HTML에 목록이 없음 → 소스 교체
사용: python scripts/peer_collect.py [조회일수=14]
"""
import json, re, sys, time, html, datetime, pathlib, urllib.request, urllib.parse

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "peer_reports.json"
HOST = "https://consensus.hankyung.com"
COMPANIES = [
    {"co": "휴젤", "code": "145020"},
    {"co": "클래시스", "code": "214150"},
    {"co": "에이피알", "code": "278470"},
    {"co": "엘앤씨바이오", "code": "290650"},
    {"co": "한스바이오메드", "code": "042520"},
]
# 증권사 게시판 제목에서 종목을 찾는 패턴 (영문 리포트 포함)
ALIASES = {"휴젤": r"휴젤|\bHugel\b", "클래시스": r"클래시스|\bClassys\b", "에이피알": r"에이피알|\bAPR\b",
           "엘앤씨바이오": r"엘앤씨바이오|L&C\s*Bio", "한스바이오메드": r"한스바이오메드|Hans\s*Biomed"}


def bnorm(b):
    """증권사명 비교용 정규화: '한국투자증권'·'한투' 같은 표기 차이는 못 잡고, 접미사 차이만 흡수."""
    return re.sub(r"(투자증권|금융투자|증권|투자)$", "", re.sub(r"\s+", "", b or ""))


def merge_direct(doc, seen, sdate, edate):
    """증권사 게시판 직접 수집분을 합친다. 같은 종목·증권사·날짜가 이미 있으면(한경 등) 빈 칸만 채운다."""
    import peer_brokers
    added = 0
    for name, fn in peer_brokers.SOURCES:
        try:
            rows = fn(sdate, edate)
        except Exception as e:
            print(f"[direct] {name}: 실패 — {type(e).__name__}: {str(e)[:120]}"); continue
        rows = [r for r in rows if r.get("date") and sdate <= r["date"] <= edate and r.get("title")]
        rows = [r for r in rows if "AI 실적속보" not in r["title"]]
        hit = 0
        for r in rows:
            co = next((c for c in COMPANIES if re.search(ALIASES[c["co"]], r["title"], re.I)), None)
            if not co:
                continue
            hit += 1
            rid = "d_" + re.sub(r"[^0-9a-zA-Z가-힣]", "", f"{bnorm(r['broker'])}{r['date']}{r['title']}")[:60]
            if rid in seen:
                continue
            same = [x for x in doc["reports"] if x["co"] == co["co"] and x["date"] == r["date"] and bnorm(x["broker"]) == bnorm(r["broker"]) and not x["id"].startswith("d_")]
            if same:
                x = same[0]
                if not x.get("analyst") and r.get("analyst"):
                    x["analyst"] = r["analyst"]
                if not x.get("pdf") and r.get("pdf"):
                    x["pdf"] = r["pdf"]
                continue
            title = re.sub(r"^\s*(%s)\s*(\(\s*\d{6}\s*\))?\s*[:：\-–]?\s*" % ALIASES[co["co"]], "", r["title"], flags=re.I).strip() or r["title"]
            doc["reports"].append({"id": rid, "co": co["co"], "code": co["code"], "date": r["date"], "broker": r["broker"],
                                   "analyst": r.get("analyst") or "", "title": title, "pdf": r.get("pdf"),
                                   "rating": None, "tp": None, "est": [], "est_status": "pending", "src": "direct"})
            seen.add(rid); added += 1
        print(f"[direct] {name}: 목록 {len(rows)}건, 추적 종목 {hit}건")
    return added
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
DAYS = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 14
KST = datetime.timezone(datetime.timedelta(hours=9))


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": HOST + "/"})
    with urllib.request.urlopen(req, timeout=25) as r:
        raw = r.read()
        ctype = r.headers.get("Content-Type", "")
    m = re.search(r"charset=([\w-]+)", ctype, re.I) or re.search(rb'charset=["\']?([\w-]+)', raw[:3000])
    enc = (m.group(1).decode() if m and isinstance(m.group(1), bytes) else (m.group(1) if m else "utf-8")).lower()
    for e in (enc, "utf-8", "euc-kr", "cp949"):
        try:
            return raw.decode(e)
        except (UnicodeDecodeError, LookupError):
            continue
    return raw.decode("utf-8", "replace")


def strip(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s))).strip()


def parse_list(page_html):
    """목록 표 각 행 → dict. report_idx 링크가 있는 행만."""
    rows = []
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", page_html, re.S | re.I):
        m = re.search(r'report_idx=(\d+)', tr)
        if not m:
            continue
        cells = [strip(t) for t in re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S | re.I)]
        if len(cells) < 6 or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", cells[0]):
            continue
        ta = re.search(r'<a[^>]*report_idx=\d+[^>]*>(.*?)</a>', tr, re.S | re.I)
        title = strip(ta.group(1)) if ta else cells[1]
        tp = int(re.sub(r"[^\d]", "", cells[2]) or 0) or None
        rating = cells[3] if cells[3] and cells[3] not in ("-", "0", "N/A", "없음") else None
        rows.append({"idx": m.group(1), "date": cells[0], "title": title, "tp": tp, "rating": rating,
                     "analyst": cells[4], "broker": cells[5]})
    return rows


def main():
    doc = {"updated": "", "companies": COMPANIES, "consensus": {}, "reports": []}
    if OUT.exists():
        doc.update(json.loads(OUT.read_text(encoding="utf-8")))
    doc["companies"] = COMPANIES
    seen = {r["id"] for r in doc["reports"]}
    now = datetime.datetime.now(KST)
    sdate, edate = (now - datetime.timedelta(days=DAYS)).strftime("%Y-%m-%d"), now.strftime("%Y-%m-%d")
    added, errors = 0, 0
    for c in COMPANIES:
        rows = []
        for page in range(1, 6):
            q = urllib.parse.urlencode({"sdate": sdate, "edate": edate, "now_page": page, "search_value": "",
                                        "report_type": "CO", "pagenum": 80, "search_text": c["code"], "business_code": ""})
            try:
                h = get(f"{HOST}/analysis/list?{q}")
            except Exception as e:
                print(f"[list fail] {c['co']} p{page}: {e}"); errors += 1; break
            got = parse_list(h)
            if page == 1 and not got:
                t = re.search(r"<title>(.*?)</title>", h, re.S)
                print(f"[warn] {c['co']}: 0행 (len={len(h)}, title={strip(t.group(1)) if t else None!r}, 표 행수={h.count('<tr')})")
            rows += got
            if len(got) < 80:
                break
            time.sleep(0.8)
        # 검색어가 코드라 다른 종목이 섞일 일은 드물지만, 제목에 종목명·코드가 있는 행만 채택
        rows = [r for r in rows if c["code"] in r["title"] or c["co"] in r["title"]]
        print(f"{c['co']}: {len(rows)} rows ({sdate}~{edate})")
        for r in rows:
            rid = f"hk_{r['idx']}"
            if rid in seen:
                continue
            pdf_url = f"{HOST}/analysis/downpdf?report_idx={r['idx']}"
            dup = [x for x in doc["reports"] if x["co"] == c["co"] and x["date"] == r["date"] and bnorm(x["broker"]) == bnorm(r["broker"]) and not x["id"].startswith("hk_")]
            if dup:   # FnGuide·직접 수집분에 이미 있는 리포트 → 빈 칸만 채움
                x = dup[0]
                if not x.get("pdf"): x["pdf"] = pdf_url
                if not x.get("tp") and r["tp"]: x["tp"] = r["tp"]
                if not x.get("rating") and r["rating"]: x["rating"] = r["rating"]
                x.setdefault("hk", r["idx"])
                continue
            if any(x.get("hk") == r["idx"] for x in doc["reports"]):
                continue
            title = re.sub(r"^\s*%s\s*\(\s*%s\s*\)\s*" % (re.escape(c["co"]), c["code"]), "", r["title"]).strip() or r["title"]
            doc["reports"].append({"id": rid, "co": c["co"], "code": c["code"], "date": r["date"], "broker": r["broker"],
                                   "analyst": r["analyst"], "title": title,
                                   "pdf": f"{HOST}/analysis/downpdf?report_idx={r['idx']}",
                                   "rating": r["rating"], "tp": r["tp"], "est": [], "est_status": "pending"})
            seen.add(rid); added += 1
        time.sleep(1.0)
    # 한경에 새로 들어온 건이 직접 수집분과 같은 리포트면 직접 수집분을 지운다(목표가·의견이 있는 쪽을 남김)
    hk = {(x["co"], x["date"], bnorm(x["broker"])) for x in doc["reports"] if x["id"].startswith("hk_")}
    doc["reports"] = [x for x in doc["reports"] if not (x["id"].startswith("d_") and (x["co"], x["date"], bnorm(x["broker"])) in hk and not x.get("est") and not x.get("fn"))]
    added += merge_direct(doc, {r["id"] for r in doc["reports"]}, sdate, edate)
    doc["reports"].sort(key=lambda r: (r["date"], r["id"]))
    doc["updated"] = now.strftime("%Y-%m-%d %H:%M")
    doc["last_run"] = {"added": added, "errors": errors}
    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"added {added}, errors {errors}, total {len(doc['reports'])}")


if __name__ == "__main__":
    main()
