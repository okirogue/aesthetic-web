/* 리포트 탭 › 피어 리포트 (peer_reports.json · 네이버 금융 리서치 자동 수집 + 추정치 주기 추출) */
let peerDoc=null, peerCo='all', peerMonth=null, peerInited=false;
document.querySelectorAll('#rep-mode button').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('#rep-mode button').forEach(x=>x.classList.remove('active')); b.classList.add('active');
  const peer=b.dataset.m==='peer';
  document.getElementById('rep-pane-pharma').style.display=peer?'none':'';
  document.getElementById('rep-pane-peer').style.display=peer?'':'none';
  if(peer&&!peerInited){ peerInited=true; loadPeer(); }
  if(!peer) window.dispatchEvent(new Event('resize'));
});
async function loadPeer(){
  const el=document.getElementById('peer-list');
  try{
    const r=await fetch('peer_reports.json',{cache:'no-store'});
    if(!r.ok){ el.innerHTML='<div class="na-msg">peer_reports.json 없음 — 첫 수집 후 표시됩니다</div>'; return; }
    peerDoc=await r.json();
  }catch(e){ el.innerHTML='<div class="na-msg">피어 리포트 로드 실패</div>'; return; }
  const ms=[...new Set((peerDoc.reports||[]).map(x=>x.date.slice(0,7)))].sort().reverse();
  peerMonth=ms[0]||null;
  renderPeer();
}
function _peerEsc(s){ return String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
function _peerPct(cur,base){ // 기준값이 0·음수면 비율이 의미 없으므로 표시하지 않음
  if(cur==null||base==null||!(base>0)) return '<span style="color:var(--dim)">—</span>';
  const v=Math.round((cur/base-1)*100);
  if(v===0) return '<span style="color:var(--dim)">0%</span>';
  return `<span class="${v>0?'up':'down'}" style="font-weight:700">${v>0?'+':''}${v}%</span>`;
}
function _peerNum(v){ return v==null?'<span style="color:var(--dim)">—</span>':Math.round(v).toLocaleString(); }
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
  const col=(typeof CO_COLORS!=='undefined'&&CO_COLORS[r.co])||'#9aa4af';
  return `<article class="peer-card" style="border-top:3px solid ${col}"><div class="hd"><span class="co">${_peerEsc(r.co)}</span>${r.pdf?`<a class="pdf" href="${_peerEsc(r.pdf)}" target="_blank" rel="noopener">원문</a>`:''}${r.fn?`<a class="pdf fn" href="https://www.fnguide.com/Research/PdfViewer?rptId=${encodeURIComponent(r.fn)}" target="_blank" rel="noopener" title="FnGuide 로그인 필요">FnGuide</a>`:''}<span class="ttl">${_peerEsc(r.title)}</span></div>
    <div class="meta">${meta} · ${tp}</div>${body}</article>`;
}
function renderPeer(){
  if(!peerDoc) return;
  renderPeerSummary();
  const all=peerDoc.reports||[];
  const cos=(peerDoc.companies||[]).map(c=>c.co);
  const inMonth=all.filter(r=>!peerMonth||r.date.slice(0,7)===peerMonth);
  const chip=(id,label,n)=>`<span class="filter-chip ${peerCo===id?'on':''} ${n?'':'zero'}" onclick="peerCo='${id}';renderPeer()">${id!=='all'?`<span class="co-dot" style="background:${(typeof CO_COLORS!=='undefined'&&CO_COLORS[id])||'#9aa4af'}"></span>`:''}${label} <span class="chip-n">${n}</span></span>`;
  document.getElementById('peer-co-chips').innerHTML=chip('all','전체',inMonth.length)+cos.map(c=>chip(c,c,inMonth.filter(r=>r.co===c).length)).join('');
  const months=[...new Set(all.map(x=>x.date.slice(0,7)))].sort().reverse().slice(0,12);
  document.getElementById('peer-month-chips').innerHTML=months.map(m=>`<span class="filter-chip ${m===peerMonth?'on':''}" onclick="peerMonth='${m}';renderPeer()">${m.slice(2).replace('-','.')}</span>`).join('');
  const note=document.getElementById('peer-note');
  if(note) note.textContent=`FnGuide(매일 09시) + 한경·증권사 게시판(평일 30분 간격)${peerDoc.updated?` · 마지막 자동 수집 ${peerDoc.updated}`:''}`;
  const list=inMonth.filter(r=>peerCo==='all'||r.co===peerCo).sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:(a.id<b.id?1:-1));
  const el=document.getElementById('peer-list');
  if(!list.length){ el.innerHTML=`<div class="na-msg">${all.length?'해당 조건의 리포트 없음':'아직 수집된 리포트가 없습니다 — 자동 수집 연결 준비 중'}</div>`; return; }
  const days=[...new Set(list.map(r=>r.date))];
  el.innerHTML=days.map(d=>`<div class="peer-day">발간일 ${d.slice(2)}</div><div class="peer-grid">${list.filter(r=>r.date===d).map(_peerCard).join('')}</div>`).join('');
}

