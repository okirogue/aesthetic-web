/* 국내외 버즈 — 국내: 네이버 카페 정성 분석(buzz_insights.json) · 주차 칩/한눈에 카드는 해외(eu.js)와 공용 */
/* 제품별 정성 분석 (buzz_insights.json · 주차별 누적 · Claude 주간 요약) */
let insightDoc=null, insightWeek=null;
async function loadInsights(){
  try{
    const r=await fetch('buzz_insights.json',{cache:'no-store'});
    if(!r.ok) return;
    insightDoc=await r.json();
    if(insightDoc.weeks){
      insightWeek=insightDoc.latest||Object.keys(insightDoc.weeks).sort().pop();
      renderBzWeeks(); renderInsights(insightDoc.weeks[insightWeek]); renderBzGlance();
    }else{ renderInsights(insightDoc); }   // 구버전(단일) 호환
  }catch(e){}
}
function isoWeekMon(w){ // '2026-W30' -> 그 주 월요일(UTC Date)
  const m=/^(\d{4})-W(\d{1,2})$/.exec(w); if(!m) return null;
  const y=+m[1], wk=+m[2];
  const jan4=new Date(Date.UTC(y,0,4));
  const dow=jan4.getUTCDay()||7;
  const mon=new Date(jan4); mon.setUTCDate(jan4.getUTCDate()-dow+1+(wk-1)*7);
  return mon;
}
function isoWeekRange(w){ // '2026-W30' -> '7/20~7/26' (월~일)
  const mon=isoWeekMon(w); if(!mon) return w;
  const sun=new Date(mon); sun.setUTCDate(mon.getUTCDate()+6);
  const f=d=>`${d.getUTCMonth()+1}/${d.getUTCDate()}`;
  return `${f(mon)}~${f(sun)}`;
}
function renderInsightWeeks(){ renderBzWeeks(); }
const BZ_RECENT=4;
function renderBzWeeks(){ // 국내·해외 공용 주차 선택: 최근 4주 칩 + 이전 주차 목록(월별) + 좌우 이동
  const el=document.getElementById('bz-weeks'); if(!el) return;
  const set=new Set([...(insightDoc&&insightDoc.weeks?Object.keys(insightDoc.weeks):[]),...(typeof euDoc!=='undefined'&&euDoc&&euDoc.weeks?Object.keys(euDoc.weeks):[])]);
  const weeks=[...set].sort().reverse(); const cur=insightWeek||euWeek; const idx=weeks.indexOf(cur);
  const label=(w,i)=>{ const range=isoWeekRange(w); return i===0?`이번주(${range})`:i===1?`지난주(${range})`:range; };
  const chip=(w,i)=>`<span class="filter-chip ${w===cur?'on':''}" onclick="setBzWeek('${w}')">${label(w,i)}</span>`;
  const nav=(to,txt,ttl)=>`<button type="button" class="bz-wnav" title="${ttl}" aria-label="${ttl}" ${to?`onclick="setBzWeek('${to}')"`:'disabled'}>${txt}</button>`;
  const older=weeks.slice(BZ_RECENT), groups=[];
  older.forEach(w=>{ const mon=isoWeekMon(w); const g=mon?`${mon.getUTCFullYear()}년 ${mon.getUTCMonth()+1}월`:'기타';
    if(!groups.length||groups[groups.length-1].g!==g) groups.push({g,ws:[]}); groups[groups.length-1].ws.push(w); });
  const sel=older.length?`<select class="bz-wsel ${idx>=BZ_RECENT?'on':''}" aria-label="이전 주차 선택" onchange="if(this.value)setBzWeek(this.value)">`+
    `<option value="">이전 주차 ${older.length}개</option>`+
    groups.map(g=>`<optgroup label="${g.g}">${g.ws.map(w=>`<option value="${w}" ${w===cur?'selected':''}>${isoWeekRange(w)}</option>`).join('')}</optgroup>`).join('')+`</select>`:'';
  el.innerHTML=nav(idx>=0&&idx<weeks.length-1?weeks[idx+1]:null,'◀','한 주 전')+
    weeks.slice(0,BZ_RECENT).map(chip).join('')+
    nav(idx>0?weeks[idx-1]:null,'▶','한 주 뒤')+sel;
}
function setBzWeek(w){
  insightWeek=w; bzOpen={};
  if(insightDoc&&insightDoc.weeks){
    if(insightDoc.weeks[w]) renderInsights(insightDoc.weeks[w]);
    else{ document.getElementById('insight-summary').innerHTML=''; document.getElementById('insights').innerHTML='<div class="na-msg">해당 주차 국내 분석 없음</div>'; }
  }
  if(typeof euDoc!=='undefined'&&euDoc){ euWeek=w; renderEUAll(); }
  renderBzWeeks(); renderBzGlance();
}
function setInsightWeek(w){ setBzWeek(w); }
function _bzWeekTotal(w){ const d=insightDoc&&insightDoc.weeks&&insightDoc.weeks[w]; return d?(d.products||[]).reduce((s,p)=>s+(p.count>0?p.count:0),0):null; }
function _bzDelta(cur,prev){ if(!prev) return ''; const dd=Math.round((cur/prev-1)*100); if(Math.abs(dd)>500) return `<span class="${dd>=0?'up':'down'}">${dd>=0?'급증':'급감'}</span>`; return `<span class="${dd>=0?'up':'down'}">${dd>=0?'▲':'▼'} ${Math.abs(dd)}%</span>`; }
function renderBzGlance(){ // 한눈에: 국내 카페 발화량 / 해외 검색 모멘텀·레딧
  const el=document.getElementById('bz-glance'); if(!el) return;
  let kr='<div class="na-msg" style="padding:0">국내 데이터 없음</div>', gl='<div class="na-msg" style="padding:0">해외 데이터 로딩 중…</div>';
  const d=insightDoc&&insightDoc.weeks&&insightDoc.weeks[insightWeek];
  if(d){
    const ws=Object.keys(insightDoc.weeks).sort(); const pw=ws[ws.indexOf(insightWeek)-1];
    const tot=_bzWeekTotal(insightWeek), ptot=pw?_bzWeekTotal(pw):0;
    const top=(d.products||[]).filter(p=>p.count>0).sort((a,b)=>b.count-a.count).slice(0,4).map(p=>{
      const pp=pw?(insightDoc.weeks[pw].products||[]).find(x=>x.name===p.name):null;
      return `<div class="r"><span class="n">${p.name}</span><span class="c">${p.count.toLocaleString()}</span>${_bzDelta(p.count,pp&&pp.count>0?pp.count:0)}</div>`;}).join('');
    kr=`<div class="big">${tot.toLocaleString()}<small>건</small> ${_bzDelta(tot,ptot)}</div><div class="cap">네이버 카페 유효 신규글 · 전주 대비</div><div class="rows">${top}</div>`;
  }
  const e=typeof euCur==='function'?euCur():null;
  if(e){
    const ms=typeof euMomentumList==='function'?euMomentumList(e):[];
    const rd=((e.reviews||{}).regions||[]).find(r=>r.region==='REDDIT');
    const up=ms.filter(x=>x.m>=0).length;
    const rows=ms.slice().sort((a,b)=>b.m-a.m).map(x=>`<div class="r"><span class="n">${x.name}</span><span class="${x.m>=0?'up':'down'}">${x.m>=0?'▲':'▼'} ${Math.abs(x.m)}%</span></div>`).join('');
    gl=`<div class="big">${ms.length?`${up}<small>/${ms.length}개국 상승</small>`:'—'}</div><div class="cap">리쥬란 검색 모멘텀(12주)${rd?` · 레딧 긍정 ${(rd.pos||[]).length} / 부정 ${(rd.neg||[]).length}`:''}</div><div class="rows two">${rows}</div>`;
  }
  el.innerHTML=`<div class="g kr"><div class="h">국내 · 네이버 카페</div>${kr}</div><div class="g gl"><div class="h">해외 · 검색 모멘텀 + 레딧</div>${gl}</div>`;
}
function _bzItem(x){ // pos/neg 항목: 문자열 or {t,u}
  const t=typeof x==='string'?x:x.t, u=typeof x==='object'&&x.u?x.u:null;
  return `${t}${u?` <a href="${u}" target="_blank" style="font-size:11px;color:var(--blue);text-decoration:none;white-space:nowrap">원문↗</a>`:''}`;
}
const BZ_TAG_CSS={seed:'background:#fbeaea;color:#c0392b',seedish:'background:#fdf3e3;color:#b9770e',ad:'background:#eaf2fb;color:#2e6da4',nat:'background:#e9f5e7;color:#3c7f36',risk:'background:#fbeaea;color:#c0392b',noise:'background:#eef0f2;color:#9aa4af',news:'background:#eef0f2;color:#67707b',viral:'background:#f3eafb;color:#7d3c98',mix:'background:#eef0f2;color:#67707b'};
function _bzTag(p,small){ if(!p.tag) return ''; const s=BZ_TAG_CSS[p.tag.k]||BZ_TAG_CSS.mix;
  return `<span style="font-size:10px;padding:2px 8px;border-radius:10px;font-weight:700;${s}">${p.tag.label}</span>`; }
