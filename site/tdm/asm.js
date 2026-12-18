(function(){

const $=id=>document.getElementById(id);
const num=id=>{const e=$(id);if(!e)return null;const v=parseFloat(e.value);return isNaN(v)?null:v};
const r1=x=>Math.round(x*10)/10, r2=x=>Math.round(x*100)/100;
const roundTo=(x,s)=>Math.round(x/s)*s;
/* 院內 phenytoin 僅 100 mg 膠囊：先取最接近 50 mg 的每日總量，非 100 的倍數時以隔日交替表示 */
function phtRegimen(mgday){
 const t=Math.round(mgday/50)*50;
 if(t<=0)return '—';
 if(t%100===0)return `${t} mg/day`;
 return `${t-50} 與 ${t+50} mg 隔日交替（平均 ${t} mg/day）`;
}
const FREQ={QD:24,BID:12,Q12H:12,TID:8,Q8H:8,Q6H:6};
/* 預設抽血時間：Q6H 為當天 06:00，其餘為當天 09:00；預設最後給藥時間＝抽血時間減一個給藥間隔 */
const fmtDT=d=>{const p=n=>String(n).padStart(2,'0');
 return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;};
function defaultTimes(freq){
 const tau=FREQ[freq]||12, draw=new Date();
 draw.setHours(freq==='Q6H'?6:9,0,0,0);
 const last=new Date(draw.getTime()-tau*3600000);
 return {draw:fmtDT(draw),last:fmtDT(last)};
}
function applyDefaultTimes(k){
 const p='d'+k+'_',f=$(p+'freq'),dw=$(p+'draw'),ls=$(p+'last');
 if(!f||!dw||!ls)return;
 const t=defaultTimes(f.value);
 if(dw.dataset.touched!=='1')dw.value=t.draw;
 if(ls.dataset.touched!=='1')ls.value=t.last;
}

const UNIT={CBZ:'mcg/mL',PHT:'mcg/mL',VPA:'mg/L',PB:'mcg/mL'};
const DRUGS={
 CBZ:{name:'Carbamazepine',forms:[['IR','Carbamazepine 200 mg/tab']],
  lo:4,hi:12,tox:15,max:20,ssTxt:'起始或調整後約 2–4 週（autoinduction 完成後才是真正穩態）',round:100},
 PHT:{name:'Phenytoin',forms:[['cap','Phenytoin 100 mg/cap'],['iv','Phenytoin 250 mg/5 mL/amp']],
  lo:10,hi:20,tox:20,crit:30,max:40,fLo:1,fHi:2,ssTxt:'非線性動力學，通常需 1–2 週以上（濃度越高越久）',round:100},
 VPA:{name:'Valproate',forms:[['iv','Valproate IV'],['ER','Valproate ER tab'],['EC','Valproate IR tab'],['sol','Valproate oral soln']],
  lo:50,hi:100,tox:150,max:200,fLo:5,fHi:15,ssTxt:'約 2–4 天',round:250},
 PB:{name:'Phenobarbital',forms:[['tab','Phenobarbital 30 mg/tab'],['iv','Phenobarbital 100 mg/amp']],
  lo:20,hi:40,tox:40,crit:60,max:80,ssTxt:'t½ 約 3–5 天，約 2–3 週達穩態',round:15}
};
const VPA_SX={sx1:'嗜睡',sx2:'意識障礙／混亂',sx9:'精神運動遲滯',sx3:'震顫',sx10:'撲動性震顫',sx4:'運動失調',sx5:'肌肉僵直',sx8:'構音障礙',sx11:'跌倒',sx6:'噁心／嘔吐',sx7:'低血壓'};
let active=[];

/* ---------- build panes ---------- */
function paneHTML(k){
 const d=DRUGS[k];const p='d'+k+'_';
 let extra='';
 if(k==='PHT')extra=`<label>是否併用 valproate <span class="unit">必填</span><select id="${p}vpa"><option value="">— 請選擇 —</option><option value="N">否</option><option value="Y">是</option></select></label>`;
 if(k==='VPA')extra=`<label>適應症<select id="${p}ind"><option value="epi">癲癇治療</option><option value="se">癲癇重積狀態</option><option value="ppx">癲癇預防（腦出血／神經外科術後）</option><option value="bp">雙極性疾患（躁期）</option><option value="other">其他</option></select></label>
  <label>本劑量已使用 <span class="unit">天</span><input id="${p}days" type="number" min="0" step="1"></label>`;
 
 const unitTxt='mg';
 return `<div class="pane" id="pane${k}">
 <div class="sub">Dosing</div>
 <div class="grid">
  <label>劑型<select id="${p}form">${d.forms.map(f=>`<option value="${f[0]}">${f[1]}</option>`).join('')}</select></label>
  <label>每次劑量 <span class="unit">${unitTxt}</span><input id="${p}dose" type="number"></label>
  <label>頻次<select id="${p}freq"><option>QD</option><option>BID</option><option selected>Q12H</option><option>TID</option><option>Q8H</option><option>Q6H</option></select></label>
  ${extra}
 </div>
 <div class="sub">Administering &amp; Sampling</div>
 <div class="grid">
  <label>最後一次給藥時間<input id="${p}last" type="datetime-local"></label>
  <label>抽血時間<input id="${p}draw" type="datetime-local"></label>
  <label>是否達到穩定狀態血中濃度<select id="${p}ss"><option value="Y">是</option><option value="N">否</option><option value="U">不確定</option></select></label>
  <label>總濃度 <span class="unit">mcg/mL</span><input id="${p}lvl" type="number" step="0.1"></label>
  ${k==='VPA'?`<label>採檢時機<select id="${p}trough"><option value="y">Trough（下次給藥前 1 小時內）</option><option value="n">非 trough／不確定</option><option value="load">loading dose 後不久</option></select></label>`:''}
 </div>
 ${k==='VPA'?`<div class="sub">目標範圍與臨床表現</div>
 <div class="grid">
  <label>Free VPA 參考範圍<select id="${p}frange">
   <option value="5-15">5–15 mg/L（曾郁茹藥師 2021；Webb 2025）</option>
   <option value="4-12">4–12 mg/L（Sriboonruang 2011；Wallenburg 2017）</option>
   <option value="5-10">5–10 mg/L（Doré 2017 神經毒性切點；Fisch 2021）</option>
   <option value="5-17">5–17 mg/L（Riker 2017；Liu 2023）</option>
   <option value="5-25">5–25 mg/L（UW Medicine；Webb 2025 加護病房／重積）</option></select></label>
  <label>Total VPA 參考範圍<select id="${p}trange"><option value="auto">依適應症自動</option><option value="50-100">50–100 mg/L（癲癇）</option><option value="50-125">50–125 mg/L（躁期）</option></select></label>
  <label>目標 free VPA <span class="unit">mg/L，留空取中點</span><input id="${p}ftarget" type="number" step="0.5"></label>
  <label>實測 free VPA <span class="unit">mg/L，若有外送</span><input id="${p}free" type="number" step="0.1"></label>
 </div>
 <div class="sub" style="font-weight:500">可能毒性表現（近 72 小時）</div>
 <div class="chips" id="${p}sx">${Object.entries(VPA_SX).map(([id,t])=>`<label><input type="checkbox" value="${id}">${t}</label>`).join('')}</div>
 <div class="chips" style="margin-top:6px"><label><input type="checkbox" id="${p}nonadh">懷疑服藥遵從性不佳</label></div>`:''}
 <div class="hint">穩態參考：${d.ssTxt}</div>
</div>`;
}
function renderTabs(){
 const tabs=$('tabs'),panes=$('panes');
 // keep existing panes (preserve values)
 Object.keys(DRUGS).forEach(k=>{
  let el=$('pane'+k);
  if(active.includes(k)&&!el){panes.insertAdjacentHTML('beforeend',paneHTML(k));
   const p='d'+k+'_';
   applyDefaultTimes(k);
   $(p+'freq').addEventListener('change',()=>applyDefaultTimes(k));
   [p+'draw',p+'last'].forEach(id=>$(id).addEventListener('input',e=>{e.target.dataset.touched='1';}));
  }
  if(el)el.style.display=active.includes(k)?'':'none';
 });
 tabs.innerHTML=active.map(k=>`<div class="tab" data-k="${k}">${DRUGS[k].name}</div>`).join('');
 $('nodrug').style.display=active.length?'none':'';
 if(active.length)showTab(active[active.length-1]);
 tabs.querySelectorAll('.tab').forEach(t=>t.onclick=()=>showTab(t.dataset.k));
}
function showTab(k){
 document.querySelectorAll('.tab').forEach(t=>t.classList.toggle('act',t.dataset.k===k));
 document.querySelectorAll('.pane').forEach(p=>p.classList.toggle('act',p.id==='pane'+k));
}
document.querySelectorAll('.drugbtn').forEach(b=>b.onclick=()=>{
 const k=b.dataset.d;
 if(active.includes(k))active=active.filter(x=>x!==k);else active.push(k);
 b.classList.toggle('on',active.includes(k));renderTabs();
});

/* ---------- patient derived ---------- */
function patient(){
 const P={age:num('age'),sex:$('sex').value,ht:num('ht'),wt:num('wt'),icu:$('icu').value,ctrl:$('ctrl').value,
  rrt:$('rrt').value,cp:$('cp').value,alb:num('alb'),bun:num('bun'),scr:num('scr'),alt:num('alt'),tbil:num('tbil'),
  plt:num('plt'),wbc:num('wbc'),na:num('na'),nh:num('nh'),
  comeds:[...document.querySelectorAll('#comeds input:checked')].map(c=>c.value),comedtxt:$('comedtxt').value.trim()};
 if(P.ht&&P.wt){
  const hm=P.ht/100;P.bmi=P.wt/(hm*hm);
  const inch=P.ht/2.54;P.ibw=(P.sex==='M'?50:45.5)+2.3*(inch-60);
  P.abw=P.ibw+0.4*(P.wt-P.ibw);
  P.cgWt=P.bmi>=30?P.abw:(P.wt<P.ibw?P.wt:P.ibw);
 }
 if(P.age&&P.scr&&P.wt){
  const w=P.cgWt||P.wt;let c=(140-P.age)*w/(72*P.scr);if(P.sex==='F')c*=0.85;P.crcl=c;
 }
 P.esrd=(P.rrt==='HD'||P.rrt==='PD'||P.rrt==='CRRT'||(P.crcl!=null&&P.crcl<10));
 P.renal=P.esrd?'esrd':(P.crcl==null?'unk':P.crcl<30?'severe':P.crcl<60?'moderate':'normal');
 P.ped=(P.age!=null&&P.age<18);
 return P;
}
function updDerived(){
 const P=patient();let t=[];
 if(P.bmi)t.push(`BMI ${r1(P.bmi)}；IBW ${r1(P.ibw)} kg`);
 if(P.crcl!=null){const RL={normal:'正常／輕度',moderate:'中度不全',severe:'重度不全',esrd:'ESRD'};
  t.push(`CrCl（Cockcroft-Gault，${P.bmi>=30?'AdjBW':'IBW/TBW 取小'}）≈ ${Math.round(P.crcl)} mL/min（${RL[P.renal]}）`);}
 $('derived').textContent=t.join('　｜　');
}
document.querySelectorAll('#age,#sex,#ht,#wt,#scr,#rrt').forEach(e=>e.addEventListener('input',updDerived));
document.querySelectorAll('#sex,#rrt').forEach(e=>e.addEventListener('change',updDerived));

/* ---------- drug inputs ---------- */
function drugIn(k){
 const p='d'+k+'_';const g=s=>$(p+s);
 const o={form:g('form').value,dose:num(p+'dose'),freq:g('freq').value,ss:g('ss').value,lvl:num(p+'lvl'),
  free:g('free')?num(p+'free'):null,ind:g('ind')?g('ind').value:null,vpa:g('vpa')?g('vpa').value:'',
  days:g('days')?num(p+'days'):null,trough:g('trough')?g('trough').value:null,
  frange:g('frange')?g('frange').value:null,trange:g('trange')?g('trange').value:null,
  ftarget:g('ftarget')?num(p+'ftarget'):null,nonadh:g('nonadh')?g('nonadh').checked:false,
  sx:$(p+'sx')?[...$(p+'sx').querySelectorAll('input:checked')].map(c=>c.value):[],
  last:g('last').value?new Date(g('last').value):null,draw:g('draw').value?new Date(g('draw').value):null};
 o.tau=FREQ[o.freq];o.daily=o.dose!=null?o.dose*24/o.tau:null;
 if(o.last&&o.draw)o.hrs=(o.draw-o.last)/3600000;
 return o;
}
function timing(k,o){
 if(o.hrs==null)return {txt:'未填給藥／抽血時間',en:'sampling time not documented',warn:null};
 if(o.hrs<0)return {txt:'抽血時間早於最後一次給藥，請確認',en:'sampling time precedes last dose (please verify)',warn:'抽血時間早於最後給藥時間，請確認輸入。'};
 const h=r1(o.hrs);
 if(k==='PB')return {txt:`給藥後 ${h} h（t½ 長，取樣時間影響小）`,en:`${h} h post-dose`,warn:null};
 if(o.hrs>=o.tau*0.75&&o.hrs<=o.tau*1.25)return {txt:`給藥後 ${h} h，接近谷濃度`,en:`${h} h post-dose (approximate trough)`,warn:null};
 if(o.hrs>o.tau*1.25)return {txt:`給藥後 ${h} h，超過一個給藥間隔`,en:`${h} h post-dose (beyond dosing interval)`,warn:'抽血距上一劑已超過一個給藥間隔，可能漏給或延遲給藥，濃度可能低估。'};
 return {txt:`給藥後 ${h} h，非谷濃度`,en:`${h} h post-dose (non-trough)`,warn:`非谷濃度（給藥後 ${h} h，間隔 ${o.tau} h），${k==='VPA'||k==='CBZ'?'IR 劑型波動較大，':''}判讀時需考慮可能高估谷值。`};
}

/* ---------- VPA Hermida table ---------- */
const HER=[[4.2,6.5],[4.1,6.8],[4.0,7.3],[3.9,7.9],[3.8,8.5],[3.7,9.1],[3.6,9.8],[3.5,10.5],[3.4,11.3],[3.3,12.1],[3.2,13.0],[3.1,14.0],[3.0,15.0],[2.9,16.2],[2.8,17.4],[2.7,18.7],[2.6,20.1],[2.5,21.6],[2.4,23.2],[2.3,24.9],[2.2,26.8],[2.1,28.9],[2.0,31.0],[1.9,33.3],[1.8,35.8]];
function hermidaAlpha(a){return hermidaDetail(a).alpha;}
function hermidaDetail(a){
 if(a>=4.2)return {alpha:6.5,edge:'high'};
 if(a<=1.8)return {alpha:35.8,edge:'low'};
 for(let i=0;i<HER.length-1;i++){const[a1,f1]=HER[i],[a2,f2]=HER[i+1];
  if(a<=a1&&a>=a2)return {alpha:f2+(f1-f2)*(a-a2)/(a1-a2),a1,f1,a2,f2};}
 return {alpha:6.5,edge:'high'};
}

/* ---------- classification ---------- */
function cls(v,lo,hi,tox,crit){
 if(v==null)return 'na';
 if(crit&&v>=crit)return 'crit';
 if(v>tox)return 'tox';
 if(v>hi)return 'hi';
 if(v<lo)return 'lo';return 'ok';
}
const CLS={na:['b-na','無濃度','no level'],nojudge:['b-na','不做區間判定','not classified against the reference range'],lo:['b-lo','低於治療區間','below the reference range'],ok:['b-ok','治療區間內','within the reference range'],
 hi:['b-hi','高於治療區間','above the reference range'],tox:['b-hi','毒性區間','in the toxic range'],crit:['b-hi','Critical value','at a critical value']};

function bar(v,lo,hi,tox,max,crit){
 const pct=x=>Math.min(100,Math.max(0,x/max*100));
 let z=`<div class="zone" style="left:0;width:${pct(lo)}%;background:#fbe8b8"></div>
 <div class="zone" style="left:${pct(lo)}%;width:${pct(hi)-pct(lo)}%;background:#c8ecd5"></div>`;
 if(tox>hi)z+=`<div class="zone" style="left:${pct(hi)}%;width:${pct(tox)-pct(hi)}%;background:#fde1d6"></div>`;
 z+=`<div class="zone" style="left:${pct(tox)}%;width:${100-pct(tox)}%;background:#f6b8b0"></div>`;
 if(crit&&crit>tox&&crit<max)z+=`<div class="zone" style="left:${pct(crit)}%;width:${100-pct(crit)}%;background:#e3796d"></div>`;
 const ticks=[lo,hi,tox,crit].filter(x=>x!=null).filter((x,i,a)=>a.indexOf(x)===i).map(x=>`<span class="tick" style="left:${pct(x)}%">${x}</span>`).join('');
 const m=v!=null?`<div class="mark" style="left:calc(${pct(v)}% - 1px)" title="${v}"></div>`:'';
 return `<div class="bar">${z}${ticks}${m}</div>`;
}

/* ---------- control-based plan text ---------- */
function planByStatus(st,ctrl,ss){
 if(ss!=='Y')return {zh:'尚未確定達穩態，濃度判讀有限；建議達穩態後再測谷濃度，期間以臨床反應為主。',en:'Steady state not confirmed; interpret with caution and repeat a trough level at steady state.'};
 const c=['prophy','none','poor'].includes(ctrl)?ctrl:'';
 const T={
  lo:{prophy:['預防性使用且濃度偏低：先確認是否仍有預防需求（神經外科術後／TBI 一般建議 7 天內），若已逾期可評估停藥，而非增量。','Prophylactic use with a sub-range level: reassess whether prophylaxis is still indicated (usually limited to 7 days after neurosurgery or TBI) before any dose increase.'],
      none:['近期無癲癇發作，濃度偏低本身不需調整；確認服藥順從性與交互作用即可。','No recent seizures; a low level alone does not require dose escalation. Verify adherence and interactions.'],
      poor:['癲癇控制不佳且濃度偏低，建議增加維持劑量至治療區間。','Poor seizure control with a sub-range level; suggest increasing the maintenance dose toward the target range.'],
      '':['濃度偏低，請依癲癇控制狀況決定是否增量。','Level below range; adjust according to seizure control.']},
  ok:{prophy:['預防性使用且濃度在區間內：重點在評估何時停藥，而非調量。','Prophylactic use with an in-range level: the key question is when to stop prophylaxis rather than dose adjustment.'],
      none:['濃度在治療區間且近期無發作，建議維持目前劑量。','Level within range with no recent seizures; continue current regimen.'],
      poor:['濃度已在治療區間但控制不佳，可在耐受下往區間上限調整，或評估併用／轉換其他 ASM。','Level within range but seizure control remains poor; consider titrating toward the upper range as tolerated, or adding or switching to another antiseizure medication.'],
      '':['濃度在治療區間內。','Level within range.']},
  hi:{prophy:['預防性使用而濃度偏高：預防用藥無須達到區間上限，建議減量並評估是否可停藥。','Prophylactic use with a supra-range level: prophylaxis does not require upper-range levels; reduce the dose and reassess whether it can be stopped.'],
      none:['濃度高於區間：若有不良反應建議減量；若無症狀，可維持並密切觀察。','Level above range: reduce the dose if adverse effects are present; if asymptomatic, may continue with close monitoring.'],
      poor:['濃度高於區間但控制仍不佳，再增量效益有限且毒性風險上升，建議評估併用或轉換其他 ASM。','Level above range with ongoing poor control; further escalation offers limited benefit with higher toxicity risk. Consider an add-on or an alternative antiseizure medication.'],
      '':['濃度高於治療區間，評估不良反應。','Level above range; assess for adverse effects.']}
 };
 const key=st==='tox'||st==='crit'?'tox':st;
 if(key==='tox')return {zh:'濃度落在毒性區間：建議暫停下一劑或減量，評估神經學症狀（嗜睡、眼振、運動失調、意識改變），並於 12–24 小時後追蹤濃度。',en:'Level in the toxic range: hold the next dose or reduce the dose, assess neurologic signs (somnolence, nystagmus, ataxia, altered consciousness), and repeat the level in 12–24 h.'};
 if(!T[key])return {zh:'',en:''};
 const r=T[key][c];return {zh:r[0],en:r[1]};
}


/* ---------- per-drug analysis ---------- */
function analyze(k,P){
 const d=DRUGS[k],o=drugIn(k),tm=timing(k,o);
 const R={k,name:d.name,o,tm,rows:[],warn:[],alert:[],mon:[],calc:[],enA:[],enP:[],enMon:[]};
 if(tm.warn)R.warn.push(tm.warn);
 if(o.ss!=='Y')R.warn.push(`穩定狀態：${o.ss==='N'?'未達':'不確定'}。${d.ssTxt}。`);
 const has=x=>P.comeds.includes(x);
 let interp=o.lvl, st, lo=d.lo, hi=d.hi, tox=d.tox, crit=d.crit, label='Total';

 if(k==='CBZ'){
  st=cls(o.lvl,lo,hi,tox);
  R.rows.push(['治療區間','4–12 mcg/mL（Mayo）'],['毒性區間','> 15 mcg/mL']);
  if(has('azole')||has('macrolide')||has('isoniazid'))R.alert.push('併用 CYP3A4 抑制劑（azole／clarithromycin／isoniazid）會使 carbamazepine 濃度上升，留意毒性。');
  if(has('rifampin'))R.warn.push('Rifampin 誘導代謝，carbamazepine 濃度可能下降。');
  if(active.includes('VPA'))R.note=(R.note||'')+'併用 valproate 會增加 carbamazepine-10,11-epoxide（活性代謝物，常規檢驗不含），總濃度正常仍可能出現毒性症狀。';
  if(active.includes('PHT')||active.includes('PB'))R.warn.push('併用 phenytoin／phenobarbital（酵素誘導）可降低 carbamazepine 濃度。');
  if(P.na!=null&&P.na<135)R.alert.push(`Na ${P.na} mmol/L 偏低：carbamazepine 可致 hyponatremia（SIADH-like），需追蹤。`);
  if(P.wbc!=null&&P.wbc<4)R.alert.push(`WBC ${P.wbc} 偏低：留意 carbamazepine 相關 leukopenia。`);
  R.mon=['CBC（WBC、PLT）：起始後前幾個月定期追蹤','Na：老年人或併用利尿劑者特別注意','肝功能（ALT、T-bil）','皮疹（SJS/TEN 多發生於起始後 8 週內）','神經學毒性：複視、眼振、運動失調、嗜睡','Autoinduction：起始後 2–4 週需重測濃度'];
  R.enMon=['complete blood count, serum sodium, liver function tests','skin rash (Stevens-Johnson syndrome / toxic epidermal necrolysis)','diplopia, ataxia, somnolence','repeat level after autoinduction is complete (2-4 weeks)'];
 }

 if(k==='PHT'){
  const a=P.alb;let used=o.lvl,method='total',conf='';
  const S=0.92;
  if(o.vpa==='')R.warn.push('尚未填寫「是否併用 valproate」，此欄會決定校正公式是否適用。');
  const withVPA=(o.vpa==='Y')||active.includes('VPA');R.pvpa=withVPA;
  R.steps=[];
  const stepH=(n,t,why)=>R.steps.push(`<div class="step-h">步驟 ${n}　${t}</div>`+(why?`<div class="step-why">${why}</div>`:''));
  const fml=t=>R.steps.push(`<div class="formula">${t}</div>`);
  const sub=(X,res)=>`Corrected total = Measured total / (${X} × Albumin + 0.1)\n                = ${o.lvl} / (${X} × ${a} + 0.1)\n                = ${o.lvl} / ${r2(X*a+0.1)}\n                = <b>${r1(res)} mcg/mL</b>`;
  if(o.lvl!=null&&a!=null){
    const f=x=>o.lvl/(x*a+0.1);
    const e20=f(0.2),e25=f(0.25),e275=f(0.275),e29=f(0.29);
    if(withVPA){
      stepH(1,'檢查校正公式適用性','併用 valproate。VPA 競爭並置換 phenytoin 的白蛋白結合位，free fraction 的上升幅度無法由 albumin 單獨推算，Winter-Tozer 類公式均不適用。');
      stepH(2,'不進行校正');
      fml(`Corrected total = 不計算\n實測總濃度　　 = <b>${o.lvl} mcg/mL</b>（低估實際 free 濃度）`);
      R.calc.push(['各係數若強行代入（僅供理解誤差範圍）',`X=0.25：${r1(e25)}；X=0.275：${r1(e275)}；X=0.29：${r1(e29)} mcg/mL`]);
      method='total';conf='併用 VPA，校正值不可靠';
    } else if(P.esrd){
      used=e20;method='corrected (ESRD, X=0.2)';conf='ESRD 最佳係數，n=21 單中心';R.pcoef='revised ESRD Winter-Tozer, X=0.2';
      stepH(1,'選擇校正係數','ESRD／透析，且 albumin '+a+' g/dL。Soriano 2017 推導之最佳係數為 0.201 ± 0.064，與原始 Winter-Tozer 相同，故採 X = 0.2。舊 ESRD 式（X = 0.1）平均誤差 −74.6%、67% 樣本誤差超過 50%，已不建議使用。');
      stepH(2,'代入數值');fml(sub(0.2,e20));
      stepH(3,'推估 free phenytoin','ESRD 病人平均 free fraction 約 16.9%（Soriano 2017）。');
      fml(`Estimated free = Corrected total × 10%\n               = ${r1(e20)} × 0.1\n               = <b>${r2(e20*0.1)} mcg/mL</b>　（參考區間 1–2 mcg/mL）`);
      R.calc.push(['參考：舊 ESRD 式（X=0.1）',`${r1(f(0.1))} mcg/mL（不建議使用）`]);
    } else if(a<3.5){
      if(P.renal==='severe'){
        method='total';conf='低 albumin 合併重度腎功能不全（CrCl 10–29），不提供校正值';R.pnocorr=true;
        stepH(1,'選擇校正係數','Albumin '+a+' g/dL（< 3.5）合併重度腎功能不全（CrCl 10–29）。Montgomery 2019 於此族群測試 0.15／0.20／0.25／0.30 四個係數，P20 均未超過 45%，無可採用之係數。');
        stepH(2,'不進行校正','以任一係數代入所得之值，誤差可能超過實測值的 20% 以上，據此調量有使 free 濃度過高之虞。');
        fml(`Corrected total = 不計算\n實測總濃度　　 = <b>${o.lvl} mcg/mL</b>（僅供搭配臨床表現判讀）`);
        R.calc.push(['各係數若強行代入（僅供理解誤差範圍）',`X=0.2：${r1(e20)}；X=0.25：${r1(e25)}；X=0.29：${r1(e29)} mcg/mL`]);
      } else if(P.renal==='moderate'){
        used=e25;method='corrected (X=0.25)';conf='低 albumin 合併中度腎功能不全，P20 約 67%';R.pcoef='X=0.25, Anderson';R.plowconf=true;
        stepH(1,'選擇校正係數','Albumin '+a+' g/dL（< 3.5）合併中度腎功能不全（CrCl 30–59）。Montgomery 2019 於此族群以 Anderson 係數 0.25 表現最佳，P20 約 67%。');
        stepH(2,'代入數值');fml(sub(0.25,e25));
        stepH(3,'推估 free phenytoin');
        fml(`Estimated free = Corrected total × 10%\n               = ${r1(e25)} × 0.1\n               = <b>${r2(e25*0.1)} mcg/mL</b>　（參考區間 1–2 mcg/mL）`);
        R.calc.push(['其他係數之結果（誤差範圍參考）',`X=0.275：${r1(e275)}；X=0.29：${r1(e29)} mcg/mL`]);
      } else {
        used=e275;method='corrected (X=0.275)';conf='腎功能正常／輕度不全，P20 約 82–86%';R.pcoef='X=0.275';
        stepH(1,'選擇校正係數','Albumin '+a+' g/dL（< 3.5），腎功能正常或輕度不全（CrCl ≥ 60）。Cheng 2016 於 133 位病人推導之係數為 0.275，總體偏差最小；Montgomery 2019 於同族群以 Anderson（0.25）之 P20 達 82–86%。兩者接近，本頁採 0.275。');
        stepH(2,'代入數值');fml(sub(0.275,e275));
        stepH(3,'推估 free phenytoin');
        fml(`Estimated free = Corrected total × 10%\n               = ${r1(e275)} × 0.1\n               = <b>${r2(e275*0.1)} mcg/mL</b>　（參考區間 1–2 mcg/mL）`);
        R.calc.push(['其他係數之結果（誤差範圍參考）',`X=0.25（Anderson）：${r1(e25)}；X=0.29（Kane，NICU）：${r1(e29)}；X=0.2（原始 Winter-Tozer，會高估）：${r1(e20)} mcg/mL`]);
      }
      if(P.icu==='Y'&&P.age!=null&&P.bun!=null){
        const b=1.69+0.139*o.lvl-0.008*P.age-0.424*a+0.010*P.bun+0.288;
        stepH('＋','ICU 對照：Barra 2020 多變項式','ICU 病人以 Winter-Tozer 類公式誤差較大，此式另納入年齡、BUN 與 ICU 狀態，供對照。');
        fml(`Free = 1.69 + 0.139×Total − 0.008×Age − 0.424×Albumin + 0.010×BUN + 0.288×(ICU)\n     = 1.69 + 0.139×${o.lvl} − 0.008×${P.age} − 0.424×${a} + 0.010×${P.bun} + 0.288\n     = <b>${r2(b)} mcg/mL</b>　（相當於校正總濃度 ${r1(b*10)} mcg/mL）`);
      }
    } else {
      stepH(1,'檢查是否需要校正','Albumin '+a+' g/dL（≥ 3.5）。Montgomery 2019：albumin 正常時 free fraction 未改變，不需校正。');
      fml(`判讀值 = 實測總濃度 = <b>${o.lvl} mcg/mL</b>　（治療區間 10–20 mcg/mL）`);
      conf='albumin 正常，無須校正';
    }

  }
  R.rows.push(['治療區間','Total 10–20 mcg/mL（對應 free 1–2）'],['毒性區間','> 20 眼振；> 30 運動失調；> 40 意識改變'],['Critical value','Total ≥ 30 mcg/mL'],
    ['鹽類因子 S','0.92（phenytoin sodium）']);
  const RL={normal:'正常／輕度（CrCl ≥60）',moderate:'中度（CrCl 30–59）',severe:'重度（CrCl 10–29）',esrd:'ESRD／透析',unk:'未知（Scr 或年齡未填）'};
  R.rows.push(['腎功能分級',RL[P.renal]]);
  R.rows.push(['劑型轉換','院內膠囊與注射液均為鈉鹽（S=0.92）。若與游離酸型（錠劑、懸浮液）互換，含量相差約 8%，須調整劑量並追蹤濃度']);
  if(conf)R.rows.push(['校正值信心',conf]);
  interp=used;label=method==='total'?'Total':'Corrected total';st=cls(used,d.lo,d.hi,d.tox,d.crit);
  if((R.pnocorr||withVPA)&&(st==='lo'||st==='ok')){
   st='nojudge';
   R.noJudge=withVPA
    ?'併用 valproate 時蛋白結合被置換，總濃度無法反映 free 濃度，因此不做治療區間判定。請依臨床表現（癲癇控制、眼振、運動失調、嗜睡）調整，必要時外送 free phenytoin。'
    :'低 albumin 合併重度腎功能不全時無可信的校正值，總濃度無法對應治療區間，因此不做區間判定。請依臨床表現（癲癇控制、眼振、運動失調、嗜睡）調整，必要時外送 free phenytoin。';
   R.noJudgeEn=withVPA
    ?'No therapeutic range classification is reported, because concomitant valproate displaces protein binding and the total level does not reflect the free concentration. Adjust according to clinical findings, and consider a send-out free phenytoin level.'
    :'No therapeutic range classification is reported, because no reliable correction is available for hypoalbuminemia with severe kidney dysfunction. Adjust according to clinical findings, and consider a send-out free phenytoin level.';
  }
  if(withVPA)R.alert.push('併用 valproate：VPA 置換蛋白結合並抑制代謝，校正公式均不適用。總濃度會低估實際 free 濃度，請以臨床表現判讀，必要時外送 free phenytoin。');
  if(P.esrd)R.warn.push('ESRD／透析：蛋白結合下降（Soriano 平均 free fraction 16.9%）。校正式僅 21 人單中心資料，請併同臨床表現判讀。');
  if(R.pnocorr)R.alert.push('低 albumin 合併重度腎功能不全（CrCl 10–29）：此族群沒有任何經驗證的校正係數，準確度均不足 45%，因此本試算工具不提供校正值。請以實測總濃度搭配臨床表現判讀，必要時外送 free phenytoin。');
  else if(a!=null&&a<3.5&&P.renal==='moderate')R.alert.push('低 albumin 合併中度腎功能不全：校正值準確度約 67%，僅供分類參考，不可直接作為調量目標。');
  if(P.icu==='Y')R.note=(R.note||'')+'ICU 病人以 Winter-Tozer 類公式估算誤差較大（Barra 2020、Cheng 2016）。';
  if(has('feeding'))R.warn.push('連續管灌會降低 phenytoin 口服吸收：建議給藥前後各暫停管灌 1–2 小時，並追蹤濃度。');
  if(has('azole')||has('isoniazid'))R.alert.push('Azole／isoniazid 抑制 CYP2C9/2C19，phenytoin 濃度可能上升。');
  if(has('rifampin'))R.warn.push('Rifampin 誘導代謝，phenytoin 濃度可能下降。');
  if(has('warfarin'))R.warn.push('與 warfarin 交互作用複雜（早期 INR 上升、長期下降），追蹤 INR。');
  const Km=4;
  if(R.pnocorr||withVPA){
   R.calc.push(['劑量試算','不提供。'+(withVPA?'併用 valproate 時總濃度無法反映 free 濃度':'低 albumin 合併重度腎功能不全時無可信的校正值')+'，以此推算目標劑量可能導致 free 濃度過高']);
  }
  if(o.ss==='Y'&&o.daily&&used!=null&&used>1&&!withVPA&&!R.pnocorr){
   const C=used,Ds=o.daily*S,Vmax=Ds*(Km+C)/C;
   if(R.steps){
    stepH(R.steps.filter(x=>/step-h/.test(x)).length+1,'劑量試算（Michaelis-Menten）','phenytoin 屬飽和型代謝，劑量與濃度非線性。以單點濃度回推 Vmax，Km 假設為 4 mg/L。');
    fml(`Daily dose (as phenytoin) = ${o.daily} × S = ${o.daily} × ${S} = ${r1(Ds)} mg/day\n\nVmax = Dose × (Km + Css) / Css\n     = ${r1(Ds)} × (4 + ${r1(C)}) / ${r1(C)}\n     = <b>${Math.round(Vmax)} mg/day</b>${P.wt?'　（'+r1(Vmax/P.wt)+' mg/kg/day）':''}`);
    fml([12,15,18].map(T=>{const nd=Vmax*T/(Km+T)/S;
      return `目標 ${T} mcg/mL：  ${Math.round(Vmax)} × ${T} / (4 + ${T}) / ${S} = ${Math.round(nd)} mg/day\n              → 可行處方：${phtRegimen(nd)}`;}).join('\n\n'));
   }
   R.mmNote='單點 MM 估算假設 Km = 4 mg/L，個體差異大（Km 1–15）。院內僅有 100 mg 膠囊，建議每次調整 100 mg/day；需要 50 mg/day 的中間劑量時可採隔日交替（例如 300／400 mg 交替）。調整後 1–2 週重測。';
  }
  if(st==='lo'&&used!=null&&P.wt&&!withVPA&&!R.pnocorr){
   let vdW=P.wt;if(P.bmi>=30&&P.ibw)vdW=P.ibw+1.33*(P.wt-P.ibw);
   const ld=0.7*vdW*(15-used)/S;
   if(ld>0){const mgkg=ld/P.wt;
    R.calc.push(['補充 loading dose（目標 15）',`≈ ${Math.round(ld)} mg（Vd 0.7 L/kg，S=${S}${P.bmi>=30?'；肥胖以 IBW+1.33×(TBW−IBW)':''}）＝ ${r1(mgkg)} mg/kg`]);
    R.calc.push(['仿單 loading dose 對照','連續癲癇狀態成人 10–15 mg/kg（兒童 15–20 mg/kg）；本頁為「補充」劑量，用於已在使用而濃度偏低者。Vd 取 0.7 L/kg（臨床慣用值），仿單載為 0.6 L/kg，以 0.6 計算約為上值的 86%']);
    if(mgkg>15)R.warn.push(`試算之補充 loading dose 達 ${r1(mgkg)} mg/kg，已超過仿單單次 loading dose 上限（成人 10–15 mg/kg），建議分次給予並於每次後追蹤濃度。`);}
  }
  R.mon=['Total phenytoin（院內無法測 free，低 albumin、ESRD、併用 VPA 時校正值僅供參考）','神經學：眼振、運動失調、構音障礙、嗜睡','Albumin：每次測濃度時同步抽','肝功能、CBC、皮疹','長期：牙齦增生、骨質（vitamin D）、folate'];
  R.enMon=['total phenytoin level with a concurrent serum albumin','nystagmus, ataxia, dysarthria, somnolence','liver function tests, complete blood count, skin rash'];
  if(o.form==='iv'){
   R.mon.splice(3,0,'IV 速率：成人 ≤ 50 mg/min；新生兒及兒童 ≤ 1–3 mg/kg/min，給藥期間全程監測 ECG 與血壓',
    '稀釋與輸注：以 50–100 mL N/S 稀釋至 ≤ 10 mg/mL，配置後立即給藥並於 1 小時內輸注完畢，使用 0.22–0.50 µm in-line filter，不可冷藏',
    '給藥前後以 N/S 沖洗同一條導管；強鹼性，禁止皮下、肌肉、血管周邊或動脈注射',
    '注射部位：外漏可致軟組織壞死（purple glove syndrome）');
   R.enMon.splice(2,0,'continuous electrocardiogram and blood pressure during the intravenous infusion','infusion site for extravasation');
   R.alert.push('IV phenytoin 禁忌：竇性心律徐緩、竇房傳導阻斷、第二或第三度房室傳導阻斷、Adams-Stokes 症候群。給藥前確認心律。');
   if(P.age!=null&&P.age>=65)R.warn.push('老年病人靜脈注射 phenytoin 的心臟毒性風險較高（仿單列為心搏停止、呼吸停止之高風險族群），建議採較慢速率。');
  }
 }

 if(k==='VPA'){
  const FREQN={QD:1,BID:2,Q12H:2,TID:3,Q8H:3,Q6H:4};
  const E=(typeof VPAEngine!=='undefined')?VPAEngine.evaluate({
    age:P.age,sex:P.sex,ht:P.ht,wt:P.wt,ward:P.icu==='Y'?'icu':'ward',
    ind:o.ind||'epi',liver:P.cp||'none',esrd:P.esrd,
    form:({iv:'iv',sol:'sol',ER:'chrono',EC:'tab'})[o.form]||'iv',
    dose:o.dose,freq:FREQN[o.freq]||2,days:o.days,trough:o.trough||'y',
    doseAt:o.last,drawAt:o.draw,
    tvpa:o.lvl,alb:P.alb,bun:P.bun,scr:P.scr,tbil:P.tbil,alt:P.alt,plt:P.plt,nh3:P.nh,
    frange:o.frange||'5-15',trange:o.trange||'auto',ftarget:o.ftarget,
    sx:o.sx||[],nonadh:o.nonadh,szb:P.ctrl==='poor',
    carb:has('carbapenem'),asa:has('asa'),asahi:has('asahi'),propofol:has('propofol'),
    nsaid:has('nsaid'),pht:active.includes('PHT'),
    inducer:has('rifampin')||active.includes('CBZ')||active.includes('PB'),
    inducerNew:has('inducerNew'),tpm:has('topiramate'),ltg:has('lamotrigine'),
    wfn:has('warfarin'),oc:has('estrogen'),pbd:has('pbd')
  }):null;
  R.engine=E;
  if(!E){R.alert.push('free VPA 估算引擎未載入，本分頁僅顯示實測總濃度。');st=cls(o.lvl,50,100,150);}
  else{
   const r=E.r,prim=r.prim;
   lo=r.flo;hi=r.fhi;tox=Math.max(r.fhi*1.7,28);
   R.rows.push(['適應症',({epi:'癲癇治療',se:'癲癇重積狀態',ppx:'癲癇預防',bp:'雙極性疾患（躁期）',other:'其他'})[o.ind||'epi']],
     ['Total VPA 參考範圍',`${r.tlo}–${r.thi} mg/L`],['Free VPA 參考範圍',`${r.flo}–${r.fhi} mg/L`],
     ['院內檢驗','無法測 free VPA，以下為公式估算值']);
   if(o.free!=null){interp=o.free;label='Free (measured)';st=cls(o.free,r.flo,r.fhi,tox);
     R.rows.push(['判讀依據','實測 free VPA（優先於公式估算）']);}
   else if(prim&&prim.v!=null){interp=prim.v;label='Free (estimated)';st=cls(prim.v,r.flo,r.fhi,tox);
     R.rows.push(['採用公式',prim.n],['選用理由',r.primShort]);}
   else{interp=o.lvl;label='Total';st=cls(o.lvl,r.tlo,r.thi,150);}

   /* 濃度方塊 */
   const cls2=(v,a,b)=>v==null||!isFinite(v)?'na':v<a?'lo':v>b?'hi':'ok';
   const CT={lo:'低於範圍',ok:'範圍內',hi:'高於範圍',na:'—'};
   const LV=[['Total VPA',o.lvl,'mg/L',cls2(o.lvl,r.tlo,r.thi),`參考 ${r.tlo}–${r.thi}`],
     [prim?`估計 free VPA（${prim.ne}）`:'估計 free VPA',prim?prim.v:null,'mg/L',prim?cls2(prim.v,r.flo,r.fhi):'na',`參考 ${r.flo}–${r.fhi}`],
     ['估計 free fraction',(o.lvl&&prim)?prim.v/o.lvl*100:null,'%','na','正常約 5–10%'],
     ['Normalized total',r.cn,'mg/L',cls2(r.cn,r.tlo,r.thi),'albumin 4.2 時的等效 total']];
   R.lvHtml='<div class="lvgrid">'+LV.map(x=>`<div class="lvbox ${x[3]}"><div class="k">${x[0]}</div><div class="v">${x[1]==null||!isFinite(x[1])?'—':r1(x[1])} <span style="font-size:11px;font-weight:400">${x[2]}</span></div><div class="t">${x[3]==='na'?'':CT[x[3]]+'　'}<span style="color:var(--mut)">${x[4]}</span></div></div>`).join('')+'</div>';

   /* 各公式表 */
   if(r.eq.length)R.eqHtml='<table class="eqtbl"><thead><tr><th>公式</th><th>輸入變數</th><th>預測值 mg/L</th><th>本次適用</th></tr></thead><tbody>'+
     r.eq.map(e=>`<tr class="${prim&&e.k===prim.k?'used':''}"><td>${e.n}</td><td>${e.in}</td><td>${r1(e.v)}</td><td>${e.ok?'是':'否'}</td></tr>`).join('')+
     `</tbody></table><div class="hint">藍底為本次採用。適用模型估計範圍 ${r1(r.emin)}–${r1(r.emax)} mg/L。各式於外部驗證多以低估為主，誤差約 ±13–15 mg/L。</div>`;

   /* 毒性閾值對照 */
   const TOXT=[[8.7,'高血氨','Itoh 2012（日本）'],[8.9,'高血氨','曾郁茹藥師 2020（台灣）'],[10,'神經症狀','Doré 2017（加拿大）'],
     [14.7,'血小板低下','曾郁茹藥師 2020（台灣）'],[19.1,'肝毒性（ALT > 3 倍）','曾郁茹藥師 2020（台灣）'],
     [28,'加護病房血小板低下／肝毒性','Webb 2025（美國）'],[30,'神經毒性上限','Cramer 1986（美國）']];
   R.toxHtml='<table class="eqtbl"><thead><tr><th>Free 閾值 mg/L</th><th>相關不良反應</th><th>研究</th><th>採用值</th><th>最高估計</th></tr></thead><tbody>'+
     TOXT.map(t=>`<tr><td>${t[0]}</td><td>${t[1]}</td><td>${t[2]}</td><td>${prim&&prim.v>=t[0]?'已超過':'未超過'}</td><td>${r.emax!=null&&r.emax>=t[0]?'已超過':'未超過'}</td></tr>`).join('')+
     '</tbody></table><div class="hint">閾值來自小型觀察性研究，多數未經外部驗證且結論不一致（Lin 2022 系統性回顧），僅作風險分層參考。</div>';

   /* 推導步驟 */
   R.steps=[];
   const sH=(n,t,why)=>R.steps.push(`<div class="step-h">步驟 ${n}　${t}</div>`+(why?`<div class="step-why">${why}</div>`:''));
   const fV=t=>R.steps.push(`<div class="formula">${t}</div>`);
   sH(1,'逐條公式代入','院內無法測 free VPA。以下五條公式各有不同的推導族群與適用條件。');
   fV(r.eq.map(e=>`${e.n}（${e.in}）\n  → ${r1(e.v)} mg/L${e.ok?'':'　（本次不適用）'}`).join('\n\n')||'未填入總濃度或 albumin');
   sH(2,'選擇採用的估計值',r.primWhy||'');
   if(prim)fV(`採用：${prim.n}\n估計 free VPA = <b>${r1(prim.v)} mg/L</b>　（參考區間 ${r.flo}–${r.fhi} mg/L）\n適用模型估計範圍 = ${r1(r.emin)} – ${r1(r.emax)} mg/L`);
   if(r.al&&o.lvl!=null){sH(3,'換算為 albumin 正常時的等效總濃度','把 free 還原成 albumin 4.2 g/dL（α = 6.5%）時對應的總濃度，便於與 total 區間對照。');
     fV(`Normalized total = Total × α / 6.5\n                 = ${o.lvl} × ${r1(r.al.v)} / 6.5\n                 = <b>${r1(r.cn)} mg/L</b>　（對照區間 ${r.tlo}–${r.thi} mg/L）`);}
   if(E.rec){const q=E.rec;
     sH(r.al&&o.lvl!=null?4:3,'劑量建議',q.note||'');
     fV(q.action==='維持'||q.action==='不調整'
       ? `建議：${q.action}目前劑量${o.dose!=null?`（${o.dose} mg ${o.freq}，每日 ${Math.round(o.dose*24/o.tau)} mg）`:''}`
       : `目前：${o.dose} mg ${o.freq} = ${Math.round(o.dose*24/o.tau)} mg/day\n建議：${q.action} → <b>${q.newPer} mg ${o.freq}</b>（每日 ${q.newDaily} mg，約為原劑量的 ${Math.round(q.ratio*100)}%）`);}

   /* 警示：沿用引擎判讀 */
   (E.flags||[]).forEach(f=>{if(f.lv==='ok')return;
     const line=`<b>${f.t}</b>：${f.b}`;
     if(f.lv==='bad')R.alert.push(line);else if(f.lv==='warn')R.warn.push(line);else R.note=(R.note||'')+line+' ';});
   R.fvpaSoap=E.soap;
  }
  R.mon=['Albumin：每次測 VPA 濃度時同步抽，公式全部依賴它','肝功能（ALT、T-bil）','PLT／CBC','Ammonia（意識改變時即測，院內單位 µg/dL）','胰臟炎症狀（必要時 lipase）','體重、震顫'];
  R.enMon=['estimated free valproate together with serum albumin','liver function tests, platelet count','serum ammonia if mental status changes','symptoms of pancreatitis'];
  R.vpa=R.engine?{estFree:R.engine.r.prim?R.engine.r.prim.v:null,cn:R.engine.r.cn,alpha:R.engine.r.al?R.engine.r.al.v:null,eng:R.engine}:null;
 }

 if(k==='PB'){
  if(P.ped){lo=15;hi=30;}
  st=cls(o.lvl,lo,hi,40,60);
  R.rows.push(['治療區間',`${P.ped?'兒童（<18 歲）15–30':'成人 20–40'} mcg/mL（依共用基本資料的年齡自動判定${P.age==null?'；年齡未填，暫以成人區間':''}）`],['毒性區間','> 40 mcg/mL（嗜睡、運動失調）'],['Critical value','≥ 60 mcg/mL（Mayo；呼吸抑制、低血壓）']);
  if(P.wt&&o.lvl!=null&&o.lvl<lo){const ld=0.7*P.wt*((lo+hi)/2-o.lvl);if(ld>0)R.calc.push([`補充 loading dose（目標 ${(lo+hi)/2}）`,`≈ ${Math.round(ld)} mg（Vd 0.7 L/kg；量大時可分次給予）`]);}
  if(active.includes('VPA'))R.warn.push('併用 valproate 抑制 PB 代謝，PB 濃度可能上升。');
  if(P.cp==='B'||P.cp==='C')R.warn.push('肝功能不佳：PB 清除下降。');
  if(P.crcl!=null&&P.crcl<30)R.warn.push('CrCl < 30：約 25% 以原型經腎排除，蓄積風險增加。');
  R.mon=['意識程度、呼吸（尤其併用 benzodiazepine 或 IV loading 時）','CBC、肝功能','長期：骨質（vitamin D）、認知行為'];
  R.enMon=['level of consciousness and respiratory status','complete blood count, liver function tests'];
  if(o.form==='iv'){R.mon.splice(1,0,'血壓（IV 給藥）');R.enMon.splice(1,0,'blood pressure during intravenous administration');}
 }

 if(k==='CBZ'||k==='VPA'||k==='PB'){
  // linear proportional dose projection
  if(o.ss==='Y'&&o.daily&&interp!=null&&interp>0){
   const tg=[lo,(lo+hi)/2,hi];
   if(R.engine){/* VPA 已由引擎給劑量建議，不再重複線性試算 */}
   else if(R.steps){
    const n=R.steps.filter(x=>/step-h/.test(x)).length+1;
    R.steps.push(`<div class="step-h">步驟 ${n}　劑量試算（線性比例）</div><div class="step-why">假設濃度與劑量成正比，由目前劑量與濃度推算達目標濃度所需的每日劑量。</div>`);
    R.steps.push('<div class="formula">'+tg.map(T=>{const nd=o.daily*T/interp;
      return `目標 ${r1(T)} mcg/mL（${label}）：\n  新劑量 = ${o.daily} × ${r1(T)} / ${r1(interp)} = ${Math.round(nd)} mg/day → 約 <b>${roundTo(nd,d.round)} mg/day</b>`;}).join('\n\n')+'</div>');
   } else tg.forEach(T=>{const nd=o.daily*T/interp;R.calc.push([`目標 ${r1(T)} mcg/mL（${label}）之每日劑量`,`≈ ${Math.round(nd)} mg/day → 約 ${roundTo(nd,d.round)} mg/day`]);});
   R.linNote=k==='CBZ'?'線性比例估算；carbamazepine 有 autoinduction，劑量增加後清除可能上升，實際濃度常低於預估。':k==='VPA'?'線性比例估算；VPA 蛋白結合呈飽和，增量時 total 濃度上升幅度小於比例，free 濃度上升幅度大於比例。':'線性比例估算；PB t½ 長，調整後約 2–3 週重測。';
  }
 }
 R.st=st||'na';R.interp=interp;R.label=label;R.lo=lo;R.hi=hi;R.tox=tox;R.crit=crit;R.max=/Free/.test(label)?Math.max(tox*1.4,(interp||0)*1.1):Math.max(d.max,(interp||0)*1.1);
 R.plan=R.noJudge?{zh:R.noJudge,en:R.noJudgeEn}:planByStatus(R.st,P.ctrl,o.ss);
 return R;
}

/* ---------- render ---------- */
function renderRes(R){
 const o=R.o,c=CLS[R.st];
 const reg=o.dose!=null?`${o.dose} mg ${o.freq}（每日 ${Math.round(o.daily)} mg）`:'未填';
 const form=(DRUGS[R.k].forms.find(f=>f[0]===o.form)||DRUGS[R.k].forms[0])[1];
 let h=`<div class="res"><h3>${R.name}<span class="badge ${c[0]}">${R.label}：${R.interp!=null?r1(R.interp):'—'} ${UNIT[R.k]}｜${c[1]}${R.stNote||''}</span></h3>`;
 h+=bar(R.interp,R.lo,R.hi,R.tox,R.max,R.crit);
 if(R.noJudge)h+='<div class="hint" style="margin-top:-10px;margin-bottom:8px">色帶僅標示實測總濃度的位置，低 albumin 下不代表 free 濃度。</div>';
 h+=`<table class="kv"><tr><td>處方</td><td>${form}；${reg}</td></tr><tr><td>抽血</td><td>${R.tm.txt}</td></tr>`;
 h+=`<tr><td>實測總濃度</td><td>${o.lvl!=null?o.lvl+' '+UNIT[R.k]:'—'}</td></tr>`;
 R.rows.forEach(x=>h+=`<tr><td>${x[0]}</td><td>${x[1]}</td></tr>`);
 h+='</table>';
 R.alert.forEach(x=>h+=`<div class="alert">${x}</div>`);
 R.warn.forEach(x=>h+=`<div class="warn">${x}</div>`);
 if(R.note)h+=`<div class="note">${R.note}</div>`;
 if(R.mmNote)h+=`<div class="note">${R.mmNote}</div>`;
 if(R.linNote)h+=`<div class="note">${R.linNote}</div>`;
 if(R.plan.zh)h+=`<div class="note"><b>建議：</b>${R.plan.zh}</div>`;
 if(R.lvHtml)h+=R.lvHtml;
 if(R.eqHtml)h+=`<details class="calcbox" open><summary>各預測公式</summary>${R.eqHtml}</details>`;
 if(R.toxHtml)h+=`<details class="calcbox"><summary>毒性閾值對照（估計 free VPA）</summary>${R.toxHtml}</details>`;
 if(R.fvpaSoap)h+=`<details class="calcbox"><summary>完整 fVPA SOAP（與 fVPA 計算器相同格式）</summary><textarea readonly style="width:100%;min-height:260px;font-family:Consolas,monospace;font-size:12.5px">${R.fvpaSoap.replace(/</g,'&lt;')}</textarea></details>`;
 if((R.steps&&R.steps.length)||R.calc.length)h+=`<details class="calcbox"><summary>計算過程</summary>${R.steps?R.steps.join(''):''}${R.calc.length?`<table class="kv">${R.calc.map(x=>`<tr><td>${x[0]}</td><td>${x[1]}</td></tr>`).join('')}</table>`:''}</details>`;
 h+=`<div class="sub">監測建議</div><ul class="mon">${R.mon.map(x=>`<li>${x}</li>`).join('')}</ul></div>`;
 return h;
}

/* ---------- SOAP ---------- */
function soap(P,Rs){
 const HR='――――――';
 const sx=P.sex==='M'?'Male':'Female';
 const ctrl=P.ctrl==='prophy'?'antiseizure medication used for seizure prophylaxis':P.ctrl==='none'?'no recent seizures':P.ctrl==='poor'?'poor seizure control':'seizure control status not documented';
 const COMED={carbapenem:'carbapenem',azole:'azole antifungal',macrolide:'clarithromycin or erythromycin',isoniazid:'isoniazid',
  rifampin:'rifampin',topiramate:'topiramate',warfarin:'warfarin',feeding:'continuous enteral feeding',estrogen:'oral contraceptive or estrogen'};
 const freqTxt=f=>f;
 let s='< Subjective >\n'+HR+'\n';
 s+=`Age: ${P.age!=null?P.age+' years':'not documented'}\n`;
 s+=`Sex: ${sx}\n`;
 s+=`Care setting: ${P.icu==='Y'?'Intensive care unit':'General ward'}\n`;
 s+=`Seizure control: ${ctrl}\n`;
 s+='Current antiseizure medications:\n';
 Rs.forEach(R=>{const o=R.o;const f=(DRUGS[R.k].forms.find(x=>x[0]===o.form)||DRUGS[R.k].forms[0])[1];
  s+=`  - ${f}, ${o.dose!=null?o.dose+' mg':'dose not documented'} ${freqTxt(o.freq)}\n`;});
 const cm=[...P.comeds.map(c=>COMED[c]||c)];if(P.comedtxt)cm.push(P.comedtxt);
 if(cm.length)s+=`Concomitant medications: ${cm.join(', ')}\n`;

 s+='\n< Objective >\n'+HR+'\n';
 if(P.ht!=null)s+=`Height: ${P.ht} cm\n`;
 if(P.wt!=null)s+=`Body weight: ${P.wt} kg\n`;
 if(P.bmi!=null)s+=`Body mass index: ${r1(P.bmi)} kg/m2\n`;
 if(P.ibw!=null)s+=`Ideal body weight: ${r1(P.ibw)} kg\n`;
 if(P.alb!=null)s+=`Serum albumin: ${P.alb} g/dL\n`;
 if(P.bun!=null)s+=`Blood urea nitrogen: ${P.bun} mg/dL\n`;
 if(P.scr!=null)s+=`Serum creatinine: ${P.scr} mg/dL\n`;
 if(P.crcl!=null)s+=`Creatinine clearance (Cockcroft-Gault): ${Math.round(P.crcl)} mL/min\n`;
 if(P.rrt!=='none')s+=`Renal replacement therapy: ${P.rrt==='HD'?'Hemodialysis':P.rrt==='PD'?'Peritoneal dialysis':'Continuous renal replacement therapy'}\n`;
 if(P.alt!=null)s+=`Alanine aminotransferase: ${P.alt} U/L\n`;
 if(P.tbil!=null)s+=`Total bilirubin: ${P.tbil} mg/dL\n`;
 if(P.cp)s+=`Child-Pugh class: ${P.cp}\n`;
 if(P.plt!=null)s+=`Platelet count: ${P.plt} x10^3/mcL\n`;
 if(P.wbc!=null)s+=`White blood cell count: ${P.wbc} x10^3/mcL\n`;
 if(P.na!=null)s+=`Serum sodium: ${P.na} mmol/L\n`;
 if(P.nh!=null)s+=`Serum ammonia: ${P.nh} mcg/dL (reference 31-123 mcg/dL)\n`;
 s+='Drug levels:\n';
 Rs.forEach(R=>{const o=R.o;
  s+=`  - ${R.name}: ${o.lvl!=null?o.lvl+' '+UNIT[R.k]:'not available'}`;
  if(o.free!=null)s+=`, measured free level ${o.free} ${UNIT[R.k]}`;
  s+=` (${R.tm.en}; steady state ${o.ss==='Y'?'reached':o.ss==='N'?'not reached':'uncertain'})\n`;});

 s+='\n< Assessment >\n'+HR+'\n';
 Rs.forEach((R,i)=>{const o=R.o;let t=`${i+1}. ${R.name}: `;
  if(R.k==='PHT'&&R.pcoef)t+=`albumin-corrected total level approximately ${r1(R.interp)} mcg/mL (${R.pcoef}), estimated free level approximately ${r2(R.interp*0.1)} mcg/mL, `;
  else if(R.k==='VPA'&&R.engine&&R.engine.r.prim&&o.free==null){const er=R.engine.r;
   t+=`estimated free valproate approximately ${r1(er.prim.v)} mg/L by the ${er.prim.ne} equation (applicable models ${r1(er.emin)}-${r1(er.emax)} mg/L; albumin-normalized total approximately ${r1(er.cn)} mg/L), `;}
  else t+=`${R.label==='Total'?'total level':R.label.toLowerCase()} ${R.interp!=null?r1(R.interp)+' '+UNIT[R.k]:'not available'}, `;
  const U=UNIT[R.k];
  t+=R.st==='nojudge'?`not classified against the reference range of ${R.lo}-${R.hi} ${U}.`:`${CLS[R.st][2]} (${R.lo}-${R.hi} ${U}).`;
  if(o.ss!=='Y')t+=' Steady state is not confirmed, so the level should be interpreted with caution.';
  if(R.tm.warn&&R.k!=='PB')t+=` Sampling note: ${R.tm.en}.`;
  if(R.k==='PHT'&&R.pvpa)t+=' Concomitant valproate displaces protein binding, so albumin-based correction is unreliable. A free phenytoin level is not measured in this hospital.';
  if(R.k==='PHT'&&R.pnocorr)t+=' Hypoalbuminemia with severe kidney dysfunction (creatinine clearance 10-29 mL/min): no validated correction equation exists for this group, so no corrected value is reported. The measured total level should be interpreted together with clinical findings.';
  else if(R.k==='PHT'&&R.plowconf)t+=' Hypoalbuminemia with moderate kidney dysfunction limits the accuracy of the correction, so the corrected value serves for classification only.';
  if(R.k==='VPA'&&R.engine&&R.engine.r.prim){const M=R.engine.r.primMode,W=R.engine.r.whyEn.join(', ');
   t+=' '+({hermida:'The albumin-adjusted equation is applicable (total valproate below 56.4 mg/L, blood urea nitrogen below 51.05 mg/dL, general ward, and no uremia, hyperbilirubinemia, high-dose aspirin or Child-Pugh B-C cirrhosis), so the Hermida estimate was selected.',
     icu:'An ICU-derived equation was selected, because equations developed in general-ward populations underestimate the free concentration in critically ill patients.',
     max:`The albumin-adjusted equation is not applicable (${W}), so the highest value among the applicable models was taken as the safer estimate.`,
     none:`No model was derived or validated in a population matching this situation (${W}); the highest value among all models is shown for orientation only.`}[M]||'');}
  if(R.k==='VPA'&&P.comeds.includes('carbapenem'))t+=' Concomitant carbapenem markedly lowers valproate levels and the effect cannot be overcome by increasing the dose.';
  if(R.k==='VPA'&&P.nh!=null&&P.nh>123)t+=` Serum ammonia is elevated at ${P.nh} mcg/dL.`;
  if(R.k==='CBZ'&&P.na!=null&&P.na<135)t+=` Hyponatremia is present (serum sodium ${P.na} mmol/L).`;
  s+=t+'\n';});

 s+='\n< Plan >\n'+HR+'\n';
 Rs.forEach((R,i)=>{let t=`${i+1}. ${R.name}: ${R.plan.en}`;
  const dc=R.calc.filter(x=>/每日劑量/.test(x[0]));
  if(dc.length&&R.st!=='ok'&&R.o.ss==='Y'){const mid=dc[Math.floor(dc.length/2)];const m=mid[1].match(/≈ (\d+) mg\/day/)||mid[1].match(/約 (\d+) mg\/day/);
   if(m)t+=` The projected total daily dose for a mid-range target is approximately ${m[1]} mg per day${R.k==='PHT'?' (Michaelis-Menten estimate, Michaelis constant assumed to be 4 mg/L)':' (linear projection)'}.`;}
  const ld=R.calc.find(x=>/loading dose/.test(x[0]));
  if(ld&&R.st==='lo'&&P.ctrl==='poor'&&!R.pnocorr&&!R.pvpa){const m=ld[1].match(/≈ (\d+) mg/);if(m)t+=` A supplemental loading dose of approximately ${m[1]} mg may be considered.`;}
  if(R.k==='VPA'&&R.engine&&R.engine.rec){const q=R.engine.rec;
   t=`${i+1}. ${R.name}: ${q.action==='維持'||q.action==='不調整'?'Continue the current regimen':`${({'減量':'Decrease the dose','考慮小幅減量':'Consider a modest dose reduction','加量':'Increase the dose','考慮小幅加量':'Consider a modest dose increase'})[q.action]||q.action} to ${q.newPer} mg ${R.o.freq} (${q.newDaily} mg/day)`}.${q.en?' '+q.en:''}`;}
  if(R.k==='VPA'&&P.comeds.includes('carbapenem'))t+=' Switching to a non-carbapenem antibiotic or to an alternative antiseizure medication is suggested.';
  if(R.k==='PHT'&&(R.pvpa||P.esrd||P.icu==='Y'))t+=' A send-out free phenytoin level may be considered if clinically needed, since it is not measured in this hospital.';
  t+=` Monitoring: ${R.enMon.join('; ')}.`;
  t+=` Repeat a trough level ${R.k==='VPA'?'in 3-5 days':R.k==='PHT'?'in 5-7 days':R.k==='CBZ'?'in 1-2 weeks':'in 2-3 weeks'} after any dose change, or earlier if clinically indicated.`;
  if(R.k==='PHT')t+=' Phenytoin follows nonlinear pharmacokinetics, so a small dose change can produce a disproportionate rise in the level.';
  s+=t+'\n';});

 s+='\nClinical pharmacist: ____________\n';
 return s;
}

/* ---------- actions ---------- */
$('calc').onclick=()=>{
 if(!active.length){$('nodrug').textContent='⚠ 請先選擇至少一個藥物';$('nodrug').style.display='';return;}
 updDerived();const P=patient();
 const Rs=active.map(k=>analyze(k,P));
 let top='';
 if(!P.ctrl)top+='<div class="warn">尚未選擇癲癇控制狀況，建議將依濃度提供一般性判讀。</div>';
 if(P.alb==null)top+='<div class="warn">未填 Albumin：phenytoin 校正與 free VPA 估算無法進行。</div>';
 if(P.age==null&&active.includes('PB'))top+='<div class="warn">未填年齡：phenobarbital 治療區間暫以成人（20–40）判讀。</div>';
 $('results').innerHTML=top+Rs.map(renderRes).join('');
 $('soap').value=soap(P,Rs);
 $('resultCard').style.display='';$('soapCard').style.display='';
 $('resultCard').scrollIntoView({behavior:'smooth'});
};
$('copy').onclick=()=>{const t=$('soap');t.select();
 (navigator.clipboard?navigator.clipboard.writeText(t.value):Promise.reject()).then(()=>$('copied').textContent='已複製').catch(()=>{try{document.execCommand('copy');$('copied').textContent='已複製';}catch(e){$('copied').textContent='請手動複製';}});};

/* ---------- 範例病人 / 清空 ---------- */
const EXAMPLE={
 base:{age:58,sex:'M',ht:170,wt:62,icu:'N',ctrl:'poor',rrt:'none',cp:'',
  alb:2.8,bun:22,scr:1.0,alt:46,tbil:0.8,plt:142,wbc:6.2,na:134,nh:110},
 comeds:[],comedtxt:'Levetiracetam 1000 mg Q12H',
 drugs:{VPA:{form:'ER',dose:500,freq:'Q12H',days:6,trough:'y',lvl:52,ind:'epi',frange:'5-15',trange:'auto',sx:['sx3']},
        CBZ:{form:'IR',dose:200,freq:'Q12H',lvl:9.5,ss:'Y'}}
};
function clearAll(){
 document.querySelectorAll('#f1 input,input,select,textarea').forEach(e=>{
  if(e.type==='checkbox'){e.checked=false;return;}
  if(e.tagName==='SELECT'){e.selectedIndex=0;return;}
  e.value='';if(e.dataset)delete e.dataset.touched;});
 active.slice().forEach(k=>{const b=document.querySelector(`.drugbtn[data-d="${k}"]`);if(b)b.click();});
 $('results').innerHTML='';$('soap').value='';
 $('resultCard').style.display='none';$('soapCard').style.display='none';
 $('exampleBanner').hidden=true;$('copied').textContent='';
 updDerived();
}
function loadExample(){
 clearAll();
 Object.entries(EXAMPLE.base).forEach(([k,v])=>{const e=$(k);if(e)e.value=v;});
 EXAMPLE.comeds.forEach(v=>{const c=document.querySelector(`#comeds input[value="${v}"]`);if(c)c.checked=true;});
 $('comedtxt').value=EXAMPLE.comedtxt||'';
 Object.keys(EXAMPLE.drugs).forEach(k=>{const b=document.querySelector(`.drugbtn[data-d="${k}"]`);if(b&&!active.includes(k))b.click();});
 Object.entries(EXAMPLE.drugs).forEach(([k,o])=>{
  Object.entries(o).forEach(([f,v])=>{
   if(f==='sx'){(v||[]).forEach(id=>{const c=document.querySelector(`#d${k}_sx input[value="${id}"]`);if(c)c.checked=true;});return;}
   const e=$('d'+k+'_'+f);if(e){if(e.type==='checkbox')e.checked=!!v;else e.value=v;}});
  applyDefaultTimes(k);
 });
 updDerived();
 $('exampleBanner').hidden=false;
 $('calc').click();
}
$('btnExample').onclick=loadExample;
$('btnClear').onclick=clearAll;
document.querySelectorAll('input,select').forEach(e=>e.addEventListener('input',()=>{$('exampleBanner').hidden=true;}));

})();
