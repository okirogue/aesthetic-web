#!/usr/bin/env python3
"""FnGuide 리포트 목록(브라우저에서 읽은 행)을 peer_reports.json에 합친다.

입력: 한 줄에 `종목|YY-MM-DD|rptId|증권사|작성자|투자의견|목표주가|제목` (stdin 또는 파일 인자)
- 같은 종목·증권사·날짜 항목이 이미 있으면 그 항목에 목표가·의견·작성자·fn(rptId)을 채운다(공개 PDF 링크는 유지).
- 없으면 id `fn_<rptId>`로 추가. PDF 원문은 저장하지 않고 fn 번호만 둔다(뷰어는 FnGuide 로그인 필요).
- 국문본이 있는 영문본, 회사 IR 자료, AI 실적속보는 넣지 않는다.
"""
import json, re, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "peer_reports.json"
CODES = {"휴젤": "145020", "클래시스": "214150", "에이피알": "278470", "엘앤씨바이오": "290650", "한스바이오메드": "042520"}


def bnorm(b):
    return re.sub(r"(투자증권|금융투자|증권|투자)$", "", re.sub(r"\s+", "", b or ""))


def main():
    src = open(sys.argv[1], encoding="utf-8") if len(sys.argv) > 1 else sys.stdin
    rows = []
    for line in src:
        p = [x.strip() for x in line.rstrip("\n").split("|")]
        if len(p) != 8 or p[0] not in CODES:
            continue
        co, d, rid, br, an, op, tp, title = p
        if br == "해당기업" or title.startswith("[AI 실적속보]"):
            continue
        rows.append({"co": co, "date": "20" + d, "fn": rid, "broker": br, "analyst": an, "rating": op or None,
                     "tp": int(tp) if tp else None, "title": title})
    han = lambda s: bool(re.search(r"[가-힣]", s))
    ko = {(r["co"], bnorm(r["broker"]), r["date"]) for r in rows if han(r["title"])}
    rows = [r for r in rows if han(r["title"]) or (r["co"], bnorm(r["broker"]), r["date"]) not in ko]
    doc = json.loads(OUT.read_text(encoding="utf-8"))
    have_fn = {x.get("fn") for x in doc["reports"] if x.get("fn")}
    added = filled = 0
    for r in sorted(rows, key=lambda r: (r["date"], r["fn"])):
        if r["fn"] in have_fn:
            continue
        same = [x for x in doc["reports"] if x["co"] == r["co"] and x["date"] == r["date"] and bnorm(x["broker"]) == bnorm(r["broker"]) and not x.get("fn")]
        if same:
            x = same[0]
            x["fn"] = r["fn"]
            for k in ("tp", "rating"):
                if r[k] and not x.get(k):
                    x[k] = r[k]
            if r["analyst"] and (not x.get("analyst") or x["analyst"].isdigit()):
                x["analyst"] = r["analyst"]
            filled += 1
        else:
            doc["reports"].append({"id": f"fn_{r['fn']}", "co": r["co"], "code": CODES[r["co"]], "date": r["date"], "broker": r["broker"],
                                   "analyst": r["analyst"], "title": r["title"], "pdf": None, "rating": r["rating"], "tp": r["tp"],
                                   "est": [], "est_status": "pending", "src": "fnguide", "fn": r["fn"]})
            added += 1
        have_fn.add(r["fn"])
    doc["reports"].sort(key=lambda r: (r["date"], r["id"]))
    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"입력 {len(rows)}건 → 신규 {added}, 기존 항목 보강 {filled}, 전체 {len(doc['reports'])}")


if __name__ == "__main__":
    main()