function _bzPrevCounts(name){ // 현재 주 포함 최근 3개 주차 count 시계열(과거→현재)
  if(!insightDoc||!insightDoc.weeks) return [];
  const ws=Object.keys(insightDoc.weeks).sort();
  const upto=ws.filter(w=>w<=insightWeek).slice(-3);
  return upto.map(w=>{ const p=(insightDoc.weeks[w].products||[]).find(x=>x.name===name); return p&&p.count>0?p.count:0; });
}
function _bzSpark(c){ const mx=Math.max(...c,1);
  return c.map((v,i)=>`<span style="display:inline-block;width:9px;margin-right:2px;background:${i===c.length-1?'#8bc34a':'#cfd8c7'};height:${Math.max(3,Math.round(v/mx*22))}px;border-radius:2px;vertical-align:bottom"></span>`).join(''); }
let bzOpen={};
function bzToggle(name){ bzOpen[name]=!bzOpen[name]; renderInsights(insightDoc.weeks?insightDoc.weeks[insightWeek]:insightDoc);
  if(bzOpen[name]){ const el=document.getElementById('bz-det-'+name); if(el) el.scrollIntoView({behavior:'smooth',block:'center'}); } }
let bzSumOpen=false;
function bzSumToggle(){ bzSumOpen=!bzSumOpen; renderInsights(insightDoc.weeks?insightDoc.weeks[insightWeek]:insightDoc); }
function renderInsights(d){
  const note=document.getElementById('insight-note');
  if(note&&d.updated) note.textContent=`${d.window_note||`데이터 기간 ${isoWeekRange(insightWeek)}(월~일)`} · ${d.updated} 요약`;
  const sm=document.getElementById('insight-summary');
  const isLatest=insightDoc&&insightDoc.weeks&&insightWeek===(insightDoc.latest||Object.keys(insightDoc.weeks).sort().pop());
  const lbl=(isLatest?'이번주':'주간')+(insightWeek&&insightWeek.includes('-W')?`(${isoWeekRange(insightWeek)})`:'')+' 요약'+(d.estimated?' · 소급 추정':'');
  if(sm){
    if(d.highlights&&d.highlights.length){ // v2: 핵심 이슈 카드 + 원문 접기
      const cards=d.highlights.map(h=>`<div class="rev" style="flex:1 1 240px;margin:0"><div style="font-size:13px;font-weight:800;margin-bottom:4px">${h.t}</div><div style="font-size:12.5px;color:var(--sub)">${h.d}</div></div>`).join('');
      sm.innerHTML=`<div class="sec-h" style="margin:4px 0 10px"><div class="l"><h2 style="font-size:14.5px">${lbl} — 핵심 이슈</h2></div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px">${cards}</div>
        <div style="text-align:center;margin:4px 0 10px"><span class="filter-chip" onclick="bzSumToggle()">${bzSumOpen?'요약 원문 접기 ▴':'전체 요약 원문 보기 ▾'}</span></div>
        ${bzSumOpen?`<div class="rev" style="border-left:3px solid var(--lime);background:var(--lime-bg)"><div class="body">${d.summary}</div></div>`:''}`;
    }else if(d.summary){
      sm.innerHTML=`<div class="rev" style="border-left:3px solid var(--lime);background:var(--lime-bg)"><div class="top"><span class="src" style="color:var(--green-d);font-weight:700">${lbl}</span></div><div class="body">${d.summary}</div></div>`;
    }else sm.innerHTML='';
  }
  const el=document.getElementById('insights');
  const prods=(d.products||[]).slice().sort((a,b)=>(b.count||b.idx||0)-(a.count||a.idx||0));
  if(!prods.length) return;
  const v2=prods.some(p=>p.hl||p.tag);
  if(!v2){ el.innerHTML=prods.map(p=>_bzLegacyCard(p)).join(''); return; }
  // ---- v2: 스코어보드 ----
  const act=prods.filter(p=>p.count>0), zero=prods.filter(p=>!(p.count>0));
  const bzMax=Math.max(...act.map(p=>p.count||0),1);
  const rows=act.map(p=>{
    const c=_bzPrevCounts(p.name); const cur=c[c.length-1], prev=c.length>1?c[c.length-2]:0;
    let dtxt;
    if(!prev) dtxt='<span style="color:var(--dim);font-size:11px">신규</span>';
    else{ const dd=Math.round((cur/prev-1)*100);
      dtxt=Math.abs(dd)>500?`<span style="color:${dd>=0?'var(--up)':'var(--down)'};font-weight:700;font-size:11px">${dd>=0?'급증':'급감'}</span>`
        :`<span style="color:${dd>=0?'var(--up)':'var(--down)'};font-weight:700;font-size:11px">${dd>=0?'▲':'▼'} ${Math.abs(dd)}%</span>`; }
    const bw=Math.max(2,Math.round((p.count||0)/bzMax*100));
    return `<tr onclick="bzToggle('${p.name}')" style="cursor:pointer">
      <td style="font-weight:800;white-space:nowrap">${p.name} <span style="font-size:10px;color:var(--dim);font-weight:400">${p.brand||''}</span></td>
      <td style="text-align:right;font-variant-numeric:tabular-nums;font-weight:700">${(p.count||0).toLocaleString()} ${dtxt}</td>
      <td style="min-width:110px"><div class="bz-bar"><i style="width:${bw}%"></i></div></td>
      <td style="white-space:nowrap">${_bzSpark(c)}</td>
      <td>${_bzTag(p)}</td>
      <td style="font-size:12px;color:var(--sub)">${p.hl||''}</td></tr>`;
  }).join('');
  const zeroLine=zero.length?`<div style="font-size:11.5px;color:var(--dim);padding:8px">유효 0건: ${zero.map(p=>`${p.name}(${(p.obs||'').slice(0,28)}${(p.obs||'').length>28?'…':''})`).join(' · ')}</div>`:'';
  const board=`<div class="sec-h" style="margin:14px 0 10px"><div class="l"><h2 style="font-size:14.5px">품목 스코어보드</h2></div><span class="note">유효 신규글 · 3주 추이 · 행 클릭 시 아래에 상세(원문 링크) 펼침</span></div>
    <div class="chart-box" style="padding:6px 10px;overflow-x:auto"><table class="bz-tbl"><thead><tr><th>품목</th><th style="text-align:right">유효 신규 (WoW)</th><th>발화량</th><th>3주 추이</th><th>성격</th><th>이번 주 한 줄</th></tr></thead><tbody>${rows}</tbody></table>${zeroLine}</div>`;
  // ---- v2: 상세 아코디언 ----
  const det=act.map(p=>{
    const open=!!bzOpen[p.name];
    const head=`<div class="top" style="margin:0;cursor:pointer" onclick="bzToggle('${p.name}')"><span style="font-size:${open?'14':'13.5'}px;font-weight:${open?'800':'700'}">${p.name} <span style="font-size:11px;color:var(--dim);font-weight:400">${p.brand||''}</span> ${_bzTag(p)}</span><span class="src">${p.sample?`유효 ${p.sample.replace('유효 ','')}`:`~${(p.count||0).toLocaleString()}건`} · ${open?'▾ 접기':'▸ 펼치기'}</span></div>`;
    if(!open) return '';
    const pos=(p.pos||[]).map(t=>`<div style="font-size:13px;margin:3px 0"><span style="color:var(--up);font-weight:700">▲</span> ${_bzItem(t)}</div>`).join('');
    const neg=(p.neg||[]).map(t=>`<div style="font-size:13px;margin:3px 0"><span style="color:var(--down);font-weight:700">▼</span> ${_bzItem(t)}</div>`).join('');
    const keys=(p.keys||[]).map(k=>`<span class="filter-chip" style="cursor:default;padding:2px 9px;font-size:11px">${k}</span>`).join(' ');
    return `<div class="rev" id="bz-det-${p.name}" style="margin-bottom:8px">${head}<div style="margin-top:6px">${pos}${neg}</div>
      <div style="margin-top:7px;display:flex;gap:5px;flex-wrap:wrap;align-items:center"><span style="font-size:10px;color:var(--green-d);font-weight:800">KEY</span> ${keys}</div>
      ${p.obs?`<div style="margin-top:6px;font-size:12px;color:var(--dim)">※ ${p.obs}</div>`:''}</div>`;
  }).join('');
  el.innerHTML=board+(det?`<div class="sec-h" style="margin:16px 0 10px"><div class="l"><h2 style="font-size:14.5px">품목 상세</h2></div><span class="note">스코어보드 행을 다시 누르면 닫힘</span></div>`+det:'');
}
function _bzLegacyCard(p){ // v1 주차 호환 렌더 (기존 로직)
    if(p.idx!==undefined&&p.idx!==null&&!(p.count>0)){
      const wc=p.wow>=0?'up':'down', ws=p.wow>=0?'▲':'▼';
      const notes=(p.notes||[]).map(t=>`<div style="font-size:13px;margin:3px 0"><span style="color:var(--dim);font-weight:700">·</span> ${t}</div>`).join('');
      return `<div class="rev" style="margin-bottom:10px"><div class="top">
        <span style="font-size:14px;font-weight:800">${p.name} <span style="font-size:11px;color:var(--dim);font-weight:400">${p.brand||''}</span></span>
        <span class="src">검색지수 ${p.idx}${p.wow!=null?` · WoW <span class="${wc}" style="font-weight:700">${ws} ${Math.abs(p.wow)}%</span>`:''}</span></div>${notes}</div>`;
    }
    if(!(p.count>0)) return `<div class="rev" style="margin-bottom:8px;opacity:.7"><div class="top"><span style="font-size:14px;font-weight:700">${p.name} <span style="font-size:11px;color:var(--dim);font-weight:400">${p.brand||''}</span></span><span class="src">${p.obs?`유효 0건${p.sample?` (${p.sample})`:''}`:'수집 대기'}</span></div><div style="font-size:12px;color:var(--dim)">${p.obs||'다음 /buzzraw 수집 후 분석됩니다'}</div></div>`;
    const pos=(p.pos||[]).map(t=>`<div style="font-size:13px;margin:3px 0"><span style="color:var(--up);font-weight:700">▲</span> ${_bzItem(t)}</div>`).join('');
    const neg=(p.neg||[]).map(t=>`<div style="font-size:13px;margin:3px 0"><span style="color:var(--down);font-weight:700">▼</span> ${_bzItem(t)}</div>`).join('');
    const keys=(p.keys||[]).map(k=>`<span class="filter-chip" style="cursor:default;padding:2px 9px;font-size:11px">${k}</span>`).join(' ');
    return `<div class="rev" style="margin-bottom:10px"><div class="top">
      <span style="font-size:14px;font-weight:800">${p.name} <span style="font-size:11px;color:var(--dim);font-weight:400">${p.brand||''}</span></span>
      <span class="src">~${(p.count||0).toLocaleString()}건${p.sample?` (샘플 ${p.sample})`:''}</span></div>
      ${pos}${neg}
      <div style="margin-top:7px;display:flex;gap:5px;flex-wrap:wrap;align-items:center"><span style="font-size:10px;color:var(--green-d);font-weight:800">KEY</span> ${keys}</div>
      ${p.obs?`<div style="margin-top:6px;font-size:12px;color:var(--dim)">※ ${p.obs}</div>`:''}</div>`;
}
