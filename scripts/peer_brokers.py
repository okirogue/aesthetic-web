#!/usr/bin/env python3
"""증권사 리서치 게시판 직접 수집 (로그인 없이 열리는 공개 목록만).

각 함수는 [{broker, date(YYYY-MM-DD), title, analyst, pdf}] 를 돌려준다. 종목 매칭·중복 처리는 peer_collect.py.
게시판 구조는 증권사마다 다르고 수시로 바뀌므로, 실패는 예외로 올리고 호출 측에서 증권사 단위로 건너뛴다.
요청 형식은 공개 프로젝트 liante0904/ssh-reports-scraper(Apache-2.0)의 파서 정의를 참고했다.
"""
import json, re, html, time, urllib.request, urllib.parse

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"


def _req(url, data=None, headers=None, as_json=False, json_body=None, timeout=25):
    h = {"User-Agent": UA}
    h.update(headers or {})
    body = None
    if json_body is not None:
        body = json.dumps(json_body).encode(); h.setdefault("Content-Type", "application/json")
    elif data is not None:
        body = urllib.parse.urlencode(data).encode(); h.setdefault("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8")
    for attempt in (1, 2):   # 일시적 끊김·타임아웃은 한 번만 재시도
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=body, headers=h), timeout=timeout) as r:
                raw = r.read(); ctype = r.headers.get("Content-Type", "")
            break
        except Exception:
            if attempt == 2:
                raise
            time.sleep(2)
    m = re.search(r"charset=([\w-]+)", ctype, re.I)
    for enc in ([m.group(1)] if m else []) + ["utf-8", "euc-kr", "cp949"]:
        try:
            txt = raw.decode(enc); break
        except (UnicodeDecodeError, LookupError):
            continue
    else:
        txt = raw.decode("utf-8", "replace")
    return json.loads(txt) if as_json else txt


def _d(s):
    n = re.sub(r"[^0-9]", "", str(s or ""))[:8]
    return f"{n[:4]}-{n[4:6]}-{n[6:8]}" if len(n) == 8 else None


def _t(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", str(s or "")))).strip()


def kb(sdate, edate):
    out = []
    for page in range(1, 9):
        j = _req("https://rc.kbsec.com/ajax/categoryReportList.json", as_json=True,
                 json_body={"pageNo": page, "pageSize": 500, "templateid": "", "lowTempId": "", "folderid": "", "callGbn": "RCLIST",
                            "registdateFrom": sdate.replace("-", ""), "registdateTo": edate.replace("-", "")})
        items = (j.get("response") or {}).get("reportList") or []
        for it in items:
            t, sub = _t(it.get("docTitle")), _t(it.get("docTitleSub"))
            title = f"{t} : {sub}" if t and sub and t not in sub else (sub or t)
            out.append({"broker": "KB증권", "date": _d(it.get("publicDate")), "title": title, "analyst": _t(it.get("analystNm")),
                        "pdf": f"http://rdata.kbsec.com/pdf_data/{it.get('documentid')}.pdf"})
        if len(items) < 500:
            break
        time.sleep(0.4)
    return out


def nh(sdate, edate):
    """NH는 하루 단위 조회만 받는다 → 기간 내 평일을 하루씩 돈다."""
    import datetime
    out = []
    d0, d1 = datetime.date.fromisoformat(sdate), datetime.date.fromisoformat(edate)
    day = d1
    while day >= d0:
        if day.weekday() < 5:
            ds_ = day.strftime("%Y%m%d")
            p = {"trName": "H3211", "rshPprDruTmSt": "00000000", "rshPprNo": "", "rshPprDruDtSt": ds_, "rshPprDruDtEd": ds_}
            for _ in range(30):
                j = _req("https://m.nhqv.com/research/commonTr.json", data=p, as_json=True,
                         headers={"Accept": "application/json, text/javascript, */*; q=0.01"})
                blk = j.get("H3211") or {}
                cnt = int(((blk.get("H3211OutBlock1") or [{}])[0]).get("iqrCnt") or 0)
                rows = blk.get("H3211OutBlock2") or []
                if not cnt or not rows:
                    if day == d1 - datetime.timedelta(days=3) or (not out and day == d0):
                        print("[direct] NH 응답 형태:", json.dumps(j, ensure_ascii=False)[:300])
                    break
                for a in rows:
                    if a.get("hpgeFleUrlCts"):
                        out.append({"broker": "NH투자증권", "date": _d(a.get("rshPprDruDtNm")), "title": _t(a.get("rshPprTilCts")),
                                    "analyst": _t(a.get("rshPprDruEmpFnm")), "pdf": a["hpgeFleUrlCts"]})
                if cnt < 11:
                    break
                p["rshPprNo"] = rows[-1].get("rshPprNo", "")
            time.sleep(0.15)
        day -= datetime.timedelta(days=1)
    return out


def shinhan(sdate, edate):
    out, key = [], ""
    cut = sdate.replace("-", "")
    for _ in range(40):
        j = _req("https://m.shinhansec.com/mweb/api/invt/shrh/ishrhShrhList", as_json=True,
                 headers={"Referer": "https://m.shinhansec.com/mweb/invt/shrh/ishrh1001"},
                 json_body={"url": "/mweb/api/invt/shrh/ishrhShrhList", "callbackFun": "ishrh1001.tab1_callbackFun",
                            "bbs_name": "gicompanyanalyst", "repeatKeyP": "", "repeatKeyN": key,
                            "curPage": 1, "lastPageFlag": "true", "tran": False})
        if (j.get("header") or {}).get("resultCode") != "00000":
            break
        items = ((j.get("body") or {}).get("list01") or {}).get("outputList") or []
        old = False
        for it in items:
            d = re.sub(r"[^0-9]", "", str(it.get("date", "")))[:8]
            if d and d < cut:
                old = True; continue
            pdf = str(it.get("attachment_url") or "").replace("shinhaninvest.com", "shinhansec.com").replace("/file.do", "/file.pdf.do")
            out.append({"broker": "신한투자증권", "date": _d(d), "title": _t(it.get("title")), "analyst": _t(it.get("nickname")),
                        "pdf": pdf if pdf.startswith("http") else None})
        nxt = (j.get("header") or {}).get("repeatKeyN", "")
        if old or not nxt or nxt == key:
            break
        key = nxt; time.sleep(0.3)
    return out


def kiwoom(sdate, edate):
    url = "https://bbn.kiwoom.com/research/SResearchCRListAjax"
    out = []
    for page in range(1, 9):
        j = _req(url, as_json=True, headers={"Referer": url},
                 data={"pageNo": page, "pageSize": 300, "stdate": sdate.replace("-", ""), "eddate": edate.replace("-", ""),
                       "f_keyField": "", "f_key": "", "_reqAgent": "ajax", "dummyVal": 0})
        items = j.get("researchList") or []
        for it in items:
            out.append({"broker": "키움증권", "date": _d(it.get("makeDt")), "title": _t(it.get("titl")), "analyst": _t(it.get("workId")),
                        "pdf": f"https://bbn.kiwoom.com/research/SPdfFileView?rMenuGb={it.get('rMenuGb','')}&attaFile={it.get('attaFile','')}&makeDt={it.get('makeDt','')}"})
        if len(items) < 300:
            break
        time.sleep(0.4)
    return out


def mirae(sdate, edate):
    out = []
    for page in range(1, 9):
        h = _req(f"https://securities.miraeasset.com/bbs/board/message/list.do?categoryId=1521&pageIndex={page}",
                 headers={"Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "Accept-Language": "ko-KR,ko;q=0.9",
                          "Referer": "https://securities.miraeasset.com/"})
        n = 0
        for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", h, re.S | re.I):
            tds = re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S | re.I)
            if len(tds) < 4:
                continue
            d = _d(_t(tds[0]))
            if not d:
                continue
            n += 1
            m = re.search(r"downConfirm\('(.*?)'", tr)
            out.append({"broker": "미래에셋증권", "date": d, "title": _t(tds[1]), "analyst": _t(tds[3]), "pdf": m.group(1) if m else None})
        if not n or (out and out[-1]["date"] < sdate):
            break
        time.sleep(0.4)
    return out


