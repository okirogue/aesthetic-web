/* 리포트 탭 — 발표 시즌 × 기업 카드(파마리서치 + 피어) · 카드 클릭 시 아래로 상세 펼침
   데이터: reports.json(파마리서치) · peer_reports.json(피어) · events.json(잠정실적 공시일 → 피어 시즌 구분) */
let peerDoc=null, rcEarn={}, rcCo='파마리서치', rcTab='cons';
const RC_PHARMA='파마리서치';
const RC_TABS_PHARMA=[['cons','컨센 변화'],['est','증권사별 추정 · 부문별 매출'],['list','리포트 목록']];
const RC_TABS_PEER=[['cons','컨센 변화'],['est','증권사별 추정'],['list','리포트 목록']];

function _peerEsc(s){ return String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
function _peerPct(cur,base){ // 기준값이 0·음수면 비율이 의미 없으므로 표시하지 않음
  if(cur==null||base==null||!(base>0)) return '<span style="color:var(--dim)">—</span>';
  const v=Math.round((cur/base-1)*100);
  if(v===0) return '<span style="color:var(--dim)">0%</span>';
  return `<span class="${v>0?'up':'down'}" style="font-weight:700">${v>0?'+':''}${v}%</span>`;
}
function _peerNum(v){ return v==null?'<span style="color:var(--dim)">—</span>':Math.round(v).toLocaleString(); }
function _peerBn(b){ return String(b||'').replace(/\s+/g,'').replace(/(투자증권|금융투자|증권|투자)$/,''); }
function _peerShort(b){ return String(b||'').replace(/(투자증권|금융투자|증권)$/,''); }
function _rcCol(co){ return (typeof CO_COLORS!=='undefined'&&CO_COLORS[co])||'#9aa4af'; }
function _rcAvg(v){ return v.length?v.reduce((s,x)=>s+x,0)/v.length:null; }
function _rcTp(v){ return v==null?'—':(v>=100000?(Math.round(v/1000)/10).toLocaleString()+'만':Math.round(v/100)*100>=10000?(Math.round(v/100)/100).toLocaleString()+'만':Math.round(v).toLocaleString()); }

/* ── 로드: 피어 리포트 + 잠정실적 공시일 ── */
async function rcLoad(){
  try{ const r=await fetch('peer_reports.json',{cache:'no-store'}); if(r.ok) peerDoc=await r.json(); }catch(e){}
  let evs=[];
  try{ const r=await fetch('events.json',{cache:'no-store'}); if(r.ok) evs=((await r.json()).events)||[]; }catch(e){}
  rcBuildEarn(evs);
  (peerDoc&&peerDoc.reports||[]).forEach(r=>{ r._s=peerSeasonOf(r); });
}
// 날짜가 속한 분기의 직전(이미 끝난) 분기 → {y,q}
function _rcEndedQ(d){ const y=+d.slice(0,4), m=+d.slice(5,7); const q=Math.floor((m-1)/3); return q===0?{y:y-1,q:4}:{y,q}; }
function _rcQKey(o){ return `${o.q}Q${String(o.y).slice(2)}`; }
function rcBuildEarn(evs){ // {기업:{'3Q26':'2026-10-30'}} — 잠정실적 공시 우선, 없으면 그 분기 첫 실적성 공시
  const prov={}, any={};
  evs.forEach(e=>{
    if(e.type!=='earn'||!e.co||!e.date) return;
    const k=_rcQKey(_rcEndedQ(e.date)), t=/잠정/.test(e.title||'')?prov:any;
    const m=(t[e.co]=t[e.co]||{}); if(!m[k]||e.date<m[k]) m[k]=e.date;
  });
  rcEarn={};
  [any,prov].forEach(src=>Object.keys(src).forEach(co=>{ rcEarn[co]=Object.assign(rcEarn[co]||{},src[co]); }));
  // 공시 이벤트가 없는 분기는 '실제' 수치가 처음 실린 리포트 날짜로 보완
  (peerDoc&&peerDoc.reports||[]).forEach(r=>(r.est||[]).forEach(e=>{
    if(e.k!=='실제'||!/^\dQ\d{2}$/.test(e.p)) return;
    const m=(rcEarn[r.co]=rcEarn[r.co]||{}); if(_rcQKey(_rcEndedQ(r.date))!==e.p) return;
    if(!m[e.p]) m[e.p]=r.date;
  }));
}
function peerSeasonOf(r){ // 분기 종료 후~공시 전 = Preview, 공시일부터 다음 분기 종료까지 = Earnings
  const o=_rcEndedQ(r.date), e=(rcEarn[r.co]||{})[_rcQKey(o)];
  return `${String(o.y).slice(2)}Q${o.q} ${e&&r.date>=e?'Earnings':'Preview'}`;
}

/* ── 공통 집계: 기업 × 시즌 ── */
function rcIsPharma(co){ return co===RC_PHARMA; }
function rcCompanies(){ return [RC_PHARMA,...((peerDoc&&peerDoc.companies)||[]).map(c=>c.co)]; }
function rcAllReports(co){ // 통일된 형태 [{broker,bn,date,id,tp,rating,s}]
  if(rcIsPharma(co)) return repData.reports.map(r=>({broker:r.broker,bn:_peerBn(r.broker),date:r.date,id:r.id,tp:r.tp,rating:r.rating,s:repHomeSeason(r),raw:r}));
  return ((peerDoc&&peerDoc.reports)||[]).filter(r=>r.co===co).map(r=>({broker:r.broker,bn:_peerBn(r.broker),date:r.date,id:r.id,tp:r.tp,rating:r.rating,s:r._s,raw:r}));
}
function _rcAsc(a,b){ return a.date<b.date?-1:a.date>b.date?1:(a.id<b.id?-1:a.id>b.id?1:0); }
// 기간 키: 파마리서치 '4Q26E'·'2026E' ↔ 피어 '4Q26'·'FY26'
function rcPeerKey(p){ const q=/^(\dQ\d{2})E$/.exec(p); if(q) return q[1]; const y=/^20(\d{2})E$/.exec(p); return y?'FY'+y[1]:p; }
function rcPeriods(season){ // 대상 분기·다음 분기·당해·내년
  const f=repFocusPeriod(season), q=/(\d)Q(\d{2})E/.exec(f), y=q?2000+ +q[2]:2026;
  return [f,repNextQ(f),`${y}E`,`${y+1}E`].filter(Boolean);
}
// 증권사별 값 맵 {bn:value} — 시즌 안에서 증권사당 최신 값
function rcVals(co,season,period,key){
  const out={};
  if(rcIsPharma(co)){
    repSeasonReports(season).forEach(r=>{ const v=r.est&&r.est[period]&&r.est[period][key]; if(v!=null) out[_peerBn(r.broker)]=v; });
    return out;
  }
  const pk=rcPeerKey(period);
  rcAllReports(co).filter(r=>r.s===season).sort(_rcAsc).forEach(r=>(r.raw.est||[]).forEach(e=>{ if(e.p===pk&&e[key]!=null) out[r.bn]=e[key]; }));
  return out;
}
function rcCons(co,season,period,key){ const v=Object.values(rcVals(co,season,period,key)); return {avg:_rcAvg(v),n:v.length}; }
// 시즌 이전(해당 증권사의 시즌 첫 리포트보다 앞선) 최신 값
function rcPrevVal(co,season,bn,period,key){
  const all=rcAllReports(co).filter(r=>r.bn===bn).sort(_rcAsc);
  const first=all.find(r=>r.s===season); if(!first) return null;
  const before=all.filter(r=>_rcAsc(r,first)<0&&r.s!==season);
  for(let i=before.length-1;i>=0;i--){
    const r=before[i].raw; let v=null;
    if(rcIsPharma(co)) v=r.est&&r.est[period]&&r.est[period][key];
    else{ const e=(r.est||[]).find(e=>e.p===rcPeerKey(period)&&e[key]!=null); v=e?e[key]:null; }
    if(v!=null) return v;
  }
  return null;
}
function rcTpStat(co,season){ // 증권사당 시즌 내 최신 목표가 + 시즌 전 목표가 대비 상향/하향
  const all=rcAllReports(co).sort(_rcAsc), inS=all.filter(r=>r.s===season);
  const cur={}, rating={}, firstIn={};
  inS.forEach(r=>{ if(!firstIn[r.bn]) firstIn[r.bn]=r; if(r.tp) cur[r.bn]=r; if(r.rating) rating[r.bn]=r.rating; });
  const rows=Object.keys(firstIn).map(bn=>{
    const base=all.filter(r=>r.bn===bn&&r.tp&&r.s!==season&&_rcAsc(r,firstIn[bn])<0).pop();
    const c=cur[bn];
    return {bn,broker:(c||firstIn[bn]).broker,date:(c||inS.filter(r=>r.bn===bn).pop()).date,tp:c?c.tp:null,base:base?base.tp:null,rating:rating[bn]||null};
  });
  const tps=rows.filter(r=>r.tp).map(r=>r.tp);
  return {rows,n:rows.length,reports:inS.length,tpN:tps.length,avg:_rcAvg(tps),min:tps.length?Math.min(...tps):null,max:tps.length?Math.max(...tps):null,
    up:rows.filter(r=>r.tp&&r.base&&r.tp>r.base).length,dn:rows.filter(r=>r.tp&&r.base&&r.tp<r.base).length,
    buy:rows.filter(r=>/buy|매수|outperform|overweight|비중확대/i.test(r.rating||'')).length,rated:rows.filter(r=>r.rating).length};
}

/* ── 렌더: 시즌 칩 + 카드 + 상세 ── */
function rcSetSeason(s){ repSeason=s; repPeriod=repDefaultPeriod(s); repType=null; renderRC(); }
function rcPick(co){ rcCo=(co===null||rcCo===co)?null:co; rcTab='cons'; renderRC(); if(rcCo){ const d=document.getElementById('rc-detail'); if(d&&d.scrollIntoView) d.scrollIntoView({behavior:'smooth',block:'nearest'}); } }
function rcSetTab(t){ rcTab=t; renderRC(); }
function renderRC(){
  if(!repData) return;
  const seasons=repSeasons(), S=repSeason, P=repDefaultPeriod(S);
  document.getElementById('rc-seasons').innerHTML=`<span class="chip-cap">발표 시즌</span>`+
    seasons.map(s=>`<span class="filter-chip ${s===S?'on':''}" onclick="rcSetSeason('${s}')">${s}</span>`).join('');
  // 카드
  document.getElementById('rc-cards').innerHTML=rcCompanies().map(co=>{
    const t=rcTpStat(co,S), rev=rcCons(co,S,P,'rev'), op=rcCons(co,S,P,'op');
    const body=t.reports?
      `<div class="tp">${t.tpN?_rcTp(t.avg):'—'}<small>원 · 평균 목표가 ${t.tpN}곳${t.tpN>1?` (${_rcTp(t.min)}~${_rcTp(t.max)})`:''}</small></div>`+
      `<div class="kv"><span>${P} 매출</span><b>${rev.avg==null?'—':Math.round(rev.avg).toLocaleString()+'억'}</b></div>`+
      `<div class="kv"><span>${P} 영업이익</span><b>${op.avg==null?'—':Math.round(op.avg).toLocaleString()+'억'}</b><i>${op.n?op.n+'곳':''}</i></div>`+
      `<div class="kv"><span>목표가</span><b><span class="up">상향 ${t.up}</span> / <span class="down">하향 ${t.dn}</span></b><i>매수 ${t.buy}${t.rated-t.buy?` · 그 외 ${t.rated-t.buy}`:''}</i></div>`
      :`<div class="pend">이 시즌 리포트 없음</div>`;
    return `<div class="rc-card ${rcCo===co?'on':''} ${t.reports?'':'empty'}" style="border-top-color:${_rcCol(co)}" onclick="rcPick('${co}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();rcPick('${co}')}" role="button" tabindex="0" aria-expanded="${rcCo===co}">`+
      `<div class="hd"><b>${_peerEsc(co)}</b><span>${t.n}곳 · ${t.reports}건</span></div>${body}</div>`;
  }).join('');
  // 상세
  const det=document.getElementById('rc-detail');
  det.style.display=rcCo?'':'none';
  const note=document.getElementById('peer-note');
  if(note) note.textContent=`피어 리포트: FnGuide(매일 09시) + 한경·증권사 게시판(평일 30분 간격)${peerDoc&&peerDoc.updated?` · 마지막 자동 수집 ${peerDoc.updated}`:''} · 파마리서치 ${repData.updated} 기준`;
  if(!rcCo) return;
  const pharma=rcIsPharma(rcCo), tabs=pharma?RC_TABS_PHARMA:RC_TABS_PEER;
  det.style.borderTopColor=_rcCol(rcCo);
  document.getElementById('rc-dtitle').innerHTML=`${_peerEsc(rcCo)} <span>${S}</span>`;
  document.getElementById('rc-dtabs').innerHTML=tabs.map(([k,l])=>`<span class="filter-chip ${rcTab===k?'on':''}" onclick="rcSetTab('${k}')">${l}</span>`).join('');
  document.getElementById('rep-pane-pharma').style.display=pharma?'':'none';
  document.getElementById('rep-pane-peer').style.display=pharma?'none':'';
  if(pharma){
    document.querySelectorAll('#rep-pane-pharma>[data-sec]').forEach(el=>{ el.style.display=el.dataset.sec===rcTab?'':'none'; });
    if(rcTab==='cons'){ renderRepCards(); renderRepTrend(); }
    else if(rcTab==='est') renderRepEst();
    else renderRepList();
  }else renderPeerDetail();
}

/* ── 피어 상세 ── */
function renderPeerDetail(){
  const el=document.getElementById('peer-body'), co=rcCo, S=repSeason;
  if(rcTab==='cons') el.innerHTML=_peerConsHtml(co,S);
  else if(rcTab==='est') el.innerHTML=_peerEstHtml(co,S);
  else el.innerHTML=_peerListHtml(co,S);
}
function _peerConsHtml(co,S){ // 기간 × 시즌 컨센 변화 (매출 · 영업이익) + 평균 목표가
  const seasons=repSeasons().filter(s=>rcAllReports(co).some(r=>r.s===s));
  if(!seasons.includes(S)) return '<div class="na-msg">이 시즌에 수집된 리포트가 없습니다</div>';
  const i=seasons.indexOf(S), prev=i>0?seasons[i-1]:null, periods=rcPeriods(S);
  const d=(a,b)=>(a!=null&&b>0)?`<span class="${a>=b?'up':'down'}">${a>=b?'+':''}${((a/b-1)*100).toFixed(1)}%</span>`:null;
  const rows=periods.map(p=>{
    const cells=seasons.map(s=>{ const r=rcCons(co,s,p,'rev'), o=rcCons(co,s,p,'op');
      return `<td class="${s===S?'sel':''}">${r.avg==null&&o.avg==null?'–':`<b>${r.avg==null?'–':Math.round(r.avg).toLocaleString()}</b> · ${o.avg==null?'–':Math.round(o.avg).toLocaleString()}<i>${o.n||r.n}곳</i>`}</td>`; }).join('');
    let dl='–';
    if(prev){ const ps=[d(rcCons(co,S,p,'rev').avg,rcCons(co,prev,p,'rev').avg),d(rcCons(co,S,p,'op').avg,rcCons(co,prev,p,'op').avg)].filter(Boolean); if(ps.length) dl=ps.join(' · '); }
    return `<tr><td><b>${p}</b></td>${cells}<td>${dl}</td></tr>`;
  }).join('');
  const tpRow=`<tr><td><b>평균 목표가</b></td>${seasons.map(s=>{ const t=rcTpStat(co,s); return `<td class="${s===S?'sel':''}">${t.tpN?`<b>${_rcTp(t.avg)}</b><i>${t.tpN}곳</i>`:'–'}</td>`; }).join('')}<td>${prev?(d(rcTpStat(co,S).avg,rcTpStat(co,prev).avg)||'–'):'–'}</td></tr>`;
  return `<div style="overflow-x:auto"><table class="rc-tbl"><thead><tr><th>기간</th>${seasons.map(s=>`<th>${s}</th>`).join('')}<th>Δ ${prev?'직전→선택':''}</th></tr></thead><tbody>${rows}${tpRow}</tbody></table></div>`+
    `<div class="unit" style="margin-top:4px">굵은 값 = 매출, 오른쪽 = 영업이익 · 해당 분기 실적 발표 후 시즌의 그 분기 값은 실적치</div>`;
}
function _peerEstHtml(co,S){ // 증권사별: 목표가 + 기간별 영업이익(이전 대비)
  const t=rcTpStat(co,S); if(!t.reports) return '<div class="na-msg">이 시즌에 수집된 리포트가 없습니다</div>';
  const P=repDefaultPeriod(S), ys=rcPeriods(S).slice(-2), cols=[[P,'rev'],[P,'op'],[ys[0],'op'],[ys[1],'op']];
  const vals=cols.map(([p,k])=>rcVals(co,S,p,k));
  const rows=t.rows.slice().sort((a,b)=>a.date<b.date?1:-1).map(r=>{
    const tp=r.tp?`<b>${Number(r.tp).toLocaleString()}</b>${r.base&&r.base!==r.tp?` <span class="${r.tp>r.base?'up':'down'}">${r.tp>r.base?'▲':'▼'}</span><i>이전 ${Number(r.base).toLocaleString()}</i>`:''}`:'–';
    const cs=cols.map(([p,k],ci)=>{ const v=vals[ci][r.bn]; if(v==null) return '<td>–</td>';
      const pv=rcPrevVal(co,S,r.bn,p,k); return `<td>${ci===0?Math.round(v).toLocaleString():`<b>${Math.round(v).toLocaleString()}</b>`}${pv!=null?`<i>${_peerPct(v,pv)}</i>`:''}</td>`; }).join('');
    return `<tr><td><b>${_peerEsc(r.broker)}</b><i>${r.date.slice(5).replace('-','/')}</i></td><td>${_peerEsc(r.rating||'–')}</td><td>${tp}</td>${cs}</tr>`;
  }).join('');
  const avg=`<tr class="avg"><td>평균</td><td></td><td>${t.tpN?Math.round(t.avg).toLocaleString():'–'}</td>${vals.map(m=>{ const a=_rcAvg(Object.values(m)); return `<td>${a==null?'–':Math.round(a).toLocaleString()}</td>`; }).join('')}</tr>`;
  return `<div style="overflow-x:auto"><table class="rc-tbl"><thead><tr><th>증권사</th><th>의견</th><th>목표주가</th><th>${P} 매출</th><th>${P} 영업이익</th><th>${ys[0]} 영업이익</th><th>${ys[1]} 영업이익</th></tr></thead><tbody>${rows}${avg}</tbody></table></div>`+
    `<div class="unit" style="margin-top:4px">% = 같은 증권사의 시즌 이전 추정 대비 · – = 미제시 또는 추정치 추출 전</div>`;
}
function _peerListHtml(co,S){
  const list=((peerDoc&&peerDoc.reports)||[]).filter(r=>r.co===co&&r._s===S).sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:(a.id<b.id?1:-1));
  if(!list.length) return '<div class="na-msg">이 시즌에 수집된 리포트가 없습니다</div>';
  const days=[...new Set(list.map(r=>r.date))];
  return days.map(d=>`<div class="peer-day">발간일 ${d.slice(2)}</div><div class="peer-grid">${list.filter(r=>r.date===d).map(_peerCard).join('')}</div>`).join('');
}
function _peerPrev(rep){ // 같은 종목·같은 증권사의 직전 리포트
  return (peerDoc.reports||[]).filter(x=>x.co===rep.co&&x.broker===rep.broker&&(x.date<rep.date||(x.date===rep.date&&x.id<rep.id)))
    .sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:(a.id<b.id?1:-1))[0]||null;
}
function _peerPrevEst(rep,p){ // 추정치가 있는 직전 리포트에서 같은 기간 값
  const list=(peerDoc.reports||[]).filter(x=>x.co===rep.co&&x.broker===rep.broker&&x.date<rep.date&&(x.est||[]).some(e=>e.p===p&&e.op!=null))
    .sort((a,b)=>a.date<b.date?1:-1);
  if(!list.length) return null;
  const e=list[0].est.find(e=>e.p===p); return e?e.op:null;
}
function _peerCard(r){
  const prev=_peerPrev(r);
  let tp='<span style="color:var(--dim)">TP 없음</span>';
  if(r.tp){
    let dir='';
    if(prev&&prev.tp) dir=r.tp>prev.tp?' <span class="up" style="font-weight:700">상향</span>':r.tp<prev.tp?' <span class="down" style="font-weight:700">하향</span>':' 유지';
    tp=`<b>TP ${Number(r.tp).toLocaleString()}</b>${prev&&prev.tp&&prev.tp!==r.tp?` <span style="color:var(--dim)">(이전 ${Number(prev.tp).toLocaleString()})</span>`:''}${dir}`;
  }
  const meta=[r.date.slice(2),_peerEsc(r.broker),r.analyst?_peerEsc(r.analyst):null,r.rating?_peerEsc(r.rating):null].filter(Boolean).join(' · ');
  let body;
  const estOp=(r.est||[]).filter(e=>e.op!=null);
  if(estOp.length){
    const cons=(peerDoc.consensus||{})[r.co]||{};
    const rows=estOp.map(e=>{
      const pv=_peerPrevEst(r,e.p), cs=e.cons!=null?e.cons:(cons.op||{})[e.p];
      return `<tr><td style="color:var(--sub)">${_peerEsc(e.p)} ${e.k==='실제'?'실제':'추정'}</td><td style="font-weight:800">${_peerNum(e.op)}</td><td>${_peerNum(pv)}</td><td>${_peerPct(e.op,pv)}</td><td>${_peerNum(cs)}</td><td>${_peerPct(e.op,cs)}</td></tr>`;
    }).join('');
    body=`<div style="overflow-x:auto"><table><thead><tr><th>영업이익 (억원)</th><th>현재</th><th>이전</th><th>수정률</th><th>컨센</th><th>괴리율</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }else if(r.est_status==='unreadable'){
    body='<div class="pend">추정치 읽기 불가 — 본문이 이미지로 된 리포트</div>';
  }else if(r.est_status==='na'){
    body='<div class="pend">추정치 표 없는 리포트</div>';
  }else{
    body='<div class="pend">추정치 추출 대기 — 다음 정리 때 채워집니다</div>';
  }
  return `<article class="peer-card" style="border-top:3px solid ${_rcCol(r.co)}"><div class="hd">${r.pdf?`<a class="pdf" href="${_peerEsc(r.pdf)}" target="_blank" rel="noopener">원문</a>`:''}${r.fn?`<a class="pdf fn" href="https://www.fnguide.com/Research/PdfViewer?rptId=${encodeURIComponent(r.fn)}" target="_blank" rel="noopener" title="FnGuide 로그인 필요">FnGuide</a>`:''}<span class="ttl">${_peerEsc(r.title)}</span></div>
    <div class="meta">${meta} · ${tp}</div>${body}</article>`;
}
