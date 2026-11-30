#!/usr/bin/env python3
"""피어 리포트 수집기 — 네이버 금융 리서치(종목분석)에서 추적 종목의 신규 리포트를 peer_reports.json에 누적.

- 목록: finance.naver.com/research/company_list.naver?searchType=itemCode&itemCode=<코드> (EUC-KR)
- 상세: company_read.naver?nid=<nid> 에서 목표가·투자의견
- 추정치(est)는 여기서 채우지 않음(est_status=pending) — 별도 정리 작업이 PDF를 읽고 채움
- 기존 항목은 건드리지 않고 신규만 추가(est를 채운 내용 보존)
"""
import json, re, sys, time, html, datetime, pathlib, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "peer_reports.json"
BASE = "https://finance.naver.com/research/"
COMPANIES = [
    {"co": "휴젤", "code": "145020"},
    {"co": "클래시스", "code": "214150"},
    {"co": "에이피알", "code": "278470"},
    {"co": "엘앤씨바이오", "code": "290650"},
    {"co": "한스바이오메드", "code": "042520"},
]
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
PAGES = int(sys.argv[1]) if len(sys.argv) > 1 else 1   # 백필 시 페이지 수 지정


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": BASE})
    with urllib.request.urlopen(req, timeout=20) as r:
        raw = r.read()
    for enc in ("euc-kr", "cp949", "utf-8"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("euc-kr", "replace")


def strip(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s))).strip()


def parse_list(page_html):
    """목록 표의 각 행 → {nid,title,broker,pdf,date}. 행 구조가 바뀌어도 nid 링크 기준으로 찾는다."""
    rows = []
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", page_html, re.S | re.I):
        m = re.search(r'href="[^"]*company_read\.naver\?nid=(\d+)[^"]*"[^>]*>(.*?)</a>', tr, re.S | re.I)
        if not m:
            continue
        tds = re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S | re.I)
        cells = [strip(t) for t in tds]
        d = next((c for c in cells if re.fullmatch(r"\d{2}\.\d{2}\.\d{2}", c)), None)
        if not d:
            continue
        pdf = re.search(r'href="([^"]+\.pdf)"', tr, re.I)
        title = strip(m.group(2))
        # 증권사 = 제목 셀 다음 셀(텍스트만 있는 짧은 셀)
        ti = next((i for i, t in enumerate(tds) if "company_read.naver" in t), -1)
        broker = cells[ti + 1] if 0 <= ti < len(cells) - 1 else ""
        rows.append({"nid": m.group(1), "title": title, "broker": broker,
                     "pdf": pdf.group(1) if pdf else None, "date": "20" + d.replace(".", "-")})
    return rows


def parse_detail(page_html):
    tp = rating = None
    m = re.search(r"목표가\s*(?:<[^>]+>\s*)*([\d,]+)", page_html)
    if m:
        v = int(m.group(1).replace(",", ""))
        tp = v if v > 0 else None
    m = re.search(r"투자의견\s*(?:<[^>]+>\s*)*([^<\s][^<]{0,20})", page_html)
    if m:
        r = strip(m.group(1))
        rating = r if r and r not in ("없음", "-") else None
    return tp, rating


def main():
    doc = {"updated": "", "companies": COMPANIES, "consensus": {}, "reports": []}
    if OUT.exists():
        doc.update(json.loads(OUT.read_text(encoding="utf-8")))
    doc["companies"] = COMPANIES
    seen = {r["id"] for r in doc["reports"]}
    added, errors = 0, 0
    for c in COMPANIES[:1] if PAGES == 0 else COMPANIES:
        for page in range(1, max(PAGES, 1) + 1):
            try:
                rows = parse_list(get(f"{BASE}company_list.naver?searchType=itemCode&itemCode={c['code']}&page={page}"))
            except Exception as e:
                print(f"[list fail] {c['co']} p{page}: {e}"); errors += 1; break
            print(f"{c['co']} p{page}: {len(rows)} rows")
            if not rows and page == 1:   # 구조 변경 진단용
                h = get(f"{BASE}company_list.naver?searchType=itemCode&itemCode={c['code']}&page=1")
                print(f"[debug] len={len(h)}")
                urls = sorted(set(re.findall(r'https?:[\\/]+[^"\'\\ <>]*(?:api|research|report)[^"\'\\ <>]*', h)))[:40]
                print("[debug urls]", urls)
                for kw in ("stock-research", ".pdf", "brokerName", "researchId", "reportId", "증권", "self.__next_f"):
                    idxs = [m.start() for m in re.finditer(re.escape(kw), h)][:2]
                    for i in idxs:
                        print(f"[debug {kw}@{i}/{h.count(kw)}] {h[max(0,i-300):i+500]!r}")
                if c is not COMPANIES[0]:
                    pass
            if not rows:
                break
            for r in rows:
                rid = f"{c['code']}_{r['nid']}"
                if rid in seen:
                    continue
                tp = rating = None
                try:
                    tp, rating = parse_detail(get(f"{BASE}company_read.naver?nid={r['nid']}"))
                except Exception as e:
                    print(f"[detail fail] {rid}: {e}"); errors += 1
                doc["reports"].append({"id": rid, "co": c["co"], "code": c["code"], "date": r["date"],
                                       "broker": r["broker"], "analyst": "", "title": r["title"], "pdf": r["pdf"],
                                       "rating": rating, "tp": tp, "est": [], "est_status": "pending"})
                seen.add(rid); added += 1
                time.sleep(0.4)
            time.sleep(0.6)
    now = datetime.datetime.utcnow() + datetime.timedelta(hours=9)
    doc["reports"].sort(key=lambda r: (r["date"], r["id"]))
    if added or not doc.get("updated"):
        pass
    doc["updated"] = now.strftime("%Y-%m-%d %H:%M")
    doc["last_run"] = {"added": added, "errors": errors}
    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"added {added}, errors {errors}, total {len(doc['reports'])}")
    if errors and not added and len(doc["reports"]) == 0:
        sys.exit(1)   # 첫 실행부터 전부 실패하면 워크플로를 빨갛게


if __name__ == "__main__":
    main()