/* ── 기업별 요약 카드: 최근 3개월, 증권사당 최신 1건 기준 목표가·투자의견·영업이익 추정 평균 ── */
function _peerBn(b){ return String(b||'').replace(/\s+/g,'').replace(/(투자증권|금융투자|증권|투자)$/,''); }
function _peerShort(b){ return String(b||'').replace(/(투자증권|금융투자|증권)$/,''); }
function peerSummary(co){
  const all=(peerDoc.reports||[]).filter(r=>r.co===co).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:(a.id<b.id?-1:1));
  const cut=new Date(Date.now()-92*864e5).toISOString().slice(0,10);
  const rs=all.filter(r=>r.date>=cut);
  const last={}, prevTp={};
  all.forEach(r=>{ if(!r.tp) return; const b=_peerBn(r.broker); if(last[b]&&last[b].tp!==r.tp) prevTp[b]=last[b].tp; last[b]=r; });
  const cur=Object.entries(last).filter(([b,r])=>r.date>=cut);
  const tps=cur.map(([b,r])=>r.tp);
  let up=0,dn=0; cur.forEach(([b,r])=>{ if(prevTp[b]!=null){ if(r.tp>prevTp[b]) up++; else if(r.tp<prevTp[b]) dn++; } });
  let buy=0,other=0; cur.forEach(([b,r])=>{ if(!r.rating) return; /buy|매수|outperform|비중확대/i.test(r.rating)?buy++:other++; });
  const hi=cur.slice().sort((a,b)=>b[1].tp-a[1].tp)[0], lo=cur.slice().sort((a,b)=>a[1].tp-b[1].tp)[0];
  // 기간별 영업이익 추정: 증권사당 최신 값
  const byP={};
  rs.forEach(r=>(r.est||[]).forEach(e=>{ if(e.k==='실제'||e.op==null) return; (byP[e.p]=byP[e.p]||{})[_peerBn(r.broker)]=e.op; }));
  const stat=p=>{ const v=Object.values(byP[p]||{}); return v.length?{p,n:v.length,avg:v.reduce((s,x)=>s+x,0)/v.length,min:Math.min(...v),max:Math.max(...v)}:null; };
  const qKey=k=>+k.slice(2)*10+ +k[0];
  const qs=Object.keys(byP).filter(k=>/^\dQ\d{2}$/.test(k)).sort((a,b)=>qKey(a)-qKey(b));
  const fys=Object.keys(byP).filter(k=>/^FY\d{2}$/.test(k)).sort();
  const cols=[qs[0],fys[0],fys[1]].filter(Boolean).map(stat).filter(Boolean);
  return {co,n:rs.length,latest:rs.length?rs[rs.length-1].date:null,tpN:tps.length,tpAvg:tps.length?tps.reduce((s,x)=>s+x,0)/tps.length:null,hi,lo,up,dn,buy,other,cols};
}
function renderPeerSummary(){
  const el=document.getElementById('peer-summary'); if(!el||!peerDoc) return;
  const cos=(peerDoc.companies||[]).map(c=>c.co);
  el.innerHTML=cos.map(co=>{
    const s=peerSummary(co); const col=(typeof CO_COLORS!=='undefined'&&CO_COLORS[co])||'#9aa4af';
    const tp=s.tpN?`<div class="tp">${(s.tpAvg>=100000?Math.round(s.tpAvg/1000)*1000:Math.round(s.tpAvg/100)*100).toLocaleString()}<small>원 · 평균 목표가 ${s.tpN}곳</small></div>
      <div class="ln">${s.tpN>1?`${s.lo[1].tp.toLocaleString()} ${_peerEsc(_peerShort(s.lo[1].broker))} ~ ${s.hi[1].tp.toLocaleString()} ${_peerEsc(_peerShort(s.hi[1].broker))}`:_peerEsc(_peerShort(s.hi[1].broker))+' 1곳'}</div>
      <div class="ln">목표가 <span class="up">상향 ${s.up}</span> / <span class="down">하향 ${s.dn}</span> · 의견 매수 ${s.buy}${s.other?` / 그 외 ${s.other}`:''}</div>`
      :'<div class="ln" style="margin:10px 0">최근 3개월 목표가 없음</div>';
    const est=s.cols.length?`<table><thead><tr><th>OP 억</th>${s.cols.map(c=>`<th>${c.p}E</th>`).join('')}</tr></thead><tbody>
      <tr><td>평균</td>${s.cols.map(c=>`<td class="b">${Math.round(c.avg).toLocaleString()}</td>`).join('')}</tr>
      <tr><td>범위</td>${s.cols.map(c=>`<td class="rg">${c.n>1?Math.round(c.min).toLocaleString()+'~<wbr>'+Math.round(c.max).toLocaleString():'—'}</td>`).join('')}</tr>
      <tr><td>증권사</td>${s.cols.map(c=>`<td>${c.n}곳</td>`).join('')}</tr></tbody></table>`
      :'<div class="pend" style="margin-top:8px">수집된 추정치 없음</div>';
    return `<div class="ps-card ${peerCo===co?'on':''}" style="border-top-color:${col}" onclick="peerCo=peerCo==='${co}'?'all':'${co}';renderPeer()" role="button" tabindex="0">
      <div class="hd"><b>${_peerEsc(co)}</b><span>3개월 ${s.n}건${s.latest?` · 최신 ${s.latest.slice(5).replace('-','/')}`:''}</span></div>${tp}${est}</div>`;
  }).join('');
}
