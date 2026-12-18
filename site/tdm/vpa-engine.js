/* vpa-engine.js — free VPA 估算引擎
   自 site/tdm/valproic-acid.html 的運算邏輯原樣抽出，僅把 DOM 讀取換成輸入物件。
   公式、判讀條件、劑量建議與 SOAP 文字均未更動。
   用法：VPAEngine.evaluate(input) -> {r, flags, rec, soap}
   input 的鍵名與原計算器的欄位 id 相同；sx 為症狀 id 陣列，例如 ['sx1','sx3']。 */
(function(root){
const SX_DEF={sx1:['嗜睡','somnolence'],sx2:['意識障礙 / 意識混亂','confusion / altered consciousness'],
 sx9:['精神運動遲滯','psychomotor slowing'],sx3:['震顫','tremor'],sx10:['撲動性震顫','asterixis'],
 sx4:['運動失調','ataxia'],sx5:['肌肉僵直','rigidity'],sx8:['構音障礙','dysarthria'],
 sx11:['跌倒','falls'],sx6:['噁心 / 嘔吐','nausea / vomiting'],sx7:['低血壓','hypotension']};
const SX_ORDER=['sx1','sx2','sx9','sx3','sx10','sx4','sx5','sx8','sx11','sx6','sx7'];
const DEFAULTS={sex:'',ward:'ward',ind:'epi',liver:'none',form:'iv',freq:3,trough:'y',frange:'5-15',trange:'auto'};
function evaluate(input){
 const I=Object.assign({},DEFAULTS,input||{});
 const SXSET=(I.sx||[]).slice();
 const $=id=>({get value(){const v=I[id];return v==null?'':String(v);},checked:!!I[id],classList:{toggle(){}}});
 const SXON=()=>SX_ORDER.filter(k=>SXSET.includes(k)).map(k=>({id:k,dataset:{t:SX_DEF[k][0],en:SX_DEF[k][1]}}));
 function dtOf(k){const v=I[k];if(!v)return null;const x=v instanceof Date?v:new Date(v);return isNaN(x)?null:x;}

const ALB_TABLE=[[4.2,6.5],[4.1,6.8],[4.0,7.3],[3.9,7.9],[3.8,8.5],[3.7,9.1],[3.6,9.8],[3.5,10.5],[3.4,11.3],[3.3,12.1],[3.2,13.0],[3.1,14.0],[3.0,15.0],[2.9,16.2],[2.8,17.4],[2.7,18.7],[2.6,20.1],[2.5,21.6],[2.4,23.2],[2.3,24.9],[2.2,26.8],[2.1,28.9],[2.0,31.0],[1.9,33.3],[1.8,35.8]];
function alphaFromAlb(a){
  if(a>=4.2) return {v:6.5,ex:a>4.2?'hi':''};
  if(a<1.8) return {v:128.4*Math.exp(-0.7109*a),ex:'lo'};
  for(let i=0;i<ALB_TABLE.length-1;i++){const [a1,f1]=ALB_TABLE[i],[a2,f2]=ALB_TABLE[i+1];
    if(a<=a1&&a>=a2){return {v:f1+(f2-f1)*(a1-a)/(a1-a2),ex:''}}}
  return {v:NaN,ex:''};
}
const NH3_ULN=123, NH3_LLN=31;
const TOX=[{en:'hyperammonemia',sh:'高血氨',v:8.7,ae:'高血氨（ammonia > 60 µmol/L）',st:'Itoh 2012（日本）',sig:'顯著，rs 0.58'},{en:'hyperammonemia',sh:'高血氨',v:8.9,ae:'高血氨',st:'曾郁茹藥師 2020（台灣）',sig:'未達顯著'},{en:'neurologic symptoms',sh:'神經症狀',v:10,ae:'神經症狀',st:'Doré 2017（加拿大）',sig:'AUC 0.78'},{en:'thrombocytopenia',sh:'血小板低下',v:14.7,ae:'血小板低下',st:'曾郁茹藥師 2020（台灣）',sig:'AUC 0.77'},{en:'hepatotoxicity',sh:'肝毒性',v:19.1,ae:'肝毒性（ALT > 3 倍）',st:'曾郁茹藥師 2020（台灣）',sig:'未達顯著'},{en:'thrombocytopenia/hepatotoxicity (ICU)',sh:'加護病房血小板低下 / 肝毒性',v:28,ae:'血小板低下、肝毒性（加護病房）',st:'Webb 2025（美國）',sig:'加護病房世代'},{en:'neurotoxicity',sh:'神經毒性上限',v:30,ae:'神經毒性上限',st:'Cramer 1986（美國）',sig:'劑量調升時的震顫'}];
const num=id=>{const v=parseFloat($(id).value);return isFinite(v)?v:null};
const chk=id=>$(id).checked;
const f1=x=>x==null||!isFinite(x)?'—':(Math.round(x*10)/10).toFixed(1);
const f0=x=>x==null||!isFinite(x)?'—':String(Math.round(x));
const IND={epi:'癲癇治療',se:'癲癇重積狀態',ppx:'癲癇預防',bp:'雙極性疾患（躁期）',other:'其他適應症'};
const LIVER={none:'無肝硬化',A:'肝硬化 Child-Pugh A',B:'肝硬化 Child-Pugh B',C:'肝硬化 Child-Pugh C',unk:'肝功能狀態未界定'};
const FORM={iv:'IV',sol:'口服液',chrono:'Chrono 緩釋錠',tab:'一般錠 / 腸溶錠'};
const STEP={iv:100,sol:100,chrono:250,tab:250};
const FREQ={1:'q24h',2:'q12h',3:'q8h',4:'q6h'};
const pad=n=>String(n).padStart(2,'0');
const today=()=>{const t=new Date();return `${t.getFullYear()}-${pad(t.getMonth()+1)}-${pad(t.getDate())}`};
function dt(dId){return dtOf(dId==='doseDate'?'doseAt':'drawAt');}
const fmtDT=x=>x?`${x.getFullYear()}/${pad(x.getMonth()+1)}/${pad(x.getDate())} ${pad(x.getHours())}:${pad(x.getMinutes())}`:'';
function cls(v,lo,hi){if(v==null||!isFinite(v))return'na';return v<lo?'lo':v>hi?'hi':'ok'}
const CLS_T={lo:'低於範圍',ok:'範圍內',hi:'高於範圍',na:'—'};
function compute(){
  const d={age:num('age'),sex:$('sex').value,ht:num('ht'),wt:num('wt'),ward:$('ward').value,ind:$('ind').value,liver:$('liver').value,form:$('form').value,
    dose:num('dose'),freq:+$('freq').value,days:num('days'),trough:$('trough').value,
    tvpa:num('tvpa'),alb:num('alb'),bun:num('bun'),scr:num('scr'),tbil:num('tbil'),alt:num('alt'),plt:num('plt'),nh3:num('nh3')};
  const [flo,fhi]=$('frange').value.split('-').map(Number);
  let tr=$('trange').value; if(tr==='auto') tr=d.ind==='bp'?'50-125':'50-100';
  const [tlo,thi]=tr.split('-').map(Number);
  const ftarget=num('ftarget')??(flo+fhi)/2;
  const daily=d.dose!=null?d.dose*d.freq:null;
  const mgkg=daily!=null&&d.wt?daily/d.wt:null;
  const bmi=d.ht&&d.wt?d.wt/Math.pow(d.ht/100,2):null;
  const sx=SXON().map(e=>e.dataset.t);
  const icu=d.ward==='icu'; const propofol=chk('propofol'); const asa=chk('asa')||chk('asahi');
  const cirrBC=d.liver==='B'||d.liver==='C';
  const noTox=sx.length===0&&!(d.plt!=null&&d.plt<100)&&!(d.alt!=null&&d.alt>120)&&!(d.nh3!=null&&d.nh3>NH3_ULN);
  const softMode=chk('szb')&&noTox;
  const tDose=dt('doseDate','doseTime'), tDraw=dt('drawDate','drawTime');
  const elapsed=tDose&&tDraw?(tDraw-tDose)/3.6e6:null; const tau=24/d.freq;

  const eq=[]; let al=null;
  if(d.tvpa!=null&&d.alb!=null){
    al=alphaFromAlb(d.alb);
    eq.push({k:'hermida',ne:'Hermida/Parent',n:'Hermida / Parent',in:'TVPA、Alb',v:d.tvpa*al.v/100});
    eq.push({k:'dore',ne:'Doré',n:'Doré 2017',in:'TVPA、Alb',v:Math.max((103.667+0.362*d.tvpa*6.93-4.538*d.alb*10)/6.93,0)});
  }
  if(d.tvpa!=null&&d.alb!=null&&d.bun!=null){
    eq.push({k:'tseng',ne:'Tseng (NTUH)',n:'曾郁茹藥師｜NTUH, 2021',in:'TVPA、BUN、Alb',icu:'推導族群加護病房 48%（47/98）',v:Math.max(8.319+0.369*d.tvpa+0.105*d.bun-6.029*d.alb,0)});
    eq.push({k:'fraser',ne:'Fraser',n:'Fraser 2023',in:'TVPA、Alb、BUN、propofol、aspirin',icu:'推導族群加護病房 100%（推導 115、驗證 147）',v:Math.max(10.74+0.34*d.tvpa-4.60*d.alb+0.02*d.bun+(propofol?2.14:0)+(asa?1.51:0),0)});
    eq.push({k:'fraserm',ne:'modified Fraser',n:'Fraser 修正版 2025',in:'TVPA、Alb、BUN、propofol、aspirin（無截距）',icu:'推導族群加護病房 100%（n = 315）',v:Math.max(0.46*d.tvpa-3.33*d.alb+0.12*d.bun+(propofol?3.88:0)+(asa?2.86:0),0)});
  }
  const cn=al?d.tvpa*al.v/6.5:null;
  const why=[], whyEn=[];
  if(d.tvpa!=null&&d.tvpa>=56.4) why.push('total ≥56.4 mg/L');whyEn.push('total ≥56.4 mg/L');
  if(d.bun!=null&&d.bun>=51.05) why.push('BUN ≥51.05 mg/dL');whyEn.push('BUN ≥51.05 mg/dL');
  if(chk('esrd')) why.push('末期腎病');whyEn.push('ESRD');
  if(icu) why.push('加護病房');whyEn.push('ICU');
  if(propofol) why.push('propofol');whyEn.push('propofol');
  if(chk('asahi')) why.push('高劑量 aspirin');whyEn.push('high-dose aspirin');
  if(d.tbil!=null&&d.tbil>=2) why.push('高膽紅素');whyEn.push('hyperbilirubinemia');
  if(cirrBC) why.push('Child B/C');whyEn.push('Child-Pugh B/C');
  if(chk('pht')) why.push('phenytoin');whyEn.push('phenytoin');
  if(chk('pbd')) why.push('蛋白結合競爭藥物');whyEn.push('competing protein-bound drugs');
  const hermidaValid=d.tvpa!=null&&why.length===0;
  const ICUOK=icu||propofol, OTHEROK=!cirrBC;
  eq.forEach(e=>{e.ok=e.k==='hermida'?hermidaValid:(e.k==='fraser'||e.k==='fraserm')?ICUOK:OTHEROK});
  let ap=eq.filter(e=>e.ok); const noModel=eq.length>0&&ap.length===0; if(noModel){ap=eq.slice();ap.forEach(e=>e.ok=true)}
  const vals=ap.map(e=>e.v); const emin=vals.length?Math.min(...vals):null, emax=vals.length?Math.max(...vals):null;
  let prim=null, primWhy='', primShort='', primMode='';
  if(eq.length){
    const by=k=>ap.find(e=>e.k===k);
    if((icu||propofol)&&(by('fraser')||by('dore'))){prim=by('fraser')||by('dore');primMode='icu';primShort=`${icu?'加護病房':'使用 propofol'}，採 ${prim.n} 式`;primWhy=`${icu?'加護病房':'使用 propofol'}：採 ${prim.n}（ICU 族群推導；Webb 2025 外部驗證 315 位 ICU 病人分類一致率 71%，優於 Doré 式 61.9%；實際 free <25 mg/L 時最準，越高越低估）。`}
    else if(hermidaValid&&by('hermida')){prim=by('hermida');primMode='hermida';primShort='符合 albumin 校正式適用條件，採 Hermida 式';primWhy='符合 albumin-adjusted 公式適用條件（TVPA <56.4 mg/L、BUN <51.05 mg/dL、普通病房，無尿毒 / 黃疸 / 高劑量 aspirin / Child B–C）：採 Hermida 式（曾郁茹藥師 2021 此子群分類一致率 85%）。'}
    else{prim=ap.reduce((a,b)=>b.v>a.v?b:a);primMode=noModel?'none':'max';primShort=noModel?`無經驗證適用之模型（${why.join('、')}），取各模型最高值，僅供參考`:`超出 albumin 校正式適用條件（${why.join('、')}），取適用模型最高值`;primWhy=noModel?`目前情境（${why.join('、')}）沒有任何模型的推導或驗證族群涵蓋，以下取各模型最高值，僅能作為方向參考。`:`超出 albumin-adjusted 公式適用條件（${why.join('、')}）：適用模型在此情境多低估 free VPA，故採適用模型最高值（${prim.n}）作為偏安全的估計。`}
  }
  return {noTox,softMode,tDose,tDraw,elapsed,tau,d,flo,fhi,tlo,thi,ftarget,daily,mgkg,bmi,sx,icu,propofol,asa,cirrBC,eq,ap,noModel,al,cn,emin,emax,hermidaValid,why,whyEn,prim,primWhy,primShort,primMode};
}

function doseRec(r){
  const {d,daily,prim,flo,fhi,ftarget,sx,emax}=r;
  if(daily==null||!prim||!prim.v) return null;
  const tox=sx.length>0, c=cls(prim.v,flo,fhi), step=STEP[d.form]||100;
  const mk=(action,ratio,note,fixed,en)=>{ratio=Math.max(0.5,Math.min(1.5,ratio));let per=Math.round((daily*ratio/d.freq)/step)*step;if(per<step)per=step;
    return {action,newPer:per,newDaily:per*d.freq,ratio,c,note,fixed,en:en||'',hold:c==='hi'&&tox}};
  const keep=(note,en)=>({action:'維持',newPer:d.dose,newDaily:daily,ratio:1,c,note,en:en||''});
  if(chk('carb')) return {action:'不調整',c,note:'',en:''};
  if(d.trough==='load') return keep('採檢時機為 loading dose 後，暫不依此濃度調整，建議於穩定狀態 trough 重驗。','The level was drawn shortly after a loading dose and should not guide maintenance dosing; repeat a steady-state trough.');
  if(d.days!=null&&d.days<3&&c!=='hi') return keep('尚未達穩定狀態，暫不調整。','Steady state has not yet been reached; no adjustment at this time.');
  if(chk('nonadh')&&c==='lo') return keep('懷疑服藥遵從性不佳，先確認服藥情形再決定是否加量。','Nonadherence is suspected; verify adherence before considering a dose increase.');
  if(r.cirrBC) return keep('Child-Pugh B/C 不建議以加量處理，應評估更換抗癲癇藥。','Dose escalation is not advised in Child-Pugh B/C cirrhosis; consider an alternative antiseizure medication.');
  const SOFT='癲癇控制不佳且目前無毒性表現，估計 free 偏高時不主動減量，以審慎監測為主：較密集追蹤血氨、血小板數與肝功能，若出現嗜睡、意識改變、震顫或上述檢驗異常，再行減量。';
  const SOFTEN='Seizures remain uncontrolled without evidence of toxicity; despite an elevated free estimate, empiric dose reduction is not recommended. Monitor closely (ammonia, platelet count, liver function) and reduce the dose if somnolence, altered mental status, tremor, or laboratory abnormalities develop.';
  if(c==='hi'){
    if(r.softMode&&prim.v<=28) return keep(SOFT,SOFTEN);
    if(r.softMode) return mk('考慮小幅減量',0.8,'雖癲癇控制不佳，但估計 free VPA > 28 mg/L（ICU 研究中與血小板低下、肝毒性相關之閾值）。',true,'Although seizures remain uncontrolled, the estimated free concentration exceeds 28 mg/L, a threshold associated with thrombocytopenia and hepatotoxicity in ICU patients.');
    return mk('減量',ftarget/prim.v,'','', '');
  }
  if(c==='ok'){
    if(tox&&emax>fhi) return mk('考慮小幅減量',0.8,'估計值在範圍內但有毒性症狀，且最高估計已超過上限。',true,'The selected estimate is within range, but symptoms suggest toxicity and the highest estimate exceeds the upper limit.');
    if(tox&&d.alb!=null&&d.alb<3.5&&emax>10) return mk('考慮小幅減量',0.8,'低白蛋白合併神經症狀，最高估計 free VPA > 10 mg/L（Doré 2017：此切點預測神經症狀特異度 91%）。',true,'Neurologic symptoms with hypoalbuminemia and a highest free estimate > 10 mg/L (91% specificity for neurologic adverse effects).');
    if(chk('szb')&&emax<fhi){const rt=Math.min(ftarget/emax,1.25);if(rt>1.05) return mk('考慮小幅加量',rt,'依最高估計值保守換算。','','Calculated conservatively from the highest estimate.')}
    return chk('szb')?(r.softMode&&emax>fhi?keep(SOFT+'不建議再加量，療效不足時考慮合併其他抗癲癇藥物。',SOFTEN+' Further dose escalation is not advised; consider adding another antiseizure medication.'):keep('最高估計已接近上限，不建議再加量；療效不足時考慮合併或更換抗癲癇藥物。','The highest estimate is near the upper limit; further escalation is not advised. Consider adding or switching to another antiseizure medication.')):keep('','');
  }
  if(chk('inducerNew')) return keep('Enzyme inducer 近 2 週內開始或停用，濃度仍在變動，建議 3–5 天後重驗再決定是否加量。','An enzyme inducer was started or stopped within the past 2 weeks; repeat the level in 3–5 days before increasing the dose.');
  if(emax>=flo&&emax>ftarget) return keep('採用估計值低於範圍，但最高估計已達目標以上；公式不確定性大，暫不加量，依臨床反應決定。','The selected estimate is below range, but the highest estimate already exceeds the target; given equation uncertainty, defer dose escalation and follow clinical response.');
  if(tox) return keep('雖估計值偏低但已有疑似毒性症狀，不建議加量，請先排除其他原因。','Although estimates are low, symptoms suggestive of toxicity are present; avoid escalation and evaluate alternative causes.');
  return mk('加量',ftarget/emax,'以各公式最高估計值換算，避免高估加量空間。','','Calculated from the highest estimate to avoid overshooting.');
}

function buildFlags(r){
  const {d}=r, F=[];
  const add=(lv,t,b)=>F.push({lv,t,b});
  if(chk('carb')) add('bad','Carbapenem 併用','Carbapenem 會在 24 小時內使 VPA 濃度大幅下降，增加劑量無法克服，停藥後影響可持續數天至 1–2 週。建議更換非 carbapenem 抗生素，若必須使用則改以其他抗癲癇藥（如 levetiracetam）暫時替代或加上。');
  if(d.liver==='B'||d.liver==='C') add('bad',`肝硬化 Child-Pugh ${d.liver}`,'VPA 仿單將明顯肝功能不全列為禁忌。肝硬化時 albumin 低、膽紅素競爭結合位、VPA 代謝下降，free VPA 與高血氨風險皆上升；建議與主治醫師討論更換抗癲癇藥（如 levetiracetam）。');
  else if(d.liver==='A') add('warn','肝硬化 Child-Pugh A','VPA 代謝能力下降且 free fraction 偏高，如需使用宜採較低劑量，密切追蹤肝功能、ammonia 與意識。');
  else if(d.liver==='unk') add('info','肝功能狀態未界定','建議確認是否有肝硬化並評估 Child-Pugh 分級，會影響 VPA 是否適用與 free VPA 判讀。');
  if(d.trough==='load') add('warn','採檢時機','loading dose 後短時間內 free fraction 可暫時升高，濃度不宜直接用於調整維持劑量。');
  else if(d.trough==='n') add('info','非 trough 採檢','total 濃度判讀需考慮給藥時間；Webb 2025 發現採檢時間點對 Fraser 式的估計準確度影響不大；但 free 的晝夜波動大於 total（108% vs 59%，Lin 2022），劑量換算仍以 trough 為準。');
  if(r.emax!=null&&r.emax>28) add('bad','估計 free VPA > 28 mg/L',`最高估計 ${f1(r.emax)} mg/L。ICU 研究顯示 free VPA > 28 mg/L 與血小板低下、肝毒性相關，而 total 濃度無此關聯（Webb, Neurocrit Care 2025）；且公式在高濃度區低估最明顯，實際值可能更高。`);
  if(r.elapsed!=null){
    if(r.elapsed<0) add('warn','給藥 / 抽血時間有誤','抽血時間早於給藥時間，請確認。');
    else if(r.elapsed>r.tau+0.5) add('info','抽血距給藥超過給藥間隔',`抽血距最近一劑 ${f1(r.elapsed)} 小時，超過給藥間隔 ${r.tau} 小時，請確認是否有漏給或延遲給藥。`);
    else if(d.trough==='y'&&r.elapsed<r.tau-1) add('warn','採檢時間與 trough 不符',`抽血距最近一劑 ${f1(r.elapsed)} 小時（給藥間隔 ${r.tau} 小時），並非下次給藥前 1 小時內，濃度會高於真正的 trough。`);
  }
  if(d.days!=null&&d.days<3) add('warn','尚未達穩定狀態','本劑量使用未滿 3 天，濃度可能尚未穩定。');
  if(r.al&&r.al.ex==='lo') add('warn','Albumin < 1.8 g/dL','超出 Hermida 表格範圍，α 以指數外插估計，誤差更大。');
  if(d.tvpa!=null&&d.tvpa>=151) add('bad','Total VPA ≥ 151 mg/L','達 UW Medicine 檢驗的臨界值（critical value），請立即評估毒性。');
  if(d.tvpa!=null&&d.tvpa>=75) add('warn','Total VPA ≥ 75 mg/L','蛋白結合趨於飽和，free fraction 上升且難以預測；Hermida 式於此區間明顯低估（Hermida 2005）。');
  else if(d.tvpa!=null&&d.tvpa>=56.4) add('warn','Total VPA ≥ 56.4 mg/L','超過 曾郁茹藥師 2021 建議的 albumin-adjusted 公式適用上限，預測準確度下降。');
  if((d.bun!=null&&d.bun>=51.05)||chk('esrd')) add('warn','尿毒 / BUN ≥ 51.05 mg/dL','尿毒素競爭 albumin 結合位，公式會低估 free VPA；透析可移除高 free fraction 的 VPA，透析日需留意濃度下降與癲癇控制。');
  if(d.tbil!=null&&d.tbil>=2) add('info','高膽紅素','內生性物質可能置換 VPA（Hermida 2005 提出；曾郁茹藥師 2021 未證實），解讀時保守。');
  if(r.icu) add('info','加護病房病人','ICU 病人 free fraction 變異極大（Riker 2017 中位數 48%），total 與 free 分類不一致約 70%；Webb 2025 外部驗證中 free fraction 中位數 36%（範圍 7–100%）；所有公式在此族群誤差最大，請以估計範圍上限與臨床表現綜合判斷。');
  if(r.propofol) add('info','Propofol / 脂肪乳劑','游離脂肪酸會置換 VPA，free fraction 上升。');
  if(chk('asahi')) add('warn','Aspirin > 325 mg/day','明顯置換 VPA 並抑制其 β-氧化代謝，free VPA 上升。');
  else if(chk('asa')){const lowAlb=d.alb!=null&&d.alb<3.5;add(lowAlb?'warn':'info',lowAlb?'Aspirin 合併低白蛋白':'Aspirin（≤ 325 mg/day）','個案報告中每日 81–325 mg 即可置換 VPA 並造成中毒（Lin 2022 回顧的 16 例中 47% 併用 aspirin）；但曾郁茹藥師 2021 世代中 aspirin 100 mg/day 未影響公式準確度。'+(lowAlb?'合併低白蛋白時請提高警覺，判讀偏向估計範圍上限。':'')+'註：Hermida 式只排除 >325 mg/day；Fraser 式已納入 aspirin 校正項。');}
  if(chk('nsaid')) add('info','NSAIDs','高蛋白結合藥物可能置換 VPA。');
  if(chk('pbd')) add('warn','Oxcarbazepine / mycophenolate','個案報告中曾與 free VPA 升高及中毒相關（Lin 2022），Hermida 式改判不適用，判讀偏向估計範圍上限。');
  if(chk('pht')) add('warn','Phenytoin','雙向交互作用：phenytoin 誘導 VPA 代謝，VPA 置換並抑制 phenytoin；phenytoin 濃度判讀亦需校正。');
  if(chk('inducer')) add('warn','Drug-metabolizing enzyme inducer','誘導 UGT 與 CYP 代謝，VPA 清除增加，total 偏低可部分歸因於此；CYP 路徑增加 4-ene-VPA 等肝毒性代謝物，肝毒性與高血氨風險不隨濃度反映。'+(chk('inducerNew')?'近 2 週內有變動，濃度可能尚未穩定。':''));
  else if(chk('inducerNew')) add('warn','Enzyme inducer 近期變動','近 2 週內開始或停用 enzyme inducer 或 phenytoin，濃度可能尚未穩定。');
  if(chk('tpm')) add('warn','Topiramate','併用增加高血氨性腦病變風險，請追蹤 ammonia 與意識。');
  if(chk('ltg')) add('warn','Lamotrigine','VPA 抑制 lamotrigine 葡萄糖醛酸結合（glucuronidation），LTG 濃度約加倍；LTG 劑量需減半並緩慢調升，留意皮疹。');
  if(chk('wfn')) add('info','Warfarin','蛋白結合置換，加上 VPA 可能影響血小板功能，追蹤 INR 與出血。');
  if(chk('oc')) add('info','含 estrogen 避孕藥','可誘導 VPA 葡萄糖醛酸結合，濃度下降。');
  if(d.nh3!=null&&d.nh3>NH3_ULN){
    const ence=r.sx.some(s=>/意識|嗜睡/.test(s)), hiF=r.emax!=null&&r.emax>8.7;
    add(ence||hiF?'bad':'warn','Ammonia 高於參考值'+(ence?'合併意識改變':hiF?'且估計 free > 8.7 mg/L':''), (ence?'疑似 VPA 引起之高血氨腦病變（可發生於濃度正常時）。考慮停用或減量 VPA，評估 L-carnitine 補充（依院內 protocol），排除其他原因。':`Ammonia ${d.nh3} µg/dL（參考 ${NH3_LLN}–${NH3_ULN}）。`)+'free 與高血氨的關係研究結果不一致：Itoh 2012（日本）free > 8.7 mg/L 為高血氨預測因子，曾郁茹藥師 2020 未達顯著。'+(hiF?`本次最高估計 ${f1(r.emax)} mg/L 已超過 8.7 mg/L。`:''));
  }

  if(d.plt!=null&&d.plt<100) add('warn','血小板 < 100 ×10³/µL','VPA 相關血小板低下與濃度相關；曾郁茹藥師 2020 free VPA > 14.67 mg/L 為預測因子。評估減量並追蹤出血。');
  if(d.alt!=null&&d.alt>120) add('bad','ALT > 3× ULN','疑似肝毒性，建議停用或更換抗癲癇藥並追蹤肝功能。');
  if(d.sex==='F'&&d.age!=null&&d.age>=12&&d.age<=50) add('warn','育齡女性','Valproate 具生殖毒性（致畸胎與神經發育影響），依 TFDA 警示不建議用於懷孕婦女；請確認未懷孕、有有效避孕，並評估替代治療。');
  if(d.age!=null&&d.age>=70) add('info','年齡 ≥ 70 歲','老年人 free fraction 較高（Wallenburg 2017）。');
  if(chk('nonadh')) add('info','服藥遵從性','若懷疑未規則服藥，total 濃度偏低多反映遵從性問題而非劑量不足。');
  if(r.ap.length>1&&r.emax-r.emin>5) add('warn','公式間分歧大','適用模型相差 '+f1(r.emax-r.emin)+' mg/L，單一估計值可信度低；劑量決策請參考估計範圍上限與臨床表現。');
  if(!F.length) add('ok','無特殊警示','未發現影響判讀的因素。');
  return F;
}

const IND_EN={epi:'epilepsy',se:'status epilepticus',ppx:'seizure prophylaxis',bp:'bipolar disorder (acute mania)',other:'other indication'};
const LIVER_EN={none:'No cirrhosis',A:'Child-Pugh A cirrhosis',B:'Child-Pugh B cirrhosis',C:'Child-Pugh C cirrhosis',unk:'Hepatic status not determined'};
const FORM_EN={iv:'IV',sol:'oral solution',chrono:'extended-release tablet',tab:'tablet'};
const ACT_EN={'減量':'Decrease the dose','考慮小幅減量':'Consider a modest dose reduction','加量':'Increase the dose','考慮小幅加量':'Consider a modest dose increase'};
const REFS={
 tseng21:'Tseng YJ, et al. Factors to influence the accuracy of albumin adjusted free valproic acid concentration. J Formos Med Assoc. 2021 Apr;120(4):1114-1120. doi: 10.1016/j.jfma.2020.09.004.',
 hermida:'Hermida J, Tutor JC. A theoretical method for normalizing total serum valproic acid concentration in hypoalbuminemic patients. J Pharmacol Sci. 2005 Apr;97(4):489-93. doi: 10.1254/jphs.fpe04007x.',
 dore:'Doré M, et al. Clinical Importance of Monitoring Unbound Valproic Acid Concentration in Patients with Hypoalbuminemia. Pharmacotherapy. 2017 Aug;37(8):900-907. doi: 10.1002/phar.1965.',
 liu23:'Liu JT, et al. Derivation and Validation of a New Equation for Estimating Free Valproate Concentration in Critically Ill Adult Patients. Crit Care Explor. 2023 Oct 18;5(10):e0987. doi: 10.1097/CCE.0000000000000987.',
 webb25:'Webb AJ, et al. External validation of the Fraser equation for estimation of free valproate concentrations in critically ill adults. Pharmacotherapy. 2025 Dec;45(12):831-839. doi: 10.1002/phar.70079.',
 lin22:'Lin K, et al. Clinical pharmacokinetic monitoring of free valproic acid levels: a systematic review. Clin Pharmacokinet. 2022 Oct;61(10):1345-1363. doi: 10.1007/s40262-022-01171-w.',
 brown22:'Brown CS, et al. Evaluation of Free Valproate Concentration in Critically Ill Patients. Crit Care Explor. 2022 Sep 7;4(9):e0746. doi: 10.1097/CCE.0000000000000746.',
 tseng20:'Tseng YJ, et al. Safety range of free valproic acid serum concentration in adult patients. PLoS One. 2020 Sep 2;15(9):e0238201. doi: 10.1371/journal.pone.0238201.'
};
const EQREF={hermida:'hermida',dore:'dore',tseng:'tseng21',fraser:'liu23',fraserm:'webb25'};
function flagEn(t){
  const M=[[/^估計 free VPA > 28/,'estimated free concentration > 28 mg/L'],[/^肝硬化 Child-Pugh (.)/,m=>`Child-Pugh ${m[1]} cirrhosis`],[/^採檢時機/,'level drawn shortly after a loading dose'],[/^給藥 \/ 抽血時間有誤/,'inconsistent dose and sampling times'],[/^採檢時間與 trough 不符/,'sample not drawn at true trough'],[/^尚未達穩定狀態/,'not yet at steady state'],[/^尿毒/,'uremia / BUN ≥ 51.05 mg/dL'],[/^Aspirin > 325/,'aspirin > 325 mg/day'],[/^Aspirin 合併低白蛋白/,'aspirin with hypoalbuminemia'],[/^Oxcarbazepine/,'concomitant oxcarbazepine / mycophenolate'],[/^Topiramate/,'concomitant topiramate'],[/^Lamotrigine/,'concomitant lamotrigine'],[/^Ammonia 高於參考值合併意識改變/,'hyperammonemia with altered mental status'],[/^Ammonia 高於參考值且/,'hyperammonemia with estimated free > 8.7 mg/L'],[/^Ammonia/,'hyperammonemia'],[/^血小板/,'thrombocytopenia (< 100 ×10³/µL)'],[/^ALT/,'ALT > 3× ULN'],[/^育齡女性/,'woman of childbearing potential']];
  for(const [re,v] of M){const m=t.match(re);if(m) return typeof v==='function'?v(m):v;}
  return t;
}
function soap(r,F){
  const {d,flo,fhi,tlo,thi}=r; const L=[];
  const rec=doseRec(r);
  const cited=[]; const cite=k=>{let i=cited.indexOf(k);if(i<0){cited.push(k);i=cited.length-1;}return `[${i+1}]`;};
  const sxEn=SXON().map(e=>e.dataset.en);
  const neuro=SXON().some(e=>!['sx6','sx7'].includes(e.id));
  const carb=chk('carb');
  const sexEn=d.sex==='F'?'female':d.sex==='M'?'male':'patient (sex not specified)';
  L.push('【Valproic Acid TDM Evaluation】');
  {const t=new Date();L.push(`Date: ${t.getFullYear()}/${pad(t.getMonth()+1)}/${pad(t.getDate())}`);}
  L.push('');
  L.push('S:');
  L.push(`- ${d.age??'—'}-year-old ${sexEn} in the ${d.ward==='icu'?'ICU':'general ward'}, receiving valproic acid for ${IND_EN[d.ind]}. ${LIVER_EN[d.liver]}${chk('esrd')?'; ESRD on dialysis':''}.`);
  L.push(`- ${sxEn.length?'Signs suggestive of toxicity: '+sxEn.join(', ')+'.':'No clinical signs of valproic acid toxicity.'}${chk('szb')?' Breakthrough seizures / inadequate symptom control persist.':''}${chk('nonadh')?' Nonadherence is suspected.':''}`);
  L.push('');
  L.push('O:');
  L.push(`- Height ${f1(d.ht)} cm, weight ${f1(d.wt)} kg${r.bmi?` (BMI ${f1(r.bmi)})`:''}.`);
  L.push(`- Valproic acid ${FORM_EN[d.form]} ${f0(d.dose)} mg ${FREQ[d.freq]} (${f0(r.daily)} mg/day; ${f1(r.mgkg)} mg/kg/day), day ${d.days??'—'} of the current regimen.${r.tDose?' Last dose '+fmtDT(r.tDose)+';':''}${r.tDraw?' sample drawn '+fmtDT(r.tDraw)+(r.elapsed!=null&&r.elapsed>=0?` (${f1(r.elapsed)} h post-dose; dosing interval ${r.tau} h)`:'')+';':''} ${{y:'trough sample',n:'non-trough / timing uncertain',load:'drawn shortly after a loading dose'}[d.trough]}.`);
  L.push(`- Total valproic acid ${f1(d.tvpa)} mg/L (reference ${tlo}–${thi} mg/L). Free valproic acid assay not available at this institution.`);
  const lab=[['Alb',d.alb,'g/dL'],['BUN',d.bun,'mg/dL'],['Cr',d.scr,'mg/dL'],['T-bil',d.tbil,'mg/dL'],['ALT',d.alt,'U/L'],['PLT',d.plt,'×10³/µL'],['NH3',d.nh3,'µg/dL']].filter(x=>x[1]!=null).map(x=>`${x[0]} ${x[1]} ${x[2]}`);
  L.push(`- Labs: ${lab.join(', ')||'—'}.`);
  const dd=[['carb','carbapenem'],['asahi','aspirin > 325 mg/day'],['asa','aspirin'],['propofol','propofol / lipid emulsion'],['nsaid','NSAIDs'],['pht','phenytoin'],['inducer','drug-metabolizing enzyme inducer'],['tpm','topiramate'],['ltg','lamotrigine'],['wfn','warfarin'],['oc','estrogen-containing oral contraceptive'],['pbd','oxcarbazepine / mycophenolate']].filter(x=>chk(x[0])).map(x=>x[1]);
  if(chk('asahi')){const i=dd.indexOf('aspirin');if(i>-1)dd.splice(i,1)}
  L.push(`- Relevant concomitant medications: ${dd.join(', ')||'none'}.`);
  L.push('');
  L.push('A:');
  const SYM={lo:'↓',ok:'√',hi:'↑',na:'－'}, LAB={lo:'Below range ',ok:'Within range',hi:'Above range ',na:'—'};
  const st=c=>`${SYM[c]} ${LAB[c]}`, nv=v=>f1(v).padStart(5,' ');
  if(d.tvpa==null||d.alb==null){L.push('  ※ Insufficient data (total valproic acid and albumin are required).');}
  else{
    const tc=cls(d.tvpa,tlo,thi);
    const ddi=[];
    if(carb) ddi.push('Carbapenem: clinically significant interaction. Valproic acid concentrations may fall by 60–100% within 24 h, and the effect cannot be overcome by dose escalation. No estimation equation has been validated in this setting; the current level and estimates should not guide dosing.');
    if(chk('inducer')||chk('inducerNew')) ddi.push(`Drug-metabolizing enzyme inducer: induction of UGT and CYP pathways increases clearance and may partly explain a low total level${chk('inducerNew')?'; the inducer was started or stopped within 2 weeks, so concentrations may not be at steady state':''}. CYP-mediated formation of hepatotoxic metabolites (e.g., 4-ene-VPA) means hepatotoxicity and hyperammonemia risk may not track concentrations.`);
    if(chk('pht')) ddi.push('Phenytoin: enzyme induction plus competition for albumin binding; equations may underestimate the free fraction, so the highest applicable estimate was used.');
    if(ddi.length){L.push('【Drug Interactions】');ddi.forEach(x=>L.push(`  ※ ${x}`));L.push('');}
    L.push('【Measured Concentration】');
    L.push(`  Total valproic acid ${nv(d.tvpa)} mg/L  ${st(tc)} (ref ${tlo}–${thi})`);
    L.push(`  Albumin ${d.alb} g/dL｜BUN ${d.bun??'—'} mg/dL`);
    if(r.prim&&!carb){
      const pc=cls(r.prim.v,flo,fhi);
      L.push('');
      L.push(`【Estimated Free Valproic Acid】ref ${flo}–${fhi} mg/L`);
      const list=[r.prim,...r.ap.filter(e=>e.k!==r.prim.k)];
      list.forEach(e=>{const c=cls(e.v,flo,fhi);L.push(`  ${e===r.prim?'◎':'○'} ${nv(e.v)} mg/L  ${st(c)}  ${e.ne} ${cite(EQREF[e.k])}${e===r.prim?' (selected)':''}`);});
      const MS={icu:()=>`ICU patient${r.propofol&&!r.icu?' / propofol':''}; the ${r.prim.ne} equation, derived in critically ill adults, was selected ${cite('webb25')}. In ICU patients, total and free classifications are discordant in about 70% of cases ${cite('brown22')}.`,hermida:()=>`Criteria for the albumin-adjusted equation are met (total < 56.4 mg/L, BUN < 51.05 mg/dL, non-ICU) ${cite('tseng21')}; the Hermida equation was selected.`,max:()=>`Criteria for the albumin-adjusted equation are not met (${r.whyEn.join(', ')}); the highest applicable estimate was selected because all equations tend to underestimate in this setting.`,none:()=>`No validated equation applies (${r.whyEn.join(', ')}); the highest estimate is shown for reference only.`}; const ms=MS[r.primMode]();
      L.push(`  → ${ms}${r.emax>fhi&&pc!=='hi'?` The highest estimate (${f1(r.emax)} mg/L) exceeds the upper limit; an elevated free concentration cannot be excluded.`:''}`);
      const ev=[];
      if(tc!==pc) ev.push(`Discordant classification between total and estimated free concentrations (${SYM[tc]} vs ${SYM[pc]})${pc==='hi'||(tc==='lo'&&pc==='ok')?'; dose escalation based on the total level may result in excessive free exposure.':'.'}`);
      if(sxEn.length){
        const hi=pc==='hi'||r.emax>fhi||(neuro&&d.alb<3.5&&r.emax>10);
        const s1=sxEn.join(', '); const cap=s1.charAt(0).toUpperCase()+s1.slice(1);
        ev.push(`${cap}: ${hi?'consistent with an elevated free concentration; valproic acid toxicity is suspected'+(neuro&&d.alb<3.5?` (in hypoalbuminemia, free > 10 mg/L predicts neurologic adverse effects with 91% specificity ${cite('dore')})`:'')+'.':'not fully explained by the estimates; evaluate disease progression, other CNS depressants, and hyperammonemia.'}`);
      }
      if(r.softMode&&(pc==='hi'||r.emax>fhi)) ev.push('Seizures remain uncontrolled without neurologic toxicity, liver injury, thrombocytopenia, or hyperammonemia; close monitoring is preferred over empiric dose reduction.');
      {const seen=new Set(),ex=TOX.filter(t=>r.emax>t.v&&!seen.has(t.en)&&seen.add(t.en));if(ex.length) ev.push(`Exceeds reported toxicity thresholds: ${ex.map(t=>`${t.en} ${t.v}`).join(', ')} mg/L (largely not externally validated) ${cite('lin22')}.`);}
      const probs=F.filter(x=>(x.lv==='bad'||x.lv==='warn')&&!/公式間分歧|Total VPA ≥|Albumin < 1.8|Carbapenem|inducer|Phenytoin/.test(x.t)).map(x=>flagEn(x.t));
      if(probs.length) ev.push(`Other issues: ${probs.join('; ')}.`);
      if(ev.length){L.push('');L.push('【Clinical Assessment】');ev.forEach(x=>L.push(`  ※ ${x}`));}
    } else if(carb&&sxEn.length){L.push('');L.push('【Clinical Assessment】');L.push(`  ※ ${sxEn.join(', ')}: evaluate disease progression, other CNS depressants, and hyperammonemia.`);}
  }
  L.push('');
  L.push('P:');
  let n=1; const P=t=>L.push(`${n++}. ${t}`), S=t=>L.push(`   ‧ ${t}`);
  const reg=`valproic acid ${FORM_EN[d.form]}`;
  const ddiP=[];
  if(carb) ddiP.push('Carbapenem: recommend switching to a non-carbapenem antibiotic. If no alternative is available, add or switch to another antiseizure medication (e.g., levetiracetam); increasing the valproic acid dose is not recommended. The interaction may persist for 1–2 weeks after discontinuation.');
  if(chk('inducer')||chk('inducerNew')) ddiP.push(`Enzyme inducer: ${chk('inducerNew')?'concentrations may continue to change for 1–2 weeks after the inducer is started or stopped; repeat the level in 3–5 days before adjusting. ':''}Monitor liver function and ammonia regardless of the concentration.`);
  if(ddiP.length){P('Drug interaction');ddiP.forEach(S);}
  const regimen=[];
  if(r.cirrBC) regimen.push(`Child-Pugh ${d.liver}: discuss discontinuing valproic acid with the primary team and consider an antiseizure medication with less hepatic burden (e.g., levetiracetam).`);
  if(carb) regimen.push('No valproic acid dose adjustment based on the current level.');
  else if(rec){
    if(rec.action==='維持') regimen.push(`Continue ${reg} ${f0(d.dose)} mg ${FREQ[d.freq]} (${f0(r.daily)} mg/day).${rec.en?' '+rec.en:''}`);
    else{
      if(rec.hold) regimen.push('Hold 1–2 doses given suspected toxicity with an estimated free concentration above range, then resume at the new dose.');
      regimen.push(`${ACT_EN[rec.action]}: ${reg} ${f0(d.dose)} mg → ${f0(rec.newPer)} mg ${FREQ[d.freq]} (${f0(r.daily)} → ${f0(rec.newDaily)} mg/day${d.wt?'; '+f1(rec.newDaily/d.wt)+' mg/kg/day':''})${rec.fixed?`, an approximately ${Math.round((1-rec.newDaily/r.daily)*100)}% reduction`:`, proportionally targeting a free concentration of ${f1(r.ftarget)} mg/L (maximum change ±50% per step)`}.${rec.en?' '+rec.en:''}`);
    }
  }
  if(regimen.length){P('Regimen');regimen.forEach(S);}
  P('Goal');
  S(`Free valproic acid ${flo}–${fhi} mg/L (target ≈ ${f1(r.ftarget)} mg/L); total ${tlo}–${thi} mg/L for reference only.`);
  S('Because free concentrations cannot be measured here, base dosing decisions primarily on clinical response (seizure control, mental status, tremor, ataxia), using the estimates as supportive data and accounting for the upper bound of the estimated range.');
  P('Next level');
  {
    const base=r.tDraw?new Date(r.tDraw):new Date(); base.setHours(0,0,0,0);
    const changed=rec&&rec.action&&rec.action!=='維持'&&rec.action!=='不調整';
    let add=null, why='';
    if(carb){why='1–2 weeks after carbapenem discontinuation';}
    else if(changed){add=4;why='day 4 after the dose change, at steady state';}
    else if(d.days!=null&&d.days<3){add=4-d.days;why='day 4 of the current regimen, at steady state';}
    else {add=7;why='in about 1 week for a stable regimen; sooner if albumin changes or symptoms develop';}
    const dt2=add!=null?(()=>{const x=new Date(base);x.setDate(x.getDate()+add);return `${x.getFullYear()}/${pad(x.getMonth()+1)}/${pad(x.getDate())}`})():'';
    S(`${dt2?dt2+' ('+why+')':why.charAt(0).toUpperCase()+why.slice(1)}: obtain a total valproic acid trough within 1 h before the next dose, together with serum albumin and BUN, to re-estimate the free concentration.`);
  }
  P('Monitoring');
  S('Laboratory: serum ammonia (especially with altered mental status), platelet count, and liver function (aminotransferases, bilirubin) at least weekly during hospitalization; more often if abnormal.');
  S('Clinical: mental status, somnolence, tremor, ataxia, and seizure frequency.');
  const saf=[];
  if(d.nh3!=null&&d.nh3>NH3_ULN&&r.sx.some(s=>/意識|嗜睡/.test(s))) saf.push('Possible valproate-induced hyperammonemic encephalopathy: consider L-carnitine per institutional protocol and dose reduction or interruption of valproic acid.');
  if(d.plt!=null&&d.plt<100) saf.push('Thrombocytopenia: consider dose reduction, assess coagulation before invasive procedures, and trend platelet counts.');
  if(d.alt!=null&&d.alt>120) saf.push('ALT > 3 times the upper limit of normal: recommend discontinuing valproic acid and switching to an alternative antiseizure medication.');
  if(chk('ltg')) saf.push('Lamotrigine: confirm the dose has been reduced for concomitant valproic acid; monitor for rash.');
  if(chk('pht')) saf.push('Phenytoin: interpret phenytoin levels with albumin correction as well.');
  if(chk('tpm')) saf.push('Topiramate: monitor serum ammonia.');
  if(chk('asa')||chk('asahi')) saf.push('Aspirin: may increase the free fraction in hypoalbuminemia; reassess the indication.');
  if((d.bun!=null&&d.bun>=51.05)||chk('esrd')) saf.push('Renal impairment / dialysis: the free fraction is increased; interpret using the upper bound of the estimates. Monitor seizure control on dialysis days and give doses after dialysis if needed.');
  if(d.sex==='F'&&d.age!=null&&d.age>=12&&d.age<=50) saf.push('Woman of childbearing potential: confirm she is not pregnant and is using effective contraception, and consider long-term alternatives (TFDA warning on valproate reproductive toxicity; not recommended in pregnancy).');
  if(saf.length){P('Safety');saf.forEach(S);}
  P('Follow-up');
  S('Pharmacy will continue to follow and will reassess when the next level and laboratory results are available. Please contact the Pharmaceutical Care Section with any questions.');
  if(cited.length){
    L.push('');
    L.push('References:');
    cited.forEach((k,i)=>L.push(`${i+1}. ${REFS[k]}`));
  }
  L.push('');
  L.push('This evaluation is intended to support the care team; please apply clinical judgment.');
  return L.join('\n').replace(/\bTVPA\b/g,'total valproic acid').replace(/\bVPA\b/g,'valproic acid');
}

 const r=compute();
 const flags=buildFlags(r);
 return {r:r,flags:flags,rec:doseRec(r),soap:soap(r,flags)};
}
root.VPAEngine={evaluate:evaluate,SX_DEF:SX_DEF,SX_ORDER:SX_ORDER};
})(typeof window!=='undefined'?window:globalThis);
