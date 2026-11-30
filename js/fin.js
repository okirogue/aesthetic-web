/* 재무제표 탭 — DART 연결 분기 재무(financials.json) + 증권사 평균 추정치 projection(reports.json · peer_reports.json) */
let finInited=false, finDoc=null, finCo=null, finSj='IS', finN=20, finChart=null, finRep=null, finPeer=null;
const FIN_KEY={IS:['매출액','영업이익','당기순이익'],BS:['자산총계','부채총계','자본총계'],CF:['영업활동현금흐름','투자활동현금흐름','재무활동현금흐름']};
const FIN_SUB={IS:['매출원가','판매비와관리비','법인세차감전이익','지배주주순이익'],BS:['현금및현금성자산','매출채권','재고자산','유형자산','무형자산','이익잉여금','지배주주지분'],CF:['유형자산의 취득','배당금 지급']};
async function _finGet(u){ try{ const r=await fetch(u,{cache:'no-store'}); return r.ok?await r.json():null; }catch(e){ return null; } }
async function loadFin(){
  [finDoc,finRep,finPeer]=await Promise.all([_finGet('financials.json'),_finGet('reports.json'),_finGet('peer_reports.json')]);
  if(!finDoc||!finDoc.companies||!Object.keys(finDoc.companies).length){
    document.getElementById('fin-table').innerHTML='<div class="na-msg">financials.json 없음 — DART 키 등록 후 첫 수집이 돌면 표시됩니다</div>';
    document.querySelector('#view-fin .chart-box').style.display='none'; return;
  }
  finCo=(finDoc.order||Object.keys(finDoc.companies)).find(c=>finDoc.companies[c])||Object.keys(finDoc.companies)[0];
  document.querySelectorAll('#fin-sj button').forEach(b=>b.onclick=()=>{document.querySelectorAll('#fin-sj button').forEach(x=>x.classList.remove('active'));b.classList.add('active');finSj=b.dataset.sj;renderFin();});
  document.querySelectorAll('#fin-range button').forEach(b=>b.onclick=()=>{document.querySelectorAll('#fin-range button').forEach(x=>x.classList.remove('active'));b.classList.add('active');finN=+b.dataset.n;renderFin();});
  renderFin();
}
function _finNextQ(l,k){ let q=+l[0], y=+l.slice(2); for(let i=0;i<k;i++){ q++; if(q>4){q=1;y++;} } return `${q}Q${String(y).padStart(2,'0')}`; }
function _finAvg(a){ const v=a.filter(x=>x!=null&&!isNaN(x)); return v.length?{v:v.reduce((s,x)=>s+x,0)/v.length,n:v.length}:null; }
// 종목의 기간별 증권사 추정 평균 {period:{rev:{v,n},op:{v,n}}} — period는 '4Q26' 또는 'FY26'
function finEstimates(co){
  const out={}; const put=(p,k,vals)=>{ const a=_finAvg(vals); if(a){ (out[p]=out[p]||{})[k]=a; } };
  if(co==='파마리서치'&&finRep&&finRep.reports){
    const season=(finRep.seasons||[]).slice(-1)[0];
    const byB={}; finRep.reports.filter(r=>(r.est_season||r.season)===season&&r.est).sort((a,b)=>a.date<b.date?-1:1).forEach(r=>byB[r.broker]=r); // 증권사당 최신 1건
    const rs=Object.values(byB), keys=new Set(rs.flatMap(r=>Object.keys(r.est)));
    keys.forEach(k=>{ const m=/^(\d)Q(\d{2})E$/.exec(k), y=/^20(\d{2})E$/.exec(k); const p=m?`${m[1]}Q${m[2]}`:y?`FY${y[1]}`:null; if(!p) return;
      put(p,'rev',rs.map(r=>r.est[k]&&r.est[k].rev)); put(p,'op',rs.map(r=>r.est[k]&&r.est[k].op)); });
    out._src=`${season} 시즌 · 증권사당 최신 1건`;
  }else if(finPeer&&finPeer.reports){
    const cut=new Date(Date.now()-150*864e5).toISOString().slice(0,10);
    const byB={}; finPeer.reports.filter(r=>r.co===co&&r.date>=cut&&(r.est||[]).length).sort((a,b)=>a.date<b.date?-1:1).forEach(r=>byB[r.broker]=r);
    const rs=Object.values(byB), keys=new Set(rs.flatMap(r=>r.est.filter(e=>e.k!=='실제').map(e=>e.p)));
    keys.forEach(p=>{ const g=k=>rs.map(r=>{const e=r.est.find(x=>x.p===p&&x.k!=='실제'); return e?e[k]:null;}); put(p,'rev',g('rev')); put(p,'op',g('op')); });
    out._src='최근 150일 · 증권사당 최신 1건';
  }
  return out;
}
function _finFmt(v){ if(v==null) return '<span style="color:var(--dim)">—</span>'; const r=Math.round(v); return `<span class="${r<0?'neg':''}">${r.toLocaleString()}</span>`; }
function _finPct(a,b){ return (a==null||b==null||!(b>0))?null:a/b*100; }
function renderFin(){
  const d=finDoc.companies[finCo]; if(!d) return;
  const order=(finDoc.order||Object.keys(finDoc.companies)).filter(c=>finDoc.companies[c]);
  document.getElementById('fin-co-chips').innerHTML=order.map(c=>`<span class="filter-chip ${c===finCo?'on':''}" onclick="finCo='${c}';renderFin()"><span class="co-dot" style="background:${(typeof CO_COLORS!=='undefined'&&CO_COLORS[c])||'#9aa4af'}"></span>${c}</span>`).join('');
  document.getElementById('fin-note').textContent=`${finDoc.basis||'DART 공시 · 연결'} · ${finDoc.unit||'억원'}${finDoc.updated?` · ${finDoc.updated} 갱신`:''}`;
  const N=d.periods.length, off=Math.max(0,N-finN), P=d.periods.slice(off), S=d[finSj]||{};
  const row=n=>S[n]?S[n].slice(off):null;
  // projection (손익만): 마지막 실적 분기 다음 4개 분기 + 연간 추정
  let EQ=[], EY=[], est={};
  if(finSj==='IS'&&N){
    est=finEstimates(finCo); const last=d.periods[N-1];
    EQ=[1,2,3,4].map(k=>_finNextQ(last,k));
    EY=Object.keys(est).filter(k=>/^FY\d{2}$/.test(k)).sort().filter(k=>+k.slice(2)>=+last.slice(2)).slice(0,3);
  }
  const eCols=[...EQ,...EY];
  const eVal=(p,k)=>est[p]&&est[p][k]?est[p][k]:null;
  const th=`<th>${finSj==='BS'?'분기말':'분기'} (억원)</th>${P.map(p=>`<th>${p}</th>`).join('')}${eCols.map((p,i)=>`<th class="e ${i===0?'first':''}">${p}E</th>`).join('')}`;
  const tr=(name,cls,vals,evals)=>`<tr class="${cls}"><td>${name}</td>${vals.map(v=>`<td>${v}</td>`).join('')}${eCols.map((p,i)=>`<td class="e ${i===0?'first':''}">${evals?evals(p):'<span style="color:var(--dim)">—</span>'}</td>`).join('')}</tr>`;
  const eCell=k=>p=>{ const x=eVal(p,k); return x?`${_finFmt(x.v)}<span class="n">${x.n}곳</span>`:'<span style="color:var(--dim)">—</span>'; };
  let body='';
  const names=[...FIN_KEY[finSj],...FIN_SUB[finSj]], used=new Set();
  const emit=(n,cls)=>{ const r=row(n); if(!r||used.has(n)) return; used.add(n);
    body+=tr(n,cls,r.map(_finFmt),finSj==='IS'&&n==='매출액'?eCell('rev'):finSj==='IS'&&n==='영업이익'?eCell('op'):null); };
  if(finSj==='IS'){
    emit('매출액','key'); emit('매출원가','sub'); 
    if(row('매출총이익')) emit('매출총이익','');
    emit('판매비와관리비','sub'); emit('영업이익','key');
    const rv=row('매출액'), op=row('영업이익');
    if(rv&&op) body+=tr('영업이익률','sub',rv.map((v,i)=>{const x=_finPct(op[i],v);return x==null?'—':x.toFixed(1)+'%';}),p=>{const a=eVal(p,'op'),b=eVal(p,'rev');const x=a&&b?_finPct(a.v,b.v):null;return x==null?'<span style="color:var(--dim)">—</span>':x.toFixed(1)+'%';});
    if(rv){ const full=S['매출액']; body+=tr('매출 YoY','sub',P.map((_,i)=>{const j=off+i;const x=j>=4?_finPct(full[j]-full[j-4],full[j-4]):null;return x==null?'—':`<span class="${x<0?'neg':''}">${x>=0?'+':''}${x.toFixed(1)}%</span>`;}),
      p=>{ const e=eVal(p,'rev'); if(!e||!/^\dQ/.test(p)) return '<span style="color:var(--dim)">—</span>'; const py=`${p[0]}Q${String(+p.slice(2)-1).padStart(2,'0')}`; const j=d.periods.indexOf(py); const x=j>=0?_finPct(e.v-full[j],full[j]):null; return x==null?'<span style="color:var(--dim)">—</span>':`<span class="${x<0?'neg':''}">${x>=0?'+':''}${x.toFixed(1)}%</span>`; }); }
    emit('법인세차감전이익','sub'); emit('당기순이익','key'); emit('지배주주순이익','sub');
  }else if(finSj==='BS'){
    emit('자산총계','key'); ['유동자산','현금및현금성자산','매출채권','재고자산','비유동자산','유형자산','무형자산'].forEach(n=>emit(n,'sub'));
    emit('부채총계','key'); ['유동부채','비유동부채'].forEach(n=>emit(n,'sub'));
    emit('자본총계','key'); ['지배주주지분','이익잉여금'].forEach(n=>emit(n,'sub'));
    const a=row('부채총계'), e=row('자본총계'); if(a&&e) body+=tr('부채비율','sub',a.map((v,i)=>{const x=_finPct(v,e[i]);return x==null?'—':x.toFixed(0)+'%';}));
  }else{
    emit('영업활동현금흐름','key'); emit('투자활동현금흐름','key'); emit('유형자산의 취득','sub'); emit('재무활동현금흐름','key'); emit('배당금 지급','sub');
    const o=row('영업활동현금흐름'), c=row('유형자산의 취득'); if(o&&c) body+=tr('FCF (영업 − 유형자산 취득)','',o.map((v,i)=>_finFmt(v==null||c[i]==null?null:v-Math.abs(c[i]))));
  }
  names.forEach(n=>emit(n,'sub'));
  document.getElementById('fin-table').innerHTML=`<div class="fin-wrap"><table class="fin-tbl"><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table></div>`;
  const wrap=document.querySelector('#fin-table .fin-wrap'); if(wrap) wrap.scrollLeft=wrap.scrollWidth;
  const hasE=eCols.some(p=>est[p]);
  document.getElementById('fin-foot').innerHTML=(finSj==='IS'?`회색 열(E) = 증권사 추정 평균(${est._src||'추정치 없음'}) · 숫자 옆 n곳 = 평균에 들어간 증권사 수 · 추정은 매출·영업이익만${hasE?'':' · <b>이 종목은 아직 수집된 추정치가 없습니다</b>'} · `:'')
    +(finSj==='CF'?'분기 현금흐름 = 누적 공시의 분기 간 차이 · ':'')+'분기 라벨 = 기간 종료월 기준 달력 분기 · 결산 분기 손익 = 연간 − 직전 누적';
  // 차트
  const C=FIN_KEY[finSj].filter(n=>row(n)), cols=['#8bc34a','#4a90d9','#e0a13c'];
  const labels=[...P,...(finSj==='IS'?EQ.map(p=>p+'E'):[])];
  const ds=C.map((n,i)=>{ const base=row(n), k=n==='매출액'?'rev':n==='영업이익'?'op':null;
    const ext=finSj==='IS'?EQ.map(p=>{const x=k&&eVal(p,k);return x?Math.round(x.v):null;}):[];
    const isLine=finSj==='IS'&&i>0;
    return {label:n,type:isLine?'line':'bar',data:[...base,...ext],borderColor:cols[i],backgroundColor:isLine?'transparent':labels.map((_,j)=>j>=P.length?cols[i]+'66':cols[i]),borderWidth:isLine?2:0,pointRadius:isLine?2:0,tension:.25,
      segment:isLine?{borderDash:c=>c.p1DataIndex>=P.length?[5,4]:undefined}:undefined,order:isLine?0:1}; });
  document.getElementById('fin-chart-ttl').textContent=`${finCo} · ${C.join(' · ')} (억원)${finSj==='IS'&&EQ.some(p=>est[p])?' · 옅은 막대·점선 = 증권사 추정 평균':''}`;
  try{ if(finChart) finChart.destroy();
    finChart=new Chart(document.getElementById('fin-chart'),{type:'bar',data:{labels,datasets:ds},options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},
      plugins:{legend:{labels:{color:'#67707b',font:{size:11},boxWidth:14}}},scales:{x:{ticks:{color:'#9aa4af',font:{size:10}},grid:{display:false}},y:{ticks:{color:'#9aa4af'},grid:{color:'#eef1f3'}}}}});
  }catch(e){}
}