def hmsec(sdate, edate):
    out = []
    for cat in (1, 2, 3):
        for page in range(1, 9):
            j = _req("https://www.hmsec.com/research/research_list_ajax.do?" + urllib.parse.urlencode({"Menu_category": cat, "curPage": page}), as_json=True)
            items = j.get("data_list") or []
            if not items:
                break
            for it in items:
                fn = it.get("UPLOAD_FILE1")
                out.append({"broker": "현대차증권", "date": _d(it.get("REG_DATE")), "title": _t(it.get("SUBJECT")), "analyst": _t(it.get("NAME")),
                            "pdf": f"https://www.hmsec.com/documents/research/{fn}" if fn else None})
            if out[-1]["date"] and out[-1]["date"] < sdate:
                break
            time.sleep(0.3)
    seen, uniq = set(), []
    for r in out:
        k = (r["date"], r["title"])
        if k not in seen:
            seen.add(k); uniq.append(r)
    return uniq


def ds(sdate, edate):
    out = []
    for table in ("sub03_02", "sub03_03"):
        for page in range(1, 4):
            url = f"https://www.ds-sec.co.kr/bbs/board.php?bo_table={table}&page={page}"
            h = _req(url)
            n = 0
            for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", h, re.S | re.I):
                tds = re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S | re.I)
                if len(tds) < 5:
                    continue
                d = _d(_t(tds[3])) or next((_d(x) for x in map(_t, tds) if re.fullmatch(r"\d{4}[-./]\d{2}[-./]\d{2}", x)), None)
                if not d:
                    continue
                n += 1
                pm = re.search(r'href="([^"]*download\.php[^"]*)"', tr)
                cand = [x for x in map(_t, tds[2:]) if x and not re.fullmatch(r"[\d,./\-: ]+", x)]
                out.append({"broker": "DS투자증권", "date": d, "title": _t(tds[1]), "analyst": cand[0] if cand else "",
                            "pdf": urllib.parse.urljoin(url, html.unescape(pm.group(1))) if pm else None})
            if not n or (out and out[-1]["date"] < sdate):
                break
            time.sleep(0.4)
    return out


# NH는 2026-11-30 기준 빈 응답({})만 돌아와 제외 — 함수는 남겨 둠
SOURCES = [("KB증권", kb), ("신한투자증권", shinhan), ("키움증권", kiwoom),
           ("미래에셋증권", mirae), ("현대차증권", hmsec), ("DS투자증권", ds)]
