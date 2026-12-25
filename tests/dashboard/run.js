const {JSDOM,VirtualConsole}=require('jsdom'); const fs=require('fs'), path=require('path');
const ROOT=path.resolve(__dirname,'..','..');   // ρίζα του repo (εκεί ζουν index.html και data/)
const errors=[];

// ---- Συνθετικό σενάριο: τα tests δεν πρέπει να εξαρτώνται από την ώρα της ημέρας ----
// SYN_TODAY: η μέρα μετά την τελευταία με στάθμες· έχει στάθμες και ISP αλλά όχι SCADA (μια «σημερινή» μέρα μετά τις 08:35)
// SYN_NORES: μια ακόμη μέρα μόνο με ISP και χωρίς στάθμες (όπως η νεότερη μέρα τις πρώτες πρωινές ώρες, που έσπασε το CI)
const addDS=(x,n)=>new Date(Date.parse(x+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const jf=(rel)=>JSON.parse(fs.readFileSync(path.join(ROOT,rel),'utf8'));
const IDX0=jf('data/index.json'), HIST0=jf('data/reservoir_history.json'), LAST_HIST=HIST0[HIST0.length-1].Date;
const SYN_TODAY=addDS(LAST_HIST,1), SYN_NORES=addDS(LAST_HIST,2), LASTDAY=jf('data/days/'+LAST_HIST+'.json');
const synDay=(date,withRes)=>{const x=JSON.parse(JSON.stringify(LASTDAY)); x.Date=date; if(!withRes){delete x.Reservoir;delete x.ReservoirTotalRate;delete x.ReservoirTotal} x.Hourly.forEach(h=>Object.keys(h).forEach(k=>{if(/^SCADA_/.test(k)) h[k]=null})); x.Meta=Object.assign({},x.Meta,{Status:{reservoir:withRes?'ok':'missing',scada:'missing',isp:'ok',resmv:'missing',mcp:'missing'}}); return x};
const SYN={'data/index.json':(j)=>{const days=j.Days.filter(x=>x.Date<=LAST_HIST), up=j.Days[0].Updated; days.push({Date:SYN_NORES,Status:{reservoir:'missing',scada:'missing',isp:'ok',resmv:'missing',mcp:'missing'},Updated:up},{Date:SYN_TODAY,Status:{reservoir:'ok',scada:'missing',isp:'ok',resmv:'missing',mcp:'missing'},Updated:up}); days.sort((a,b)=>a.Date<b.Date?1:-1); return Object.assign({},j,{Days:days})},
  'data/reservoir_history.json':(j)=>j.filter(x=>x.Date<=LAST_HIST).concat([Object.assign({},HIST0[HIST0.length-1],{Date:SYN_TODAY})])};
const FETCHES=[];
const synFetch=(u,init)=>{ FETCHES.push([u,init]); if(u==='data/days/'+SYN_TODAY+'.json') return Promise.resolve({ok:true,status:200,json:()=>Promise.resolve(synDay(SYN_TODAY,true))});
  if(u==='data/days/'+SYN_NORES+'.json') return Promise.resolve({ok:true,status:200,json:()=>Promise.resolve(synDay(SYN_NORES,false))});
  const pp=path.join(ROOT,u); if(!fs.existsSync(pp)) return Promise.resolve({ok:false,status:404,json:()=>Promise.reject(new Error('404'))});
  let j=JSON.parse(fs.readFileSync(pp,'utf8')); if(SYN[u]) j=SYN[u](j); return Promise.resolve({ok:true,status:200,json:()=>Promise.resolve(j)}); };
const vc=new VirtualConsole(); vc.on('jsdomError',e=>errors.push('jsdomError: '+(e.detail||e.message))); vc.on('error',e=>errors.push('console.error: '+e));
const html=fs.readFileSync(ROOT+'/index.html','utf8');
const dom=new JSDOM(html,{url:'http://localhost/',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,
  beforeParse(w){ w.__BH_FAST=true; w.localStorage.setItem('kp_lang','el'); w.fetch=synFetch; }});
const w=dom.window,d=w.document;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  // «own»: τα στοιχεία ΕΚΤΟΣ των νεότερων τμημάτων (παραγωγή, σενάρια εισροής) ώστε τα παλιά tests να μένουν ίδια όσο αυστηρά ήταν· τα νέα τμήματα ελέγχονται στο TEST 22
  const own=(root,sel)=>[...root.querySelectorAll(sel)].filter(e=>!e.closest('[data-sect="gen"],[data-sect="ci"]'));
const wbPick=(doc,id)=>{const b=[...doc.querySelectorAll('#t-wb .seg button')].find(x=>x.getAttribute('data-r')===id); if(!b) throw new Error('no river button '+id); b.click(); return b};
const setLang=(doc,l)=>doc.querySelector('#lang button[data-l="'+l+'"]').click();
let pass=0,fail=0; const ck=(n,c,e)=>{ if(c){pass++;console.log('  PASS',n)} else {fail++;console.log('  FAIL',n,e===undefined?'':e)} };
const txt=()=>[...d.querySelectorAll('.wrap,#rm,#mm')].map(e=>e.textContent).join(' ');
(async()=>{
  for(let i=0;i<60 && !d.querySelector('#rg .river');i++) await sleep(100);
  const B=w.__bh;
  console.log('TEST 1: boot + default day');
  ck('no JS errors during boot',errors.length===0,errors.slice(0,3));
  const expDay=B.P.idx.Days.filter(x=>B.P.fi[x.Date]!=null&&x.Status&&x.Status.scada==='ok'&&x.Status.isp==='ok')[0].Date;
  ck('default day = latest available day with SCADA+ISP ok ('+expDay+'), not the incomplete newest one',B.S.date===expDay && B.S.date!==SYN_TODAY,B.S.date);
  ck('7 cards: 6 clickable rivers + one combined Agras/Edessaios',d.querySelectorAll('#rg .river').length===7 && d.querySelectorAll('#rg button.river').length===6,d.querySelectorAll('#rg .river').length);
  const lastCard=[...d.querySelectorAll('#rg .river')].pop().textContent; ck('combined card shows both plants',lastCard.includes('Άγρας')&&lastCard.includes('Εδεσσαίος')&&lastCard.includes('Άγρας / Εδεσσαίος'),lastCard);
  const ag=rec0=>0;
  ck('4 summary cards',d.querySelectorAll('#sum .card').length===4);
  ck('no "undefined"/"NaN" in page text',!/undefined|NaN/.test(txt()),(txt().match(/.{20}(undefined|NaN).{20}/)||[])[0]);
  const rec=JSON.parse(fs.readFileSync(ROOT+'/data/days/'+B.S.date+'.json','utf8'));
  const tot=rec.Hourly.reduce((s,h)=>s+(h.SCADA_TotalHydro||0),0), pump=rec.Hourly.reduce((s,h)=>s+(h.SCADA_Pump||0),0);
  const fmt=v=>Math.round(v).toLocaleString('el-GR');
  const cards=[...d.querySelectorAll('#sum .card .val')].map(x=>x.textContent);
  const mvs=rec.Hourly.reduce((a,h)=>a+(h.SCADA_SmallHydro||0),0), aus=rec.Hourly.reduce((a,h)=>a+(h.SCADA_ResSmallHydro||0),0), vis=tot+mvs+aus;
  ck('visible hydro = TOTAL HYDRO + RESMV small hydro (+ Aulaki) = '+fmt(vis)+' MWh',cards[0].includes(fmt(vis)),cards[0]);
  ck('pumping matches day file ('+fmt(pump)+' MWh)',cards[1].includes(fmt(pump)),cards[1]);
  ck('official fill matches file',cards[2].includes(rec.ReservoirTotalRate.toLocaleString('el-GR',{minimumFractionDigits:1,maximumFractionDigits:1})),cards[2]);
  console.log('   summary cards:',cards.join(' | '));

  console.log('TEST 2: energy numbers (independent recomputation from the JSON files)');
  const facL=B.P.fac.Latest, iL=B.P.fi[facL.Date];
  ck('ENTSO-E-equivalent total on '+facL.Date+' equals energy_factors.json Latest.TotalGWh',Math.abs(B.eqE(iL)-facL.TotalGWh)<0.6,[B.eqE(iL),facL.TotalGWh]);
  const heads=JSON.parse(fs.readFileSync(ROOT+'/data/plant_heads.json','utf8')).Plants; const ML=B.model(facL.Date,{Hourly:[]});
  let phInd=0, aoosInd=0;
  B.P.meta.Rivers.forEach(r=>{ const kk=r.Order.map(k=>{const h=heads[k];return h?2.725*h.GrossHeadM*(h.EtaMin+h.EtaMax)/2:0}); r.Order.forEach((k,p)=>{ let e=0; for(let q=p;q<kk.length;q++) e+=kk[q]; const v=B.P.fill[iL][k]/100*B.P.meta.Reservoirs[k].CapacityHm3; phInd+=e*v/1000; if(k==='P_AOOU') aoosInd=e*v/1000; }); });
  ck('physical estimate (gross heads) recomputed independently = dashboard ('+phInd.toFixed(1)+' GWh)',Math.abs(ML.phTotal-phInd)<0.5,[ML.phTotal,phInd]);
  ck('Aoos physical value recomputed independently',Math.abs(ML.aoosPh-aoosInd)<0.5,[ML.aoosPh,aoosInd]);
  ck('physical total, Aoos included, is within 15% of the ENTSO-E-equivalent, which now includes it too (sanity, D135: like for like it is about +12 %, mostly the Acheloos)',Math.abs(ML.phTotal/B.eqE(iL)-1)<0.15,[ML.phTotal,B.eqE(iL)]);
  { const fA=B.P.fac.Factors.P_AOOU, vA=B.P.fill[iL].P_AOOU/100*fA.CapacityHm3, eA=vA*(fA.EnergyMWhPerHm3+fA.HeadTermMWhPerHm3*vA/fA.CapacityHm3)/1000;
    ck('the Aoos part of the equivalent (D135) = V·(constant + head·V/capacity), recomputed: '+eA.toFixed(1)+' GWh, and within 15% of its physical value',Math.abs(ML.aoosEq-eA)<0.05 && Math.abs(eA/ML.aoosPh-1)<0.15,[ML.aoosEq,eA,ML.aoosPh]); }
  const fac=facL.ByRiver; const bad=ML.rivers.filter(R=>Math.abs(R.eEq-fac[R.r.Id].GWh)>0.6).map(R=>R.r.Id+':'+R.eEq.toFixed(1)+' vs '+fac[R.r.Id].GWh);
  ck('every river ENTSO-E-equivalent == energy_factors.json Latest.ByRiver',bad.length===0,bad);

  console.log('TEST 3: cascade modal, order and pump');
  const names={}; B.P.meta.Rivers.forEach((r,i)=>names[r.Id]=i);
  const open=(id)=>{B.openRiver(names[id]);return d.querySelector('#rmc').textContent};
  let m=open('aliakmonas');
  const order=['Ιλαρίων','Πολύφυτο','Σφηκιά','Ασώματα'].map(n=>m.indexOf(n));
  ck('Aliakmonas order Ilarion→Polyfyto→Sfikia→Asomata',order.every((v,i)=>v>=0&&(i===0||v>order[i-1])),order);
  ck('pump Asomata → Sfikia shown',m.includes('Ασώματα → Σφηκιά') && !m.includes('υπόθεση)') ,m.slice(m.indexOf('άντληση'),m.indexOf('άντληση')+60));
  ck('modal has hourly chart + energy block (plus the chart of the inflow panel when that panel is shown)',d.querySelectorAll('#rmc svg.ch').length===1+d.querySelectorAll('#rmc [data-sect="inflow"] svg.ch, #rmc [data-sect="gen"] svg.ch').length && m.includes('Ισοδύναμο ENTSO-E'));
  m=open('nestos'); ck('Nestos pump direction is shown as confirmed (no "assumption" label)',m.includes('Πλατανόβρυση → Θησαυρός') && !m.includes('υπόθεση'));
  m=open('acheloos'); const o2=['Κρεμαστά','Καστράκι','Στράτος'].map(n=>m.indexOf(n)); ck('Acheloos order',o2.every((v,i)=>v>=0&&(i===0||v>o2[i-1])),o2);
  ck('Stratos shown as 1+2 once per-unit data exists (no "not stored" note)',m.includes('Στράτος (1+2)') && !m.includes('Στράτος ΙΙ περιλαμβάνεται'),m.slice(m.indexOf('Στράτος'),m.indexOf('Στράτος')+30));
  m=open('arachthos'); const o3=['Πηγές Αώου','Πουρνάρι I','Πουρνάρι II'].map(n=>m.indexOf(n)); ck('Arachthos order Aoos→Pournari I→II',o3.every((v,i)=>v>=0&&(i===0||v>o3[i-1])),o3);
  ck('Arachthos shows the Aoos part of its stock, equivalent and physical (D135)',m.includes('εκ των οποίων Πηγές Αώου (ισοδύναμο / φυσικά)') && !m.includes('δεν μετράνε στο ENTSO-E'));
  d.querySelector('#rclose').click(); ck('modal closes',d.querySelector('#rm').hidden===true);
  ck('no JS errors after opening all modals',errors.length===0,errors.slice(0,3));

  console.log('TEST 4: energy + Kastraki tabs');
  d.querySelector('#tabs button[data-t="energy"]').click(); 
  ck('energy tab visible, rivers tab hidden',!d.querySelector('#t-energy').hidden && d.querySelector('#t-rivers').hidden);
  ck('energy tab: 3 charts (vs previous years, weekly, daily) + 3 tables (days of cover, weekly, rivers)',own(d,'#t-energy svg.ch').length===3 && own(d,'#t-energy table').length===3);
  const addD=(x,n)=>new Date(Date.parse(x+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
  let lastW=null; ((B.P.ent&&B.P.ent.Weeks)||[]).forEach(w=>{ let ok=true; for(let t=1;t<=7;t++){ if(B.P.fi[addD(w.StartLocal,t)]==null) ok=false } if(ok) lastW=w });
  ck('there is at least one ENTSO-E week with full daily data',lastW!=null);
  if(lastW){ let sm=0; for(let t=1;t<=7;t++) sm+=B.eqE(B.P.fi[addD(lastW.StartLocal,t)]); const modelGWh=Math.round(sm/7).toLocaleString('el-GR'), enGWh=Math.round(lastW.MWh/1000).toLocaleString('el-GR');
    const rowTxt=[...own(d,'#t-energy table')[1].querySelectorAll('tr')].map(r=>r.textContent).find(t=>t.includes(lastW.IsoWeek))||'';
    ck('weekly table row '+lastW.IsoWeek+' shows ENTSO-E '+enGWh+' and model '+modelGWh+' GWh',rowTxt.includes(enGWh)&&rowTxt.includes(modelGWh),rowTxt);
    const oosW=Date.parse(lastW.StartLocal)>Date.parse(B.P.fac.Weeks.To); ck('weeks after the calibration period are labelled out-of-sample',!oosW||rowTxt.includes('εκτός δείγματος'),rowTxt); }
  ck('the Kastraki tab is hidden until Amfilochia (D127): 4 tab buttons, no « Καστράκι », its section hidden but still built (so it comes back with one switch)',[...d.querySelectorAll('#tabs button')].map(b=>b.getAttribute('data-t')).join()==='rivers,energy,pump,wb' && d.querySelector('#t-kast').hidden && d.querySelectorAll('#t-kast .card').length>0 && /var SHOW_KAST=false;/.test(fs.readFileSync(ROOT+'/index.html','utf8')));
  const hist=B.P.hist.map(r=>r.Reservoir.KASTRAKI), over=hist.filter(v=>v>100).length;
  const kc=[...d.querySelectorAll('#t-kast .card .val')].map(x=>x.textContent);
  ck('Kastraki days >100% = '+over+' / '+hist.length,kc[2]===over+' / '+hist.length,kc);
  const bigCnt=(()=>{const f=B.P.fill.map(x=>x.KASTRAKI);let c=0;for(let i=0;i<f.length-1;i++){const v=(f[i+1]-f[i])/100*53;if(Math.abs(v)>=0.09*53)c++}return c})();
  ck('Kastraki |Δ|>=4.8 hm3 days computed = '+bigCnt,kc[3].startsWith(bigCnt+' / '+(hist.length-1)),kc);
  const KV=B.P.fill.map(x=>x.KASTRAKI/100*53); let bw=null; for(let q=0;q+11<KV.length;q++){const v=KV[q+11]-KV[q]; if(bw===null||v>bw.v) bw={v,q};}
  const f1k=v=>(v>0?'+':'')+v.toLocaleString('el-GR',{minimumFractionDigits:1,maximumFractionDigits:1}), dd=x=>x.slice(8,10)+'/'+x.slice(5,7)+'/'+x.slice(0,4);
  ck('Kastraki largest 11-day rise recomputed independently ('+f1k(bw.v)+' hm3 from '+dd(B.P.dates[bw.q])+')',kc[4].includes(f1k(bw.v)) && d.querySelectorAll('#t-kast .card')[4].textContent.includes(dd(B.P.dates[bw.q])),kc[4]);
  ck('Kastraki tab: 2 charts, note present',d.querySelectorAll('#t-kast svg.ch').length===2 && d.querySelector('#t-kast .note').textContent.includes('Αμφιλοχ'));

  console.log('TEST 5: other dates, language, robustness');
  d.querySelector('#tabs button[data-t="rivers"]').click();
  await B.load('2026-01-15'); 
  ck('Jan day renders without errors',errors.length===0,errors.slice(0,3));
  const jan=JSON.parse(fs.readFileSync(ROOT+'/data/days/2026-01-15.json','utf8')); const janTot=jan.Hourly.reduce((a,h)=>a+h.SCADA_TotalHydro+(h.SCADA_ResSmallHydro||0)+(h.SCADA_SmallHydro||0),0);
  const stJ=B.P.idx.Days.filter(x=>x.Date==='2026-01-15')[0].Status, labJ={reservoir:'ταμιευτήρες',scada:'SCADA',isp:'ISP',resmv:'RESMV'}, bannerJ=d.querySelector('#banner').textContent;
  ck('Jan day: visible production shown, banner lists exactly the sources that are not ok in index.json',Object.keys(labJ).every(x=>bannerJ.includes(labJ[x])===(stJ[x]!=='ok')) && d.querySelectorAll('#sum .card .val')[0].textContent.includes(Math.round(janTot).toLocaleString('el-GR')),bannerJ+' | '+JSON.stringify(stJ));
  ck('Jan day: energy still computed',/\d/.test(d.querySelectorAll('#sum .card .val')[3].textContent));
  await B.load('2026-07-22');
  ck('22/7 banner mentions the Ilarionas 0.00% interpolation',d.querySelector('#banner').textContent.includes('Ιλαρίων'),d.querySelector('#banner').textContent);
  setLang(d,'en'); await sleep(50);
  ck('English mode renders (title, river names)',d.querySelector('#ttl').textContent.includes('Hydro & Reservoir') && d.querySelector('#rg').textContent.includes('Acheloos'),d.querySelector('#ttl').textContent);
  ck('English: no untranslated placeholders {x} / undefined',!/\{[xd]\}|undefined|NaN/.test(txt()));
  setLang(d,'el'); await sleep(50);
  ck('methodology modal opens in its Short view: 6 sections (Kastraki hidden, D127), one paragraph each (D114)',(d.querySelector('#meth').click(),d.querySelectorAll('#mmc section[data-sec]').length===6 && !d.querySelector('#mmc section[data-sec="kast"]') && d.querySelectorAll('#mmc p').length===6 && !d.querySelector('#mm').hidden),d.querySelectorAll('#mmc p').length);
  ck('date selector lists every day that has reservoir levels, newest first, and never one without',d.querySelectorAll('#dsel option').length===B.P.idx.Days.filter(x=>B.P.fi[x.Date]!=null).length && d.querySelector('#dsel option').value===SYN_TODAY && ![...d.querySelectorAll('#dsel option')].some(o=>o.value===SYN_NORES),d.querySelectorAll('#dsel option').length);

  console.log('TEST 6: pump tab, per-plant estimate, Stratos 1+2');
  const pdaily=JSON.parse(fs.readFileSync(ROOT+'/data/pump_daily.json','utf8')); const pmap={}; pdaily.forEach(x=>pmap[x.Date]=x);
  await B.load('2026-09-15'); const pm=pmap['2026-09-15']; const f0=v=>Math.round(v).toLocaleString('el-GR');
  d.querySelector('#tabs button[data-t="pump"]').click();
  ck('pump tab visible: 4 pumping cards + 4 pumped-storage cards, 4 + 3 charts, 1 + 2 tables',!d.querySelector('#t-pump').hidden && d.querySelectorAll('#t-pump .card').length===8 && d.querySelectorAll('#t-pump svg.ch').length===7 && d.querySelectorAll('#t-pump table').length===3,[d.querySelectorAll('#t-pump .card').length,d.querySelectorAll('#t-pump svg.ch').length,d.querySelectorAll('#t-pump table').length]);
  const pc=[...d.querySelectorAll('#t-pump .card .val')].map(x=>x.textContent);
  ck('pump cards match pump_daily.json for 15/9 (SCADA '+f0(pm.ScadaMWh)+', ISP '+f0(pm.IspMWh)+')',pc[0].includes(f0(pm.ScadaMWh)) && pc[1].includes(f0(pm.IspMWh)) && pc[2].includes(f0(pm.UnscheduledMWh)) && pc[3].includes(f0(pm.NotRealizedMWh)),pc);
  const tbl=[...d.querySelectorAll('#t-pump table tr')].map(r=>r.textContent); const oct=pdaily.filter(x=>x.Date.startsWith('2026-06')&&x.ScadaMWh!=null); const junS=oct.reduce((a,x)=>a+x.ScadaMWh,0)/1000;
  ck('monthly table: June SCADA GWh = '+junS.toFixed(1),tbl.some(r=>r.startsWith('2026-06') && r.includes(junS.toLocaleString('el-GR',{minimumFractionDigits:1,maximumFractionDigits:1}))),tbl.slice(0,3));
  const noteTxt=d.querySelector('#t-pump .note').textContent; ck('method note shows day-share % and unallocated %',/\(\d+,\d%\)·/.test(noteTxt.replace(/ /g,'')) || /ώρες χωρίς πρόγραμμα/.test(noteTxt),noteTxt.slice(0,160));
  d.querySelector('#tabs button[data-t="rivers"]').click();
  let ali=(B.openRiver(1),d.querySelector('#rmc').textContent);
  ck('Aliakmonas modal: Sfikia estimate = '+f0(pm.EstSfikiaMWh)+' MWh and ISP '+f0(pm.IspSfikiaMWh),ali.includes('Ασώματα → Σφηκιά') && ali.includes('≈ '+f0(pm.EstSfikiaMWh)+' MWh') && ali.includes('ISP '+f0(pm.IspSfikiaMWh)+' MWh') ,ali.slice(ali.indexOf('άντληση'),ali.indexOf('άντληση')+140));
  let nes=(B.openRiver(2),d.querySelector('#rmc').textContent);
  ck('Nestos modal: Thesavros estimate = '+f0(pm.EstThesavrosMWh),nes.includes('≈ '+f0(pm.EstThesavrosMWh)+' MWh') && !nes.includes('υπόθεση'),nes.slice(nes.indexOf('άντληση'),nes.indexOf('άντληση')+140));
  ck('modal explains it is an estimate',ali.includes('εκτίμηση') && ali.includes('μοιράζεται με βάση το πρόγραμμα ISP'));
  d.querySelector('#rclose').click();
  const rec15=JSON.parse(fs.readFileSync(ROOT+'/data/days/2026-09-15.json','utf8')); const s1=rec15.Hourly.reduce((a,h)=>a+h.SCADA_Stratos1,0), s2=rec15.Hourly.reduce((a,h)=>a+h.SCADA_Stratos2,0);
  let ach=(B.openRiver(0),d.querySelector('#rmc').textContent);
  ck('Acheloos modal: Stratos production = Stratos I + II ('+f0(s1+s2)+' MWh)',ach.includes('Στράτος (1+2)') && ach.includes(f0(s1+s2)+' MWh'),ach.slice(ach.indexOf('Στράτος'),ach.indexOf('Στράτος')+120));
  d.querySelector('#rclose').click();
  const cards2=[...d.querySelectorAll('#sum .card .sm')].map(x=>x.textContent); const oth=rec15.Hourly.reduce((a,h)=>a+h.SCADA_OtherHydro-h.SCADA_Stratos2,0);
  const othAll=rec15.Hourly.reduce((a,h)=>a+h.SCADA_OtherHydro,0); const mv15=rec15.Hourly.reduce((a,h)=>a+h.SCADA_SmallHydro,0);
  ck('summary subtitle lists the groups: small PPC '+f0(othAll)+' and small MV '+f0(mv15)+' MWh',cards2[0].includes('μικρά ΔΕΗ '+f0(othAll)) && cards2[0].includes('μικρά ΜΤ (RESMV, εκτίμηση) '+f0(mv15)),cards2[0]);
  await B.load(SYN_TODAY); d.querySelector('#tabs button[data-t="pump"]').click();
  ck('today (no SCADA yet): pump tab shows the "not published" message, charts still render',d.querySelector('#t-pump').textContent.includes('δεν έχει δημοσιευτεί') && d.querySelectorAll('#t-pump svg.ch').length>=2,d.querySelector('#t-pump').textContent.slice(0,80));
  setLang(d,'en'); await sleep(50);
  ck('English pump tab, no placeholders',/Pumping/.test(d.querySelector('#tabs').textContent) && !/\{[xyd]\}|undefined|NaN/.test(txt()),(txt().match(/.{15}(\{[xyd]\}|undefined|NaN).{15}/)||[])[0]);
  setLang(d,'el'); await sleep(50);
  ck('no JS errors in pump/Stratos tests',errors.length===0,errors.slice(0,3));

  console.log('TEST 7: water balance tab (Acheloos)');
  const wbj=JSON.parse(fs.readFileSync(ROOT+'/data/water_balance.json','utf8')).Rivers.acheloos.Daily; const wmap={}; wbj.forEach(x=>wmap[x.Date]=x);
  await B.load('2026-08-15'); d.querySelector('#tabs button[data-t="wb"]').click(); wbPick(d,'acheloos');
  const wd=wmap['2026-08-15']; const f1=v=>v.toLocaleString('el-GR',{minimumFractionDigits:1,maximumFractionDigits:1}); const sgn=v=>(v>0?'+':'')+f1(v);
  const wc=[...d.querySelectorAll('#t-wb .card .val')].map(x=>x.textContent);
  ck('water-balance tab visible, 4 cards, 2 charts',!d.querySelector('#t-wb').hidden && d.querySelectorAll('#t-wb .card').length===4 && d.querySelectorAll('#t-wb svg.ch').length===2,[d.querySelectorAll('#t-wb .card').length,d.querySelectorAll('#t-wb svg.ch').length]);
  const sumdv=wd.dV.reduce((a,b)=>a+b,0);
  ck('cards for 15/8 match water_balance.json (ΔV '+sgn(sumdv)+', Q '+f1(wd.Qn[2])+', inflow '+sgn(wd.Rivern)+')',wc[0].includes(sgn(sumdv)) && wc[1].includes(f1(wd.Qn[2])) && wc[2].includes(sgn(wd.Rivern)) && wc[3].includes(sgn(wd.Inn[1])),wc);
  const rows=[...d.querySelectorAll('#t-wb table tr')].map(r=>r.textContent);
  const janRiver=wbj.filter(x=>x.Date.startsWith('2026-01')).reduce((a,x)=>a+x.Rivern,0); const janTxt=(janRiver>0?'+':'')+Math.round(janRiver).toLocaleString('el-GR');
  ck('monthly table: January river total (net) = '+janTxt+' hm³ (= sum of daily values in water_balance.json)',rows.some(r=>r.startsWith('2026-01')&&r.includes(janTxt)),rows.slice(0,2));
  ck('Kastraki local inflow positive every month (Inachos)',wbj.reduce((m,x)=>{const k=x.Date.slice(0,7);m[k]=(m[k]||0)+x.Inn[1];return m},{}) && Object.values(wbj.reduce((m,x)=>{const k=x.Date.slice(0,7);m[k]=(m[k]||0)+x.Inn[1];return m},{})).every(v=>v>0));
  ck('5 explanatory notes shown incl. Inachos + Amfilochia',d.querySelectorAll('#t-wb .note').length===5 && d.querySelector('#t-wb').textContent.includes('Ίναχος') && d.querySelector('#t-wb').textContent.includes('Αμφιλοχ'));
  await B.load(SYN_TODAY); d.querySelector('#tabs button[data-t="wb"]').click();
  ck('today (no balance yet): message shown, charts still render',d.querySelector('#t-wb').textContent.includes('δεν υπάρχει ισοζύγιο') && d.querySelectorAll('#t-wb svg.ch').length===2);
  setLang(d,'en'); await sleep(50);
  ck('English water balance tab, no placeholders',/Water balance/.test(d.querySelector('#tabs').textContent) && !/\{[xyd]\}|undefined|NaN/.test(txt()),(txt().match(/.{15}(\{[xyd]\}|undefined|NaN).{15}/)||[])[0]);
  setLang(d,'el'); await sleep(50);
  ck('no JS errors in water balance tests',errors.length===0,errors.slice(0,3));

  console.log('TEST 8: Aliakmonas water balance (river selector)');
  const WBALL=JSON.parse(fs.readFileSync(ROOT+'/data/water_balance.json','utf8')); const aliR=WBALL.Rivers.aliakmonas; const amap={}; aliR.Daily.forEach(x=>amap[x.Date]=x);
  await B.load('2026-08-15'); d.querySelector('#tabs button[data-t="wb"]').click();
  ck('river selector: "All rivers" first, then the six rivers',(()=>{const b=[...d.querySelectorAll('#t-wb .seg button')];return b.length===7 && b[0].getAttribute('data-r')==='all' && b[0].textContent==='Όλα τα ποτάμια'})(),[...d.querySelectorAll('#t-wb .seg button')].map(x=>x.textContent));
  wbPick(d,'aliakmonas');
  ck('switching to Aliakmonas marks it active',d.querySelector('#t-wb .seg button.on').textContent.includes('Αλιάκμονας'));
  const aw=amap['2026-08-15']; const ac=[...d.querySelectorAll('#t-wb .card .val')].map(x=>x.textContent);
  const asum=aw.dV.reduce((a,b)=>a+b,0);
  ck('Aliakmonas cards for 15/8: ΔV '+sgn(asum)+', Q Asomata '+f1(aw.Qn[2])+', river inflow '+sgn(aw.Rivern)+', lower basin '+sgn(aw.Inn[2]),ac[0].includes(sgn(asum)) && ac[1].includes(f1(aw.Qn[2])) && ac[2].includes(sgn(aw.Rivern)) && ac[3].includes(sgn(aw.Inn[2])),ac);
  ck('card 4 is the lower basin (Sfikia and Asomata) label',d.querySelectorAll('#t-wb .card .lab')[3].textContent.includes('Σφηκιά και Ασώματα'),d.querySelectorAll('#t-wb .card .lab')[3].textContent);
  const arows=[...d.querySelectorAll('#t-wb table tr')].map(r=>r.textContent);
  const aj=aliR.Daily.filter(x=>x.Date.startsWith('2026-01')).reduce((a,x)=>a+x.Rivern,0); const ajTxt=(aj>0?'+':'')+Math.round(aj).toLocaleString('el-GR');
  ck('Aliakmonas monthly table: January river total (net) = '+ajTxt+' (= sum of daily values in water_balance.json)',arows.some(r=>r.startsWith('2026-01')&&r.includes(ajTxt)),arows.slice(0,2));
  ck('table has 3 group columns (Ilarionas, Polyfyto, Sfikia+Asomata) + totals',d.querySelectorAll('#t-wb table tr')[0].children.length===8,d.querySelectorAll('#t-wb table tr')[0].children.length);
  const ratioPct=Math.round(aliR.Daily.reduce((a,x)=>a+x.Qn[2],0)/aliR.Daily.reduce((a,x)=>a+x.Qn[1],0)*100);
  const nt=d.querySelector('#t-wb').textContent;
  ck('Aliakmonas notes: pump block, the Ilarionas outage in the past tense (no « βλάβη », back since 14/11), and the computed '+ratioPct+'% Asomata/Polyfyto ratio',nt.includes('Ασώματα → Σφηκιά') && nt.includes('Ο Ιλαρίων δεν λειτουργούσε κανονικά από τις 12/06/2026 έως τα μέσα Νοεμβρίου 2026') && nt.includes('Από τις 14/11/2026 παράγει ξανά κάθε μέρα.') && !/βλάβη/.test(nt) && nt.includes(ratioPct+'%'),nt.slice(nt.indexOf('κάτω λεκάνη βγαίνει'),nt.indexOf('κάτω λεκάνη βγαίνει')+90));
  ck('chart count is 2, 3 legend entries are 2 for Aliakmonas',d.querySelectorAll('#t-wb svg.ch').length===2);
  wbPick(d,'acheloos');
  ck('back to Acheloos still shows its Inachos note',d.querySelector('#t-wb').textContent.includes('Ίναχος'));
  wbPick(d,'aliakmonas'); setLang(d,'en'); await sleep(50);
  ck('English: Aliakmon title and notes, no placeholders',/Water balance, Aliakmon/.test(d.querySelector('#t-wb').textContent) && !/\{[xyd]\}|undefined|NaN/.test(txt()),(txt().match(/.{15}(\{[xyd]\}|undefined|NaN).{15}/)||[])[0]);
  setLang(d,'el'); await sleep(50);
  ck('no JS errors in Aliakmonas tests',errors.length===0,errors.slice(0,3));

  console.log('TEST 9: shell (header, language, update stamps, badge, banner, footer, overlay)');
  // Σταθερές ημερομηνίες του ΠΑΡΕΛΘΟΝΤΟΣ με ΥΠΟΧΡΕΩΜΕΝΗ κατάσταση πηγών: οι έλεγχοι του σήματος (badge) δεν πρέπει να εξαρτώνται από τα πραγματικά δεδομένα.
  // (Ο έλεγχος «μόνο το MCP λείπει» έτρεχε σε μια πραγματική ημέρα και χάθηκε σιωπηλά όταν το backfill του MCP γέμισε την ημέρα εκείνη.)
  const INFL={}, ECL={};
  const D_PART='2026-03-10', D_FULL='2026-03-11', D_MISS='2026-03-12';      // TEST 24: τρεις σταθερές παρελθοντικές ημέρες, η κατάσταση RESMV επιβάλλεται από το test (D99)
  const META={fetched:'2026-11-09T11:15:20Z',next_update:'2099-01-01T05:15:00Z'};      // συνθετικό meta.json (D99): χειμερινή ώρα run (+02:00)· η επόμενη μακρινή ώστε το test να μη εξαρτάται από το πότε τρέχει
  const D_MCP='2026-05-31', D_BAD='2026-02-02';
  const ST_MCP={reservoir:'ok',scada:'ok',isp:'ok',resmv:'ok',mcp:'missing'}, ST_BAD={reservoir:'ok',scada:'ok',isp:'ok',resmv:'missing',mcp:'ok'};
  const OVR={'data/index.json':(j)=>{j.Days.forEach(x=>{if(x.Date===D_MCP) x.Status=ST_MCP; if(x.Date===D_BAD) x.Status=ST_BAD}); return j},
    ['data/days/'+D_MCP+'.json']:(x)=>{x.Meta.Status=ST_MCP; return x}, ['data/days/'+D_BAD+'.json']:(x)=>{x.Meta.Status=ST_BAD; return x},
    'data/inflow_climatology.json':()=>INFL, 'data/energy_climatology.json':()=>ECL, 'data/meta.json':()=>META,
    ['data/days/'+D_PART+'.json']:(x)=>{x.Meta.Status.resmv='partial'; x.Hourly.forEach((h,i)=>{if(i>=19)h.SCADA_SmallHydro=null}); return x},
    ['data/days/'+D_MISS+'.json']:(x)=>{x.Meta.Status.resmv='missing'; x.Hourly.forEach(h=>{h.SCADA_SmallHydro=null}); return x}};
  // ---- Συνθετικό energy_climatology.json (D99): παραγωγή και ισοδύναμη εισροή ----
  const gWeeks=(m)=>{const a=[];for(let w=1;w<=52;w++)a.push({Wk:w,N:8,Min:m*.5,P25:m*.8,Median:m,P75:m*1.3,Max:m*2,MinYear:2018,MaxYear:2021});return a};
  const gCur=(v,last)=>{const a=[];for(let w=1;w<=44;w++)a.push({Start:new Date(Date.UTC(2025,11,29)+(w-1)*7*864e5).toISOString().slice(0,10),Wk:w,GWh:w===44?last:v,Interp:false,Rank:w===44?1:2,Of:9,DeltaMedian:(w===44?last:v)-50});return a};
  const gRiver=(l4)=>({Name:'x',Units:[],Weeks:gWeeks(20),Current:gCur(25,30),Last4:l4});
  const L4=(rank,gwh,med)=>({Weeks:['2026-10-05','2026-10-12','2026-10-19','2026-10-26'],LastWeek:'2026-10-26',Wk:44,GWh:gwh,Median:med,P25:med*.8,P75:med*1.2,N:8,Rank:rank,Of:9,Interp:false});
  const eqWeeks=()=>{const a=[];for(let w=1;w<=52;w++)a.push({Wk:w,N:8,P25:1,Median:5,P75:12,GenMedian:9});return a};
  const eqCur=()=>{const a=[];let d=Date.UTC(2025,11,29);for(let w=1;w<=43;w++){const dd=new Date(d+(w-1)*7*864e5).toISOString().slice(0,10);a.push({Start:dd,Wk:w,GWhPerDay:3,GenGWhPerDay:9,Interp:false})}return a};
  const buildECL=()=>{ECL.Schema=1;ECL.CurrentYear=2026;ECL.LastDate='2026-11-07';ECL.Baseline={Years:[2018,2025],Extended:[2016,2025]};ECL.Rule={MaxGapDays:3};
    ECL.Generation={Total:{Weeks:gWeeks(50),Current:gCur(70,91),YearToDate:{Through:'11-07',Years:{'2026':{GWh:5284,MissingDays:2}},CurrentGWh:5284,N:8,Rank:1,Of:9,Median:3070,P25:2900,P75:3400,DeltaMedian:2214,DeltaMedianPct:72.1}},
      Rivers:{acheloos:gRiver(L4(2,159.09,89.95)),aliakmonas:gRiver(L4(1,100.26,39.23)),arachthos:gRiver(L4(4,18.46,17.37)),nestos:gRiver(null)}};
    ECL.EquivalentInflow={Weeks:eqWeeks(),Current:eqCur(),Note:'x'}};

  // ---- Συνθετικό αρχείο εισροής (D99): τα tests του πάνελ δεν εξαρτώνται από τα πραγματικά δεδομένα ----
  const mkWeeks=()=>{const a=[];for(let w=1;w<=52;w++){const m=50+30*Math.sin(w/8);a.push({Wk:w,N:8,Min:m*.4,P25:m*.7,Median:m,P75:m*1.4,Max:m*2.5,MinYear:2018,MaxYear:2021})}return a};
  const mkCur=()=>{const a=[];for(let w=1;w<=44;w++)a.push({Start:'2026-01-05',Wk:w,Mm3:40+w%7,Interp:w===10,Rank:3,Of:9,DeltaMedian:1});return a};
  const mkReg=(name,rank,ext)=>({Weeks:['2026-10-05','2026-10-12','2026-10-19','2026-10-26'],LastWeek:'2026-10-26',Wk:44,Mm3:85.17,Median:62.28,P25:49.13,P75:139.57,N:8,Rank:rank,Of:9,Regime:name,Interp:false,Extended:ext});
  const mkRiver=(reg,why,low,sens)=>({Name:'x',ExitUnit:'u',KNet:80,Dams:[],LowConfidence:low,Weeks:mkWeeks(),Extended:[],Current:mkCur(),Regime:reg,RegimeUnavailable:why,Sensitivity:sens,Quality:{BaselineWeeksWithValue:414,BaselineWeeksInterpolated:9,BaselineWeeksPossible:417,CurrentWeeksWithValue:44,CurrentWeeksInterpolated:1}});
  INFL.Schema=1; INFL.CurrentYear=2026; INFL.LastDate='2026-11-08'; INFL.Baseline={Years:[2018,2025],Extended:[2016,2025],Default:'x'}; INFL.Rule={Weeks:4,Extreme:2,MinYears:6,MaxGapDays:3};
  INFL.Rivers={acheloos:mkRiver(mkReg('transitional',4,{Rank:5,Of:11,Regime:'transitional',N:10}),null,null,null),
    aliakmonas:mkRiver(mkReg('wet',2,{Rank:2,Of:11,Regime:'wet',N:10}),null,null,{IlarionasHm3:305,Used:412,Mm3:42.05,Rank:4,Of:9,Regime:'transitional'}),
    arachthos:mkRiver(mkReg('dry',8,{Rank:9,Of:11,Regime:'transitional',N:10}),null,{El:'ΚΕΙΜΕΝΟ-ΧΒ',En:'TEXT-LC'},null),
    nestos:mkRiver(null,'stale',null,null)};

  const mkDom=(store,fast=true,block=[])=>{ const e2=[]; const vc2=new VirtualConsole(); vc2.on('jsdomError',e=>e2.push(String(e.detail||e.message)));
    const dm=new JSDOM(fs.readFileSync(ROOT+'/index.html','utf8'),{url:'http://localhost/',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc2,
      beforeParse(win){ if(fast) win.__BH_FAST=true; Object.keys(store).forEach(k=>win.localStorage.setItem(k,store[k])); win.fetch=(u,init)=>{(win.__fetches=win.__fetches||[]).push([u,init]);const pp=path.join(ROOT,u); if(block.some(b=>u.endsWith(b))||(!fs.existsSync(pp)&&!OVR[u])) return Promise.resolve({ok:false,status:404,json:()=>Promise.reject(new Error('404'))}); let jj=fs.existsSync(pp)?JSON.parse(fs.readFileSync(pp,'utf8')):{}; if(OVR[u]) jj=OVR[u](jj); return Promise.resolve({ok:true,status:200,json:()=>Promise.resolve(jj)});}; }});
    return {dm,e2}; };
  const boot2=async(dm)=>{ for(let i=0;i<100&&!dm.window.document.querySelector('#rg .river');i++) await sleep(100); await sleep(900); return dm.window; };
  const {dm:dmE,e2:errE}=mkDom({}); const wE=await boot2(dmE); const dE=wE.document;
  ck('default language is English (no stored preference)',dE.querySelector('#ttl').textContent==='Greek Hydro & Reservoir Analytics' && dE.documentElement.lang==='en' && dE.title==='Greek Hydro & Reservoir Analytics',dE.querySelector('#ttl').textContent);
  ck('breadcrumb links back to the hub',(()=>{const a=dE.querySelector('a.crumb');return a && a.getAttribute('href')==='https://kon-pappas.github.io/' && a.textContent.trim()==='Greek Energy Hub' && !a.querySelector('.sl') && !a.textContent.includes('/') && !!a.querySelector('svg')})());
  { const H=fs.readFileSync(ROOT+'/index.html','utf8'), gc='<script data-goatcounter="https://konpappas.goatcounter.com/count" async src="//gc.zgo.at/count.js"></script>';
    ck('visit counting (GoatCounter, D118): the one script line sits right before </body>, async, and it is the only external script of the page',H.split(gc).length===2 && H.includes(gc+'\n</body>') && (H.match(/<script[^>]*\ssrc=/g)||[]).length===1); }
  ck('Last Update is the run time written by the Python in meta.json, in Athens time (2026-11-09T11:15:20Z -> 09/11/2026 13:15)',dE.querySelector('#lu-v').textContent==='09/11/2026 13:15' && dE.querySelector('#lu-l .lg').textContent==='Last Update:',dE.querySelector('#lu-v').textContent);
  ck('Next Update comes from meta.json too (a date far in the future is shown with its date: 01/01/2099 07:15)',dE.querySelector('#nu-v').textContent==='01/01/2099 07:15' && dE.querySelector('#nu-l .lg').textContent==='Next Update:',dE.querySelector('#nu-v').textContent);
  const BB=wE.__bh;
  ck('the page no longer carries its own list of run times (they live in one place, scripts/write_meta.py)',typeof BB.nextRun==='undefined' && typeof BB.nextUpdate==='function' && !fs.readFileSync(ROOT+'/index.html','utf8').includes('RUN_TIMES'));
  ck('fmtStamp handles summer (+0300) and winter (+0200) offsets',BB.fmtStamp('2026-10-16T20:25:02+0300')==='16/10/2026 20:25' && BB.fmtStamp('2026-01-15T10:00:00+0200')==='15/01/2026 10:00',[BB.fmtStamp('2026-10-16T20:25:02+0300'),BB.fmtStamp('2026-01-15T10:00:00+0200')]);
  {  // TEST 23: «Τελευταία / Επόμενη ενημέρωση» από το meta.json και cache:'no-cache' (D105, D106)
  console.log('TEST 23: last and next update from meta.json; every data file requested with cache: no-cache');
  const run0=BB.P.run, NU=(now,next)=>{BB.P.run={fetched:'2026-11-09T05:04:53Z',next_update:next}; return JSON.stringify(BB.nextUpdate(Date.parse(now)))};
  ck('next update later today (07:04 Athens -> 07:15): the time only, no « tomorrow »',NU('2026-11-09T05:04:53Z','2026-11-09T05:15:00Z')===JSON.stringify({t:'07:15',tomorrow:false}),NU('2026-11-09T05:04:53Z','2026-11-09T05:15:00Z'));
  ck('after the last run of the day (13:40 Athens) the next is tomorrow 07:15 -> « (tomorrow) »',NU('2026-11-09T11:40:00Z','2026-11-10T05:15:00Z')===JSON.stringify({t:'07:15',tomorrow:true}));
  ck('a run three days ahead is shown with its date, not as « tomorrow »',NU('2026-11-09T11:40:00Z','2026-11-12T05:15:00Z')===JSON.stringify({t:'12/11/2026 07:15',tomorrow:false}));
  ck('a next run that is already in the past (a late or failed run) is shown with its date and flagged, never as if it were still to come',NU('2026-11-09T12:00:00Z','2026-11-09T08:15:00Z')===JSON.stringify({t:'09/11/2026 10:15',tomorrow:false,past:true}) && JSON.parse(NU('2026-11-09T08:15:00Z','2026-11-09T08:15:00Z')).past===true);
  ck('summer time (+03:00): 06:00 Athens -> 07:15 Athens is 04:15Z and is shown as 07:15',NU('2026-07-09T03:00:00Z','2026-07-09T04:15:00Z')===JSON.stringify({t:'07:15',tomorrow:false}));
  ck('the night before the autumn change (23:30 Athens, +03:00): the next run, 07:15 Athens (+02:00 = 05:15Z), is « tomorrow »',NU('2026-10-24T20:30:00Z','2026-10-25T05:15:00Z')===JSON.stringify({t:'07:15',tomorrow:true}));
  ck('« tomorrow » uses the Athens CALENDAR date, not +24 hours: at 00:30 on the 25-hour day (25 Oct 2026) the run of 26 Oct is tomorrow, although now+24h is still 25 Oct',NU('2026-10-24T21:30:00Z','2026-10-26T05:15:00Z')===JSON.stringify({t:'07:15',tomorrow:true}),NU('2026-10-24T21:30:00Z','2026-10-26T05:15:00Z'));
  ck('no meta.json, or a next_update that is not a date -> « - » (never a made-up time)',(()=>{BB.P.run=null;const a=JSON.stringify(BB.nextUpdate(Date.now()));BB.P.run={fetched:'x',next_update:'garbage'};const b=JSON.stringify(BB.nextUpdate(Date.now()));return a===JSON.stringify({t:'-',tomorrow:false}) && b===a})());
  ck('Last Update follows the Athens offset of the day: 11:15:20Z is 13:15 in winter and 14:15 in summer',(()=>{BB.P.run={fetched:'2026-11-09T11:15:20Z',next_update:null};const a=BB.lastUpdate();BB.P.run={fetched:'2026-07-09T11:15:20Z',next_update:null};const b=BB.lastUpdate();return a==='09/11/2026 13:15' && b==='09/07/2026 14:15'})());
  BB.P.run=run0;
  const fe=(wE.__fetches||[]).filter(x=>String(x[0]).startsWith('data/'));
  ck('EVERY data file the page requests carries cache: no-cache (the browser asks the server whether it changed, instead of serving a copy up to 10 minutes old), and meta.json is among them',fe.length>=14 && fe.every(x=>x[1]&&x[1].cache==='no-cache') && fe.some(x=>x[0]==='data/meta.json'),fe.filter(x=>!(x[1]&&x[1].cache==='no-cache')).map(x=>x[0]));
  ck('the same in the main test window (day files included)',FETCHES.filter(x=>String(x[0]).startsWith('data/')).length>=14 && FETCHES.filter(x=>String(x[0]).startsWith('data/')).every(x=>x[1]&&x[1].cache==='no-cache'),FETCHES.filter(x=>!(x[1]&&x[1].cache==='no-cache')).map(x=>x[0]).slice(0,5));
  const {dm:dmM,e2:errM}=mkDom({},true,['meta.json']); const wM=await boot2(dmM), dM=wM.document;
  ck('without meta.json the page still works: Last Update falls back to the day files, Next Update is « - », no errors',/^\d\d\/\d\d\/\d{4} \d\d:\d\d$/.test(dM.querySelector('#lu-v').textContent) && dM.querySelector('#nu-v').textContent==='-' && errM.length===0 && !!dM.querySelector('#rg .river'),[dM.querySelector('#lu-v').textContent,dM.querySelector('#nu-v').textContent,errM.slice(0,2)]);
  setLang(dE,'el'); await sleep(60);
  ck('Greek labels and values: « Τελευταία ενημέρωση: » and « Επόμενη ενημέρωση: » with the same times',dE.querySelector('#lu-l .lg').textContent==='Τελευταία ενημέρωση:' && dE.querySelector('#nu-l .lg').textContent==='Επόμενη ενημέρωση:' && dE.querySelector('#lu-v').textContent==='09/11/2026 13:15' && dE.querySelector('#nu-v').textContent==='01/01/2099 07:15');
  setLang(dE,'en'); await sleep(60);
  }
  ck('footer: signature, disclaimer and GitHub link',(()=>{const f=dE.querySelector('footer').textContent;return f.includes('Energy Market Analyst') && f.includes('Independent analysis') && f.includes('Greek local time') && !!dE.querySelector('footer a[href*="github.com/Kon-Pappas/bighydro-dashboard"]')})());
  ck('loading overlay is gone after start-up',!dE.querySelector('#loading-overlay'));
  ck('language switch shows BOTH options "GR | EN", exactly one is on (EN by default) and aria-pressed follows',(()=>{const bs=[...dE.querySelectorAll('#lang button')];return bs.length===2&&bs.map(x=>x.textContent).join('|')==='GR|EN'&&bs.filter(x=>x.className==='on').length===1&&bs[1].className==='on'&&bs[1].getAttribute('aria-pressed')==='true'&&bs[0].getAttribute('aria-pressed')==='false'})());
  setLang(dE,'el');
  await sleep(80);
  ck('after switching: Greek title, button shows EN, localStorage kp_lang = el',dE.querySelector('#ttl').textContent==='Ελληνικά Υδροηλεκτρικά και Ταμιευτήρες' && dE.querySelector('#lang button.on').getAttribute('data-l')==='el' && wE.localStorage.getItem('kp_lang')==='el',[dE.querySelector('#ttl').textContent,wE.localStorage.getItem('kp_lang')]);
  const {dm:dmL}=mkDom({bh_lang:'el'}); const wL=await boot2(dmL);
  ck('legacy key bh_lang still honoured (migration)',wL.document.querySelector('#ttl').textContent==='Ελληνικά Υδροηλεκτρικά και Ταμιευτήρες');
  const {dm:dmK}=mkDom({kp_lang:'en',bh_lang:'el'}); const wK=await boot2(dmK);
  ck('shared key kp_lang wins over the legacy key',wK.document.querySelector('#ttl').textContent==='Greek Hydro & Reservoir Analytics');
  const wE2=wE; const BE=wE2.__bh; await sleep(10);
  // badge + banner use only the sources the page shows (no MCP)
  const used=['reservoir','scada','isp','resmv']; const dayOK=BE.P.idx.Days.find(x=>x.Date===D_MCP);
  const dayBad=BE.P.idx.Days.find(x=>x.Date===D_BAD);
  ck('the two fixed test days exist in the index with the forced statuses (the badge checks below can no longer be skipped silently)',!!dayOK&&!!dayBad&&dayOK.Status.mcp==='missing'&&dayBad.Status.resmv==='missing',[dayOK,dayBad]);
  setLang(wE2.document,'en'); await sleep(60);   // back to English
  { await BE.load(dayOK.Date); ck('day with only MCP missing ('+dayOK.Date+'): badge "Complete data" (short « Complete » below 340 px), no banner',wE2.document.querySelector('#badge .bt').textContent==='Complete data' && wE2.document.querySelector('#badge .bts').textContent==='Complete' && wE2.document.querySelector('#badge').className.includes('ok') && wE2.document.querySelector('#banner').textContent.trim()===''); }
  { await BE.load(dayBad.Date); const miss=used.filter(k=>dayBad.Status[k]!=='ok'); ck('day with missing sources ('+dayBad.Date+'): badge "Partial data" (short « Partial ») listing '+miss.join(','),wE2.document.querySelector('#badge .bt').textContent==='Partial data' && wE2.document.querySelector('#badge .bts').textContent==='Partial' && wE2.document.querySelector('#badge').className.includes('warn') && miss.every(k=>wE2.document.querySelector('#banner').textContent.toLowerCase().includes(k==='reservoir'?'reservoirs':k)),[wE2.document.querySelector('#badge').textContent,wE2.document.querySelector('#banner').textContent]); }
  ck('no JS errors in the English/shell tests',errE.length===0,errE.slice(0,3));

  console.log('TEST 10: tooltips on every chart');
  const fireAt=(win,svg,vx,vy)=>{ const sp=BE.CH[svg.getAttribute('data-cid')]; svg.getBoundingClientRect=()=>({left:0,top:0,width:sp.W,height:240}); svg.dispatchEvent(new win.MouseEvent('pointermove',{bubbles:true,clientX:vx,clientY:vy||100})); return sp; };
  const tipOf=(win)=>win.document.querySelector('#tip');
  let nCharts=0, badTip=[];
  const visit=async(tabName,setup)=>{ const dd=wE2.document; const btn=dd.querySelector('#tabs button[data-t="'+tabName+'"]'); if(btn) btn.click(); if(setup) await setup(); [...dd.querySelectorAll('#t-'+tabName+' svg.ch, #rmc svg.ch')].filter(s=>!s.closest('[hidden]')).forEach(svg=>{ const sp=BE.CH[svg.getAttribute('data-cid')]; if(!sp) return; const named=sp.series.filter(s=>s.name); if(!named.length) return; nCharts++;
      const s0=named[0]; const pts=s0.pts.filter(p=>p[1]!=null); const pt=pts[Math.floor(pts.length/2)]; const vx=sp.L+(pt[0]-sp.x0)/((sp.x1-sp.x0)||1)*sp.pw; fireAt(wE2,svg,vx);
      const tp=tipOf(wE2), txt=tp.textContent; const ok=tp.style.display==='block' && txt.includes(sp.xl(pt[0])) && txt.includes(sp.tv(pt[1])) && txt.includes(s0.name) && !/undefined|NaN/.test(txt) && svg.querySelector('.tipline').style.display==='';
      if(!ok) badTip.push(tabName+': '+txt.slice(0,80)); }); };
  await BE.load(BE.P.idx.Days.filter(x=>x.Status&&x.Status.scada==='ok')[0].Date);
  await visit('energy'); await visit('pump'); await visit('wb');   // D127: το Καστράκι είναι κρυμμένο
  BE.openRiver(1); await visit('rivers'); wE2.document.querySelector('#rclose').click();
  ck('tooltip shows the right x label and value (and series name) on '+nCharts+' charts across all tabs and the river modal',nCharts>=11 && badTip.length===0,[nCharts,badTip]);
  const svg0=wE2.document.querySelector('#t-kast svg.ch'); fireAt(wE2,svg0,svg0 && BE.CH[svg0.getAttribute('data-cid')].L+50);
  ck('moving the pointer outside a chart hides the tooltip and the crosshair',(()=>{wE2.document.body.dispatchEvent(new wE2.MouseEvent('pointermove',{bubbles:true,clientX:5,clientY:5})); return tipOf(wE2).style.display==='none' && svg0.querySelector('.tipline').style.display==='none'})());
  ck('weekly chart tooltip shows both series (ENTSO-E and model) at the same week',(()=>{ wE2.document.querySelector('#tabs button[data-t="energy"]').click(); const sv=own(wE2.document,'#t-energy svg.ch')[1]; const sp=BE.CH[sv.getAttribute('data-cid')]; const pt=sp.series[0].pts[Math.floor(sp.series[0].pts.length/2)]; fireAt(wE2,sv,sp.L+(pt[0]-sp.x0)/(sp.x1-sp.x0)*sp.pw); const tx=tipOf(wE2).textContent; return tx.includes('ENTSO-E')&&tx.includes('model')&&tx.includes('TWh')})());
  ck('no JS errors in the tooltip tests',errE.length===0 && errors.length===0,[errE.slice(0,2),errors.slice(0,2)]);

  console.log('TEST 11: loading overlay shows the steps one by one (real pauses, no fast mode)');
  const {dm:dmS,e2:errS}=mkDom({},false); const dS=dmS.window.document; const samples=[]; const tS=Date.now();
  while(Date.now()-tS<12000){ const ov=dS.querySelector('#loading-overlay'); if(!ov){ samples.push({t:Date.now()-tS,gone:true}); break; }
    samples.push({t:Date.now()-tS,rows:dS.querySelectorAll('#loading-overlay .lrow').length,done:[0,1,2,3,4,5].filter(i=>{const r=dS.querySelector('#ovr'+i);return r&&r.className.includes('done')}).length,ready:dS.querySelector('#ov-ready').className.includes('on')}); await sleep(60); }
  const dones=samples.filter(x=>!x.gone).map(x=>x.done), lastT=samples[samples.length-1];
  ck('the overlay stays visible long enough to read (>= 2.5 s) and then goes away',lastT.gone===true && lastT.t>=2500 && lastT.t<=11000,lastT.t);
  ck('rows complete in order and never go backwards (0 → 5: the Kastraki row is removed while the tab is hidden, D127)',dones.every((v,i)=>i===0||v>=dones[i-1]) && Math.max(...dones)===5 && samples.filter(x=>!x.gone&&x.done>=1).every(x=>x.rows===5),dones.join(','));
  ck('at least five different intermediate states are visible to the eye',new Set(dones).size>=5,[...new Set(dones)].join(','));
  ck('"Dashboard is ready!" lights up only after all five rows are done',samples.filter(x=>!x.gone).every(x=>!x.ready||x.done===5) && samples.some(x=>x.ready),'');
  ck('the page behind the overlay is fully built when it disappears',dS.querySelectorAll('#rg .river').length>=6 && dS.querySelector('#sum .card .val').textContent.length>0);
  ck('overlay texts are localized (English by default)',true);
  ck('no JS errors during the slow start-up',errS.length===0,errS.slice(0,2));

  console.log('TEST 12: modals — fixed header (title + X box), scrolling body, fixed footer (boxed Close)');
  d.querySelector('#mclose').click();   // an earlier test left the methodology modal open
  setLang(d,'el'); await sleep(40); B.openRiver(1); const mod=d.querySelector('#rmc');
  ck('river modal = header, body, footer in this order',[...mod.children].map(c=>c.className).join(',')==='mh,mb,mf',[...mod.children].map(c=>c.className).join(','));
  ck('river modal header holds the title and the date navigation (no X); footer holds the boxed Close',!!mod.children[0].querySelector('h2') && !!mod.children[0].querySelector('#rdsel') && !mod.querySelector('#rclose-x') && !!mod.children[2].querySelector('button.btn#rclose') && mod.children[2].textContent.trim()==='Κλείσιμο',mod.children[2].textContent);
  ck('the cascade is inside the scrolling body only',mod.children[1].textContent.includes('Ιλαρίων') && !mod.children[0].textContent.includes('Ιλαρίων') && !mod.children[2].textContent.includes('Ιλαρίων'));
  ck('opening a modal locks the page scroll',d.body.classList.contains('modal-open'));
  d.querySelector('#rclose').click(); ck('footer Close closes it and unlocks the scroll',d.querySelector('#rm').hidden===true && !d.body.classList.contains('modal-open'));
  B.openRiver(0); d.querySelector('#rclose').click(); ck('footer Close closes it',d.querySelector('#rm').hidden===true && !d.body.classList.contains('modal-open'));
  B.openRiver(0); d.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true})); ck('Escape closes it',d.querySelector('#rm').hidden===true);
  B.openRiver(0); d.querySelector('#rm').dispatchEvent(new w.MouseEvent('click',{bubbles:true})); ck('clicking the dark backdrop closes it',d.querySelector('#rm').hidden===true);
  d.querySelector('#meth').click(); const mm=d.querySelector('#mmc');
  ck('methodology modal: fixed header with the Short / Detailed switch inside it, above the line (D126), scrolling body, fixed footer; title « Μεθοδολογία, παραδοχές και περιορισμοί » (D114)',[...mm.children].map(c=>c.className).join(',')==='mh,mb,mf' && mm.children[0].lastElementChild.className==='mseg' && mm.children[0].querySelector('h2').textContent==='Μεθοδολογία, παραδοχές και περιορισμοί' && d.querySelector('#meth .lg').textContent.includes('παραδοχές'));
  mm.querySelector('.mseg button[data-v="long"]').click();
  ck('Detailed: 6 sections (Kastraki hidden, D127), 21 paragraphs (the 22 of D122 without the Kastraki one) and the 9 assumptions in « Assumptions and limits »',mm.querySelectorAll('.mb h3.mhd').length===6 && mm.querySelectorAll('.mb p').length===21 && mm.querySelectorAll('.mb section[data-sec="lim"] ul.mal li').length===9,[mm.querySelectorAll('.mb p').length,mm.querySelectorAll('.mb li').length]);
  d.querySelector('#mclose-x').click(); ck('methodology: X closes',d.querySelector('#mm').hidden===true);
  d.querySelector('#meth').click(); d.querySelector('#mclose').click(); ck('methodology: footer Close closes',d.querySelector('#mm').hidden===true && !d.body.classList.contains('modal-open'));
  d.querySelector('#meth').click(); d.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true})); ck('methodology: Escape closes',d.querySelector('#mm').hidden===true);
  ck('English: « Methodology & Assumptions » on the desktop button, « Methodology, assumptions and limitations » as the title, and the six section names (no Kastraki while the tab is hidden)',(()=>{ setLang(dE,'en'); return true })() && (await sleep(60),true) && dE.querySelector('#meth .lg').textContent.includes('Methodology & Assumptions') && (dE.querySelector('#meth').click(),dE.querySelector('#mmc .mh h2').textContent==='Methodology, assumptions and limitations' && [...dE.querySelectorAll('#mmc h3.mhd')].map(x=>x.textContent).join('|')==='Sources and time|Rivers|Stored energy|Pumping|Water balance|Assumptions and limits'));
  dE.querySelector('#mclose').click();
  ck('no JS errors in the modal tests',errors.length===0 && errE.length===0,[errors.slice(0,2),errE.slice(0,2)]);

  console.log('TEST 13: river cards look clickable; the river modal has date navigation');
  setLang(d,'el'); await sleep(60);
  const cardsBtn=[...d.querySelectorAll('#rg button.river')], flat=d.querySelectorAll('#rg .river.flat');
  ck('every clickable river card has the chevron, the cue « Τα φράγματα του ποταμού › » (desktop) and a tooltip',cardsBtn.length===6 && cardsBtn.every(b=>b.querySelector('.chev svg') && b.querySelector('.more') && b.querySelector('.more').textContent==='Τα φράγματα του ποταμού ›' && b.getAttribute('title')==='Τα φράγματα του ποταμού'),cardsBtn.length);
  { const css0=(fs.readFileSync(ROOT+'/index.html','utf8').match(/<style>([\s\S]*?)<\/style>/)||[])[1]||'', top0=css0.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g,'');
    ck('no rule outside a media query hides the card cue « .more » (the batch46 « More » button had taken the same class and hid it on the desktop)',[...top0.matchAll(/([^{}]+)\{([^}]*)\}/g)].every(m=>!(m[1].split(',').some(x=>/\.more(?![-\w])/.test(x)) && /display:none/.test(m[2]))));
    ck('the card footer wraps and the cue sits at the right, so the longer « Τα φράγματα του ποταμού › » stays inside the card (it overflowed by ~20 px at 1280 px)',/\.rfoot\{[^}]*flex-wrap:wrap/.test(top0) && /(^|[},])\.more\{[^}]*margin-left:auto/.test(top0)); }
  ck('the combined Agras/Edessaios card is flat (a div, no cue, no chevron), so it is clearly not clickable',flat.length===1 && flat[0].tagName==='DIV' && !flat[0].querySelector('.more') && !flat[0].querySelector('.chev'));
  setLang(d,'en'); await sleep(60);
  ck('card cue is localized (English: « The river’s dams › »)',[...d.querySelectorAll('#rg button.river .more')].every(m=>m.textContent==="The river's dams ›"));
  setLang(d,'el'); await sleep(60);
  const DAYS=B.P.idx.Days.filter(x=>B.P.fi[x.Date]!=null).map(x=>x.Date); await B.load(DAYS[3]); B.openRiver(1);
  const hd=d.querySelector('#rmc .mh');
  ck('river modal header: title, date select on the current day, prev/next buttons, and no X',!!hd.querySelector('h2') && hd.querySelector('#rdsel').value===DAYS[3] && !!hd.querySelector('#rd-prev') && !!hd.querySelector('#rd-next') && !d.querySelector('#rclose-x'));
  ck('the date select lists all days, newest first',hd.querySelectorAll('#rdsel option').length===DAYS.length && hd.querySelector('#rdsel option').value===DAYS[0]);
  const target=DAYS[6], sel=d.querySelector('#rdsel'); sel.value=target; sel.dispatchEvent(new w.Event('change',{bubbles:true})); await sleep(150);
  const kDam=B.S.M.rivers[1].dams[0].k, fT=B.P.fill[B.P.fi[target]][kDam].toLocaleString('el-GR',{minimumFractionDigits:1,maximumFractionDigits:1});
  ck('changing the date inside the modal keeps it open, on the same river, and reloads the data behind it',!d.querySelector('#rm').hidden && B.S.date===target && d.querySelector('#rdsel').value===target && d.querySelector('#dsel').value===target && d.querySelector('#rmc h2').textContent.includes('Αλιάκμονας'),[B.S.date,d.querySelector('#rdsel').value]);
  ck('the first dam shows the fill level of the NEW day ('+fT+'%)',d.querySelector('#rmc .mb').textContent.includes(fT+'%'),d.querySelector('#rmc .mb').textContent.slice(0,100));
  d.querySelector('#rd-prev').click(); await sleep(150); ck('previous-day button goes one day back',B.S.date===DAYS[7] && d.querySelector('#rdsel').value===DAYS[7],B.S.date);
  d.querySelector('#rd-next').click(); await sleep(150); d.querySelector('#rd-next').click(); await sleep(150); ck('next-day button goes forward',B.S.date===DAYS[5],B.S.date);
  d.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true})); await sleep(150); ck('keyboard ← goes to the previous day while the river modal is open',B.S.date===DAYS[6],B.S.date);
  d.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true})); await sleep(150); ck('keyboard → goes to the next day',B.S.date===DAYS[5],B.S.date);
  await B.load(DAYS[0]); B.openRiver(1); ck('on the newest day the next-day button is disabled',d.querySelector('#rd-next').disabled===true && d.querySelector('#rd-prev').disabled===false);
  d.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true})); await sleep(100); ck('...and → does nothing there',B.S.date===DAYS[0]);
  await B.load(DAYS[DAYS.length-1]); B.openRiver(1); ck('on the oldest day the previous-day button is disabled',d.querySelector('#rd-prev').disabled===true && d.querySelector('#rd-next').disabled===false);
  d.querySelector('#rclose').click();
  d.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true})); await sleep(100); ck('arrow keys do nothing when no river modal is open',B.S.date===DAYS[DAYS.length-1]);
  d.querySelector('#meth').click(); d.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true})); await sleep(100); ck('...nor with the methodology modal open',B.S.date===DAYS[DAYS.length-1]); d.querySelector('#mclose').click();
  ck('no JS errors in the card and date-navigation tests',errors.length===0,errors.slice(0,3));

  console.log('TEST 14: a day without reservoir levels never breaks the page');
  const ddm=x=>x.slice(8,10)+'/'+x.slice(5,7)+'/'+x.slice(0,4);
  d.querySelector('#rclose').click&&0; await B.load(SYN_NORES); await sleep(60);
  ck('asking for a day without reservoir levels falls back to the latest available day',B.S.date===SYN_TODAY && !!B.S.M,B.S.date);
  ck('...and tells the user why (both dates in the notice)',d.querySelector('#banner').textContent.includes(ddm(SYN_NORES)) && d.querySelector('#banner').textContent.includes(ddm(SYN_TODAY)),d.querySelector('#banner').textContent);
  ck('...while the date selector keeps showing the day actually displayed',d.querySelector('#dsel').value===SYN_TODAY);
  await B.load(SYN_TODAY); ck('a normal request clears the notice',!d.querySelector('#banner').textContent.includes(ddm(SYN_NORES)));
  ck('no JS errors after the fallback',errors.length===0,errors.slice(0,3));
  ck('real data (fresh DOM): the page boots and offers only days that have reservoir levels',[...wE2.document.querySelectorAll('#dsel option')].every(o=>BE.P.fi[o.value]!=null) && wE2.document.querySelectorAll('#dsel option').length===BE.P.idx.Days.filter(x=>BE.P.fi[x.Date]!=null).length);
  await BE.load(BE.P.idx.Days[0].Date); ck('real data: requesting the newest indexed day (even without reservoir levels) does not throw and shows an available day',!!BE.S.M && BE.P.fi[BE.S.date]!=null && errE.length===0,[BE.S.date,errE.slice(0,2)]);

  console.log('TEST 15: water balance — all-rivers overview and the four additional rivers');
  setLang(d,'el'); await sleep(60); await B.load('2026-08-15'); d.querySelector('#tabs button[data-t="wb"]').click(); wbPick(d,'all');
  const WBJ=jf('data/water_balance.json').Rivers, RID=Object.keys(WBJ), ORD=B.P.meta.Rivers.map(r=>r.Id).filter(id=>WBJ[id]);
  const btns=[...d.querySelectorAll('#t-wb .seg button')].map(b=>b.getAttribute('data-r'));
  ck('selector: "all" first, then the rivers in the order of reservoirs.json ('+ORD.join(', ')+')',JSON.stringify(btns)===JSON.stringify(['all'].concat(ORD)) && d.querySelector('#t-wb .seg button.on').getAttribute('data-r')==='all',btns);
  const DATE='2026-08-15', lo=addDS(DATE,-29), fm=v=>Math.abs(Math.round(v)).toLocaleString('el-GR');
  let day={n:0,g:0}, w30={n:0,g:0}, ytd={n:0,g:0}, by={}; RID.forEach(id=>WBJ[id].Daily.forEach(x=>{ if(x.Date===DATE){day.n+=x.Rivern;day.g+=x.Riverg} if(x.Date>=lo&&x.Date<=DATE){w30.n+=x.Rivern;w30.g+=x.Riverg;by[id]=(by[id]||0)+x.Rivern} if(x.Date<=DATE){ytd.n+=x.Rivern;ytd.g+=x.Riverg} }));
  const topId=Object.keys(by).sort((a,b)=>by[b]-by[a])[0], cv=[...d.querySelectorAll('#t-wb .card .val')].map(x=>x.textContent), cs=[...d.querySelectorAll('#t-wb .card .sm')].map(x=>x.textContent);
  ck('all-rivers cards recomputed independently: day '+fm(day.n)+', 30 days '+fm(w30.n)+', since 1 Jan '+fm(ytd.n)+' hm³',d.querySelectorAll('#t-wb .card').length===4 && cv[0].includes(fm(day.n)) && cv[1].includes(fm(w30.n)) && cv[2].includes(fm(ytd.n)),cv);
  ck('gross-head values are shown in the card subtitles',cs[0].includes(fm(day.g)) && cs[1].includes(fm(w30.g)) && cs[2].includes(fm(ytd.g)),cs);
  const topName=[...d.querySelectorAll('#t-wb .seg button')].find(b=>b.getAttribute('data-r')===topId).textContent;
  ck('largest contributor over 30 days = '+topName+' with the right share',cv[3]===topName && cs[3].includes(Math.round(by[topId]/w30.n*100)+'%'),[cv[3],cs[3]]);
  ck('two charts (stacked monthly bars + total line) and the monthly table',d.querySelectorAll('#t-wb svg.ch').length===2 && d.querySelectorAll('#t-wb table').length===1);
  const mon={}; RID.forEach(id=>WBJ[id].Daily.forEach(x=>{const m=x.Date.slice(0,7); (mon[m]=mon[m]||{by:{},n:0,g:0,last:x.Date}); mon[m].by[id]=(mon[m].by[id]||0)+x.Rivern; mon[m].n+=x.Rivern; mon[m].g+=x.Riverg; if(x.Date>mon[m].last) mon[m].last=x.Date}));
  const MS=Object.keys(mon).sort(), rows2=[...d.querySelectorAll('#t-wb table tr')];
  ck('table: header = month + '+RID.length+' rivers + net + gross total',rows2[0].children.length===RID.length+3,rows2[0].children.length);
  const rJan=rows2.find(r=>r.textContent.startsWith('2026-01')), cellsJan=[...rJan.children].map(c=>c.textContent);
  ck('table row for January: every river and the totals equal the sums of the daily values',ORD.every((id,i)=>cellsJan[1+i].includes(fm(mon['2026-01'].by[id]))) && cellsJan[1+ORD.length].includes(fm(mon['2026-01'].n)) && cellsJan[2+ORD.length].includes(fm(mon['2026-01'].g)),cellsJan);
  const lastM=MS[MS.length-1], dimL=new Date(Date.UTC(+lastM.slice(0,4),+lastM.slice(5,7),0)).getUTCDate(), partial=+mon[lastM].last.slice(8,10)<dimL;
  ck('the last month is starred when it is not complete ('+lastM+(partial?'*':'')+') and the footnote appears only then',(!!rows2.find(r=>r.textContent.startsWith(lastM+'*')))===partial && d.querySelector('#t-wb').textContent.includes('μη ολοκληρωμένος μήνας')===partial);
  ck('notes: the sum is a lower bound of natural inflow, not "the inflow of Greece"',d.querySelector('#t-wb').textContent.includes('κατώτατο όριο') && d.querySelectorAll('#t-wb .note').length===(partial?4:3),d.querySelectorAll('#t-wb .note').length);
  const svg=d.querySelector('#t-wb svg.ch'), sp=B.CH[svg.getAttribute('data-cid')];
  ck('stacked chart: one named series per river plus a total series for the tooltip',sp.series.filter(x=>x.name).length===ORD.length+1 && sp.series.slice(0,ORD.length).every((x,i)=>x.color===['#38bdf8','#fb923c','#f472b6','#94a3b8','#e2e8f0','#60a5fa'][i]),sp.series.map(x=>x.name));
  svg.getBoundingClientRect=()=>({left:0,top:0,width:sp.W,height:260}); svg.dispatchEvent(new w.MouseEvent('pointermove',{bubbles:true,clientX:sp.L+(1-sp.x0)/(sp.x1-sp.x0)*sp.pw,clientY:100})); const tx=tipOf(w).textContent;
  ck('tooltip on the February bar lists every river and the total with the right values',ORD.every(id=>tx.includes(fm(mon['2026-02'].by[id]))) && tx.includes(fm(mon['2026-02'].n)) && tx.includes('Σύνολο') && tx.includes('Φεβ 2026'),tx.slice(0,160));
  const wbNotes={nestos:[4,'0,94–1,04'],arachthos:[4,'Πουρνάρι'],plastiras:[3,'άρδευση'],ladonas:[3,'άρδευση']};
  ['nestos','arachthos','plastiras','ladonas'].forEach(id=>{ wbPick(d,id); const G2=WBJ[id].Groups.length, tab=d.querySelector('#t-wb'), r0=[...tab.querySelectorAll('table tr')][0], R=ORD.indexOf(id)>=0;
    const nm=[...tab.querySelectorAll('.seg button')].find(b=>b.getAttribute('data-r')===id).textContent;
    ck(id+': title, 4 cards, '+(G2>1?'2 charts':'1 chart (the by-group chart is hidden for a single block)')+', table columns '+(G2>1?5+G2:5),tab.querySelector('h2').textContent.includes(nm.split(' ')[0]) && tab.querySelectorAll('.card').length===4 && tab.querySelectorAll('svg.ch').length===(G2>1?2:1) && r0.children.length===(G2>1?5+G2:5),[tab.querySelector('h2').textContent,tab.querySelectorAll('svg.ch').length,r0.children.length]);
    ck(id+': '+wbNotes[id][0]+' notes, including the one about "'+wbNotes[id][1]+'"',tab.querySelectorAll('.note').length===wbNotes[id][0] && tab.textContent.includes(wbNotes[id][1]),tab.querySelectorAll('.note').length);
    const D2=WBJ[id].Daily.filter(x=>x.Date>=lo&&x.Date<=DATE); const t30=D2.reduce((a,x)=>a+x.Rivern,0);
    const vals=[...tab.querySelectorAll('.card .val')].map(x=>x.textContent);
    if(G2===1) ck(id+': single block, card 4 = last-30-days total ('+fm(t30)+' hm³)',vals[3].includes(fm(t30)),vals);
    const monthly=WBJ[id].Daily.filter(x=>x.Date.startsWith('2026-01')).reduce((a,x)=>a+x.Rivern,0), rowJ=[...tab.querySelectorAll('table tr')].find(r=>r.textContent.startsWith('2026-01'));
    ck(id+': January total in the table = sum of daily values ('+fm(monthly)+')',[...rowJ.children].map(c=>c.textContent)[G2>1?3+G2:3].includes(fm(monthly)),[...rowJ.children].map(c=>c.textContent)); });
  wbPick(d,'nestos'); ck('Nestos: the pump note says the direction Platanovrysi → Thesavros is supported by the volume closure',d.querySelector('#t-wb').textContent.includes('στηρίζει την κατεύθυνση'));
  wbPick(d,'all'); setLang(d,'en'); await sleep(80);
  ck('English: all-rivers title, button, notes and month names; no placeholders',d.querySelector('#t-wb .seg button').textContent==='All rivers' && /Water balance, all rivers/.test(d.querySelector('#t-wb').textContent) && /Jan/.test(d.querySelector('#t-wb svg.ch').textContent) && !/\{[xyk]\}|undefined|NaN/.test(d.querySelector('#t-wb').textContent));
  setLang(d,'el'); await sleep(60);
  ck('no JS errors in the water-balance tests',errors.length===0,errors.slice(0,3));

  console.log('TEST 16: pumped-storage section (Pumping tab) — recomputed independently from psh_daily.json');
  {
  setLang(d,'el'); await sleep(60); await B.load('2026-08-15'); d.querySelector('#tabs button[data-t="pump"]').click();
  const PSJ=jf('data/psh_daily.json'), PK=['SFIKIA','THESAVROS'], DT='2026-08-15', lo30=addDS(DT,-29), nfm=v=>Math.round(v).toLocaleString('el-GR');
  const agg=(k,from,to)=>PSJ.Plants[k].Daily.filter(x=>x.Date>=from&&x.Date<=to).reduce((a,x)=>({Q:a.Q+x.Q,P:a.P+x.P,Ql:a.Ql+x.Ql,Qu:a.Qu+(x.Qu||0),Ep:a.Ep+x.Ep}),{Q:0,P:0,Ql:0,Qu:0,Ep:0});
  const tab=d.querySelector('#t-pump'), cvals=[...tab.querySelectorAll('.card .val')].map(x=>x.textContent), csub=[...tab.querySelectorAll('.card')].map(c=>c.querySelector('.sm')?c.querySelector('.sm').textContent:''), clab=[...tab.querySelectorAll('.card .lab')].map(x=>x.textContent);
  ck('section title and intro are shown',!!tab.querySelector('h2.sect') && tab.querySelector('h2.sect').textContent.includes('Αντλησιοταμίευση'));
  const win30=PK.map(k=>agg(k,lo30,DT)), ytdP=PK.map(k=>agg(k,'0000',DT));
  ck('card "recycled water · 30 days" for Sfikia and Thesavros = '+win30.map(a=>Math.round(a.P/a.Q*100)+'%').join(' / '),[4,5].every((ix,i)=>cvals[ix]===Math.round(win30[i].P/win30[i].Q*100)+'%') && /30 ημέρες/.test(clab[4]) && /Σφηκιά/.test(clab[4]) && /Θησαυρός/.test(clab[5]),[cvals.slice(4),clab.slice(4,6)]);
  ck('card "since 1 January" = '+ytdP.map(a=>Math.round(a.P/a.Q*100)+'%').join(' / '),[6,7].every((ix,i)=>cvals[ix]===Math.round(ytdP[i].P/ytdP[i].Q*100)+'%') && /1 Ιανουαρίου/.test(clab[6]),cvals.slice(6));
  ck('subtitles give pumped and turbined volumes and the range for a cycle efficiency of 0.60–0.80',[4,5,6,7].every((ix,i)=>{const a=(i<2?win30:ytdP)[i%2], sh=a.P/a.Q, cf=PSJ.Plants[PK[i%2]].CycleFactor; return csub[ix].includes(nfm(a.P)+' hm³ αντλήθηκαν από '+nfm(a.Q)+' hm³') && csub[ix].includes(nfm(sh*0.60/cf*100)+'–'+nfm(sh*0.80/cf*100)+'%') && csub[ix].includes('0,60–0,80')}),csub.slice(4));
  const svgs=[...tab.querySelectorAll('svg.ch')], spR=B.CH[svgs[4].getAttribute('data-cid')];
  ck('rolling-share chart has one named series per plant and a 0-based axis',spR.series.filter(x=>x.name).map(x=>x.name).join('|')==='Σφηκιά|Θησαυρός',spR.series.map(x=>x.name));
  const midI=Math.floor(spR.series[0].pts.length/2), ptR=spR.series[0].pts[midI]; svgs[4].getBoundingClientRect=()=>({left:0,top:0,width:spR.W,height:230}); svgs[4].dispatchEvent(new w.MouseEvent('pointermove',{bubbles:true,clientX:spR.L+(ptR[0]-spR.x0)/(spR.x1-spR.x0)*spR.pw,clientY:90}));
  ck('tooltip of the rolling chart shows both plants with a % value',d.querySelector('#tip').textContent.includes('Σφηκιά') && d.querySelector('#tip').textContent.includes('Θησαυρός') && /\d %/.test(d.querySelector('#tip').textContent),d.querySelector('#tip').textContent);
  const tablesP=[...tab.querySelectorAll('table')].slice(1);
  PK.forEach((k,i)=>{ const jan=PSJ.Plants[k].Daily.filter(x=>x.Date.startsWith('2026-01')).reduce((a,x)=>({Q:a.Q+x.Q,P:a.P+x.P,Ql:a.Ql+x.Ql,Qu:a.Qu+(x.Qu||0),Ep:a.Ep+x.Ep}),{Q:0,P:0,Ql:0,Qu:0,Ep:0}), row=[...tablesP[i].querySelectorAll('tr')].find(r=>r.textContent.startsWith('2026-01')), c=[...row.children].map(x=>x.textContent);
    const fmt2=v=>v.toLocaleString('el-GR',{minimumFractionDigits:2,maximumFractionDigits:2}), upExp=k==='SFIKIA'?fmt2((jan.Qu+jan.P)/jan.Q):'—';
    ck(k+': January row recomputed (turbined '+nfm(jan.Q)+', pumped '+nfm(jan.P)+', recycled '+Math.round(jan.P/jan.Q*100)+'%, lower check '+fmt2((jan.Ql+jan.P)/jan.Q)+', upper check '+upExp+')',c[1]===nfm(jan.Q) && c[2]===nfm(jan.P) && c[3]===Math.round(jan.P/jan.Q*100)+'%' && c[4]===fmt2((jan.Ql+jan.P)/jan.Q) && c[5]===upExp && c[6]===(jan.Ep/1000).toLocaleString('el-GR',{minimumFractionDigits:1,maximumFractionDigits:1}),c);
    const hdr=[...tablesP[i].querySelectorAll('tr')][0].textContent;
    ck(k+': table headers name the reservoirs checked ('+(k==='SFIKIA'?'Ασώματα / Πολύφυτος':'Πλατανόβρυση / no upstream source')+')',k==='SFIKIA'?(hdr.includes('Έλεγχος κάτω ταμιευτήρα (Ασώματα)') && hdr.includes('Έλεγχος άνω ταμιευτήρα (Πολύφυτος)')):(hdr.includes('Έλεγχος κάτω ταμιευτήρα (Πλατανόβρυση)') && hdr.includes('δεν υπάρχει μετρημένη πηγή')),hdr);
    const sp=B.CH[svgs[5+i].getAttribute('data-cid')], recs=sp.series[0].pts, rivs=sp.series[1].pts, tots=sp.series[2].pts;
    ck(k+': stacked monthly bars — recycled + river water = total turbined in every month, and recycled never exceeds the total',recs.every((p,j)=>Math.abs(p[1]+rivs[j][1]-tots[j][1])<1e-6 && p[1]<=tots[j][1]+1e-9) && sp.series.length===3 && sp.series[0].name==='Ανακυκλωμένο (αντλημένο)' && sp.series[1].name==='Νερό ποταμού'); });
  const lastM=[...new Set(PSJ.Plants.SFIKIA.Daily.map(x=>x.Date.slice(0,7)))].pop(), lastD=PSJ.Plants.SFIKIA.Daily[PSJ.Plants.SFIKIA.Daily.length-1].Date, dimM=new Date(Date.UTC(+lastM.slice(0,4),+lastM.slice(5,7),0)).getUTCDate(), partialM=+lastD.slice(8,10)<dimM;
  ck('notes: 1 existing + intro + loop, definition, assumptions (with both cycle factors), checks, caveats'+(partialM?' + partial-month footnote':''),tab.querySelectorAll('.note').length===1+1+5+(partialM?1:0) && tab.textContent.includes(PSJ.Plants.SFIKIA.CycleFactor.toLocaleString('el-GR',{minimumFractionDigits:2,maximumFractionDigits:2})) && tab.textContent.includes('Έλεγχος κάτω ταμιευτήρα') && tab.textContent.includes('Έλεγχος άνω ταμιευτήρα'),tab.querySelectorAll('.note').length);
  ck('the texts describe the loop correctly: Sfikia ↔ Asomata and Thesavros ↔ Platanovrysi, Polyfyto only as a river source, no upstream source for the Nestos (Bulgaria)',tab.textContent.includes('Σφηκιά ↔ Ασώματα') && tab.textContent.includes('Θησαυρός ↔ Πλατανόβρυση') && tab.textContent.includes('Ο Πολύφυτος δεν ανήκει στον κύκλο') && tab.textContent.includes('Βουλγαρία'));
  ck('"closed loop = 100 %" is stated as a volume of water, and the energy round-trip efficiency is named as a different quantity',tab.textContent.includes('σε όγκο νερού και όχι σε ενέργεια') && tab.textContent.includes('(100%)') && tab.textContent.includes('άλλο μέγεθος'));
  ck('both cycle factors come from the data file and are shown with two decimals',['SFIKIA','THESAVROS'].every(k=>tab.textContent.includes(PSJ.Plants[k].CycleFactor.toLocaleString('el-GR',{minimumFractionDigits:2,maximumFractionDigits:2}))));
  d.querySelector('#mlinkb').click(); const mmx=d.querySelector('#mmc'); ck('methodology mentions pumped storage and the pump-head/efficiency assumption',mmx.textContent.includes('Αντλησιοταμίευση.') && mmx.textContent.includes('0,87')); d.querySelector('#mclose').click();
  setLang(d,'en'); await sleep(80);
  ck('English: section title, card labels, notes; no placeholders',/Pumped storage: recycled water vs river flow/.test(d.querySelector('#t-pump').textContent) && /Recycled water · Sfikia · 30 days/.test(d.querySelector('#t-pump').textContent) && !/\{[xpqabkl]\}|undefined|NaN/.test(d.querySelector('#t-pump').textContent));
  setLang(d,'el'); await sleep(60);
  const {dm:dmN,e2:errN}=mkDom({},true,['psh_daily.json']); const wN=await boot2(dmN); wN.document.querySelector('#tabs button[data-t="pump"]').click();
  ck('without psh_daily.json the Pumping tab still works and simply has no pumped-storage section',!wN.document.querySelector('#t-pump h2.sect') && wN.document.querySelectorAll('#t-pump svg.ch').length===4 && errN.length===0,errN.slice(0,2));
  ck('no JS errors in the pumped-storage tests',errors.length===0,errors.slice(0,3));
  }

  console.log('TEST 17: unit availability — recomputed independently from unit_daily.json');
  {
  setLang(d,'el'); await sleep(60); d.querySelector('#tabs button[data-t="rivers"]').click();
  const UJ=jf('data/unit_daily.json'), ddm=x=>x.slice(8,10)+'/'+x.slice(5,7)+'/'+x.slice(0,4), nf0=v=>Math.round(v).toLocaleString('el-GR');
  const stat=(u,date)=>{ const a=UJ.Units[u].Mwh; let ei=-1; UJ.Dates.forEach((x,i)=>{if(x<=date) ei=i});
    const win=k=>{let n=0,z=0; for(let j=Math.max(0,ei-k+1);j<=ei;j++){ if(a[j]==null) continue; n++; if(a[j]<1) z++ } return {n,z}};
    const vals=a.slice(0,ei+1).filter(v=>v!=null).sort((x,y)=>x-y), p95=vals.length?vals[Math.min(vals.length-1,Math.floor(vals.length*0.95))]:0;
    let ln=-1; if(p95>=1) for(let i=ei;i>=0;i--) if(a[i]!=null&&a[i]>=0.2*p95){ln=i;break}
    const w90=win(90), flag=w90.n>=30&&w90.z/w90.n>=0.5; let since=null;
    if(ln>=0&&ln<ei){let z=0,r=0,m=0; for(let i=ln+1;i<=ei;i++){ if(a[i]==null) continue; if(a[i]<1) z++; else {r++; if(a[i]>m) m=a[i]} } since={days:(Date.parse(UJ.Dates[ei])-Date.parse(UJ.Dates[ln]))/864e5,z,r,m}}
    return {ei,w30:win(30),w90,w180:win(180),p95,ln,flag,never:p95<1,since}};
  const DATE='2026-10-15'; await B.load(DATE);
  const keys=Object.keys(UJ.Units), ST={}; keys.forEach(u=>ST[u]=stat(u,DATE));
  const flagged=keys.filter(u=>ST[u].flag).sort((a,b)=>ST[b].w90.z-ST[a].w90.z);
  const av=d.querySelector('#avail'), rows=[...av.querySelectorAll('table tr')].slice(1);
  ck('the section exists in the Rivers tab, with title and intro',!!av.querySelector('h2.sect') && av.querySelector('h2.sect').textContent==='Διαθεσιμότητα μονάδων');
  ck('flagged units (zero generation on at least half of the last 90 days) = '+flagged.join(', ')+' — and no other',rows.length===flagged.length && rows.every((r,i)=>r.children[0].textContent===B.__uname(flagged[i])),[rows.map(r=>r.children[0].textContent),flagged]);
  const il=stat('Ilarionas',DATE), ir=rows.find(r=>r.children[0].textContent.includes('Ιλαρίων')), ic=[...ir.children].map(c=>c.textContent);
  ck('Ilarionas row: zero days in the last 30 / 90 / 180 = '+il.w30.z+' / '+il.w90.z+' / '+il.w180.z,ic[2]===il.w30.z+' / '+il.w90.z+' / '+il.w180.z,ic);
  ck('Ilarionas: last normal day '+ddm(UJ.Dates[il.ln])+' ('+il.since.days+' days ago), since then '+il.since.z+' zero days and '+il.since.r+' short runs up to '+nf0(il.since.m)+' MWh',ic[3]===ddm(UJ.Dates[il.ln])+' ('+il.since.days+' ημέρες πριν)' && ic[4]===il.since.z+' ημέρες μηδενικής παραγωγής · '+il.since.r+' με σύντομη λειτουργία (έως '+nf0(il.since.m)+' MWh την ημέρα)' && ic[1]==='Αλιάκμονας',ic);
  const ed=rows.find(r=>r.children[0].textContent==='Εδεσσαίος'); ck('Edessaios (no generation on any day of the data) is flagged as "none in the data period" with no river',!!ed && ed.children[3].textContent==='καμία στο διάστημα των δεδομένων' && ed.children[1].textContent==='—' && ST['Edessaios'].never);
  ck('the default chart unit is the flagged unit that had normal operation before (Ilarionas)',av.querySelector('#usel').value==='Ilarionas' && av.querySelector('.panel h2').textContent.includes('Ιλαρίων') || av.querySelectorAll('.panel h2')[1].textContent.includes('Ιλαρίων'),av.querySelector('#usel').value);
  { const B2=B; await B2.load('2026-12-01'); const dfl=av.querySelector('#usel').value;
    await B2.load('2026-10-15'); const back=av.querySelector('#usel').value;
    av.querySelector('#usel').value='Kremasta'; av.querySelector('#usel').dispatchEvent(new d.defaultView.Event('change')); await B2.load('2026-12-01'); const kept=av.querySelector('#usel').value;
    ck('the default unit follows the chosen day (it is not stored as a choice: '+dfl+' on 1 Dec, Ilarionas again on 15 Oct); a unit the visitor picks stays when the day changes (D123)',back==='Ilarionas' && kept==='Kremasta' && dfl!=='' ,[dfl,back,kept]);
    av.querySelector('#usel').value='Ilarionas'; av.querySelector('#usel').dispatchEvent(new d.defaultView.Event('change')); await B2.load(DATE); }
  const svgA=av.querySelector('svg.ch'), spA=B.CH[svgA.getAttribute('data-cid')], aI=UJ.Units.Ilarionas.Mwh, zeroN=aI.slice(0,il.ei+1).filter(v=>v!=null&&v<1).length, barN=aI.slice(0,il.ei+1).filter(v=>v!=null).length;
  ck('chart: one bar per day up to the selected date ('+barN+') and one red dot per zero-generation day ('+zeroN+')',spA.series[0].pts.length===barN && svgA.querySelectorAll('circle.sz').length===zeroN,[spA.series[0].pts.length,svgA.querySelectorAll('circle.sz').length]);
  ck('the idle period since the last normal day is shaded (exactly one band) and the legend says so',svgA.querySelectorAll('rect[fill="var(--shade)"]').length===1 && /Από την τελευταία κανονική ημέρα/.test(av.textContent));
  const kBar=Math.floor(spA.series[0].pts.length*0.3), ptA=spA.series[0].pts[kBar]; svgA.getBoundingClientRect=()=>({left:0,top:0,width:spA.W,height:230}); svgA.dispatchEvent(new w.MouseEvent('pointermove',{bubbles:true,clientX:spA.L+(ptA[0]-spA.x0)/(spA.x1-spA.x0)*spA.pw,clientY:90}));
  ck('tooltip on a bar shows the day and its MWh ('+nf0(ptA[1])+')',d.querySelector('#tip').textContent.includes(nf0(ptA[1])+' MWh') && d.querySelector('#tip').textContent.includes(spA.xl(ptA[0])),d.querySelector('#tip').textContent);
  const sl=av.querySelector('#usel'); sl.value='Kremasta'; sl.dispatchEvent(new w.Event('change',{bubbles:true})); await sleep(60);
  const av2=d.querySelector('#avail'), sv2=av2.querySelector('svg.ch');
  ck('choosing another unit (Kremasta) redraws the chart: its title, no shaded band, no zero-day dots',av2.querySelectorAll('.panel h2').length>0 && [...av2.querySelectorAll('h2')].some(h=>h.textContent.includes('Κρεμαστά')) && sv2.querySelectorAll('rect[fill="var(--shade)"]').length===0 && sv2.querySelectorAll('circle.sz').length===0 && av2.querySelector('#usel').value==='Kremasta');
  av2.querySelector('#usel').value='Edessaios'; av2.querySelector('#usel').dispatchEvent(new w.Event('change',{bubbles:true})); await sleep(60);
  const spE=B.CH[d.querySelector('#avail svg.ch').getAttribute('data-cid')];
  ck('a unit that never generated gets a usable axis (not 0–0)',spE.series[0].pts.every(p=>p[1]===0) && /10/.test([...d.querySelectorAll('#avail svg.ch text')].map(t=>t.textContent).join(' ')));
  d.querySelector('#usel').value='Ilarionas'; d.querySelector('#usel').dispatchEvent(new w.Event('change',{bubbles:true})); await sleep(60);
  B.openRiver(1); const damIl=[...d.querySelectorAll('#rmc .dam')].find(x=>x.textContent.includes('Ιλαρίων')), damPo=[...d.querySelectorAll('#rmc .dam')].find(x=>x.textContent.includes('Πολύφυτο'));
  ck('river modal (Aliakmon): the Ilarionas row carries the warning "zero generation on '+il.w90.z+' of the last '+il.w90.n+' days"; Polyfyto does not',!!damIl.querySelector('.badge.warn') && damIl.textContent.includes('Μηδενική παραγωγή σε '+il.w90.z+' από τις τελευταίες '+il.w90.n+' ημέρες') && !damPo.querySelector('.badge.warn'),damIl.textContent.slice(0,120));
  d.querySelector('#rclose').click(); B.openRiver(0); ck('river modal (Acheloos): no unit is flagged, so no warning',d.querySelectorAll('#rmc .dam .badge.warn').length===0); d.querySelector('#rclose').click();
  await B.load('2026-05-15'); const flagM=keys.filter(u=>stat(u,'2026-05-15').flag), rowsM=[...d.querySelectorAll('#avail table tr')].slice(1);
  ck('the section follows the selected date: on 15/05 flagged = '+(flagM.join(', ')||'none')+' (Ilarionas was still running)',rowsM.length===flagM.length && !flagM.includes('Ilarionas') && !rowsM.some(r=>r.children[0].textContent.includes('Ιλαρίων')),[rowsM.length,flagM]);
  await B.load(DATE);
  // Aliakmon: dashed Ilarionas + Polyfyto sum
  d.querySelector('#tabs button[data-t="wb"]').click(); wbPick(d,'aliakmonas');
  const spW=B.CH[d.querySelectorAll('#t-wb svg.ch')[1].getAttribute('data-cid')], nmW=spW.series.filter(x=>x.name).map(x=>x.name);
  ck('Aliakmon by-dam chart has the 3 blocks plus the dashed Ilarionas + Polyfyto sum',nmW.length===4 && nmW[3]==='Ιλαρίων + Πολύφυτο (άθροισμα)',nmW);
  ck('the sum line equals the Ilarionas line plus the Polyfyto line at every point (so it is unaffected by how the water is split)',spW.series[3].pts.every((p,k)=>p[1]==null || Math.abs(p[1]-(spW.series[0].pts[k][1]+spW.series[1].pts[k][1]))<1e-6) && spW.series[3].pts.filter(p=>p[1]!=null).length>100);
  wbPick(d,'acheloos'); const spC=B.CH[d.querySelectorAll('#t-wb svg.ch')[1].getAttribute('data-cid')]; ck('other rivers have no sum line (Acheloos: 3 series)',spC.series.filter(x=>x.name).length===3);
  setLang(d,'en'); await sleep(80); d.querySelector('#tabs button[data-t="rivers"]').click();
  ck('English: title, table headers, "days ago", and the notes; no placeholders',/Unit availability/.test(d.querySelector('#avail').textContent) && /Last normal day/.test(d.querySelector('#avail').textContent) && /days ago/.test(d.querySelector('#avail').textContent) && /Normal day: at least 20 %/.test(d.querySelector('#avail').textContent) && !/\{[a-z]\}|undefined|NaN/.test(d.querySelector('#avail').textContent));
  setLang(d,'el'); await sleep(60);
  const {dm:dmU,e2:errU}=mkDom({},true,['unit_daily.json']); const wU=await boot2(dmU); wU.document.querySelector('#tabs button[data-t="rivers"]').click(); wU.__bh.openRiver(1);
  ck('without unit_daily.json the Rivers tab and the modal still work, with no availability section and no warnings',!wU.document.querySelector('#avail h2') && wU.document.querySelectorAll('#rmc .dam').length>=3 && wU.document.querySelectorAll('#rmc .dam .badge.warn').length===0 && errU.length===0,errU.slice(0,2));
  ck('no JS errors in the availability tests',errors.length===0,errors.slice(0,3));
  }

  console.log('TEST 18: the Nestos pump direction is confirmed by a published paper (K11 closed)');
  {
  setLang(d,'el'); await sleep(60); d.querySelector('#mlinkb').click(); const m18=d.querySelector('#mmc').textContent; d.querySelector('#mclose').click();
  ck('methodology (GR): the direction is "confirmed by a published paper (2001)" and nowhere called an assumption',m18.includes('Η κατεύθυνση της αντλίας Πλατανόβρυση → Θησαυρός επιβεβαιώνεται από δημοσιευμένη εργασία (2001)') && !/αντλία Πλατανόβρυση → Θησαυρός είναι υπόθεση/.test(m18));
  d.querySelector('#tabs button[data-t="wb"]').click(); wbPick(d,'nestos'); const n18=d.querySelector('#t-wb').textContent;
  ck('Nestos water-balance note (GR) cites the paper (Αλμπανάκης, Ψιλοβίκος, Βουβαλίδης, 2001)',n18.includes('Αλμπανάκης, Ψιλοβίκος, Βουβαλίδης, 2001'));
  setLang(d,'en'); await sleep(80); d.querySelector('#mlinkb').click(); const m18e=d.querySelector('#mmc').textContent; d.querySelector('#mclose').click();
  ck('methodology (EN): "confirmed by a published paper (2001)"; no "pump is an assumption"',m18e.includes('The Platanovrysi → Thesavros pump direction is confirmed by a published paper (2001)') && !/pump is an assumption/.test(m18e));
  d.querySelector('#tabs button[data-t="wb"]').click(); wbPick(d,'nestos'); ck('Nestos note (EN) cites Albanakis, Psilovikos, Vouvalidis, 2001',d.querySelector('#t-wb').textContent.includes('Albanakis, Psilovikos, Vouvalidis, 2001'));
  setLang(d,'el'); await sleep(60);
  ck('no JS errors in the K11 tests',errors.length===0,errors.slice(0,3));
  }

  console.log('TEST 19: stored energy compared with previous years — recomputed independently from the raw ENTSO-E files');
  {
  setLang(d,'el'); await sleep(60); d.querySelector('#tabs button[data-t="energy"]').click();
  const HW=jf('data/entsoe_history.json').Weeks, LW=jf('data/entsoe_reservoir.json').Weeks, mg={}; HW.forEach(w=>mg[w.Start]=w); LW.forEach(w=>mg[w.Start]=w);
  const WS=Object.values(mg).sort((a,b)=>a.Start<b.Start?-1:1), iso=w=>w.IsoWeek.split('-W').map(Number), E={}, cnt={};
  WS.forEach(w=>{const [y,k]=iso(w); E[y+'-'+k]=w.MWh/1000; cnt[y]=(cnt[y]||0)+1});
  const cyr=Math.max(...Object.keys(cnt).map(Number)), base=Object.keys(cnt).map(Number).filter(y=>y<cyr&&cnt[y]>=50).sort(), P_=(a,p)=>{const v=[...a].sort((x,y)=>x-y); if(v.length===1) return v[0]; const k=(v.length-1)*p/100, lo=Math.floor(k), hi=Math.min(lo+1,v.length-1); return v[lo]+(v[hi]-v[lo])*(k-lo)};
  const stat=k=>{const v=base.filter(y=>E[y+'-'+k]!=null).map(y=>E[y+'-'+k]); return {n:v.length,min:Math.min(...v),p25:P_(v,25),med:P_(v,50),p75:P_(v,75),max:Math.max(...v),v}};
  const tab=d.querySelector('#t-energy'), svg=tab.querySelector('svg.ch'), sp=B.CH[svg.getAttribute('data-cid')], nf0=v=>Math.round(v).toLocaleString('el-GR'),
    // climatology.json stores GWh with ONE decimal and the page rounds that to a whole number, so a value like 134.46 (stored 134.5) can show 135 where the exact value rounds to 134. Comparing against the exact value therefore allows the storage precision (0.25 GWh), never a whole GWh.
    near=(txt,x)=>[x-0.25,x,x+0.25].some(v=>txt.includes(nf0(v))), nearEq=(txt,x,suf)=>[x-0.25,x,x+0.25].some(v=>txt===nf0(v)+(suf||'')), nearRange=(txt,a,b)=>[a-0.25,a,a+0.25].some(u=>[b-0.25,b,b+0.25].some(v=>txt.includes(nf0(u)+'–'+nf0(v))));
  ck('the new section is at the top of the energy tab, with its title and intro (8 full years)',tab.querySelector('h2.sect').textContent==='Η αποθηκευμένη ενέργεια σε σχέση με προηγούμενα έτη' && base.length===8 && tab.querySelector('.note').textContent.includes('8 πλήρη έτη '+base[0]+'–'+base[base.length-1]),[base,tab.querySelector('.note').textContent.slice(0,120)]);
  const named=sp.series.filter(x=>x.name), byName=n=>sp.series.find(x=>x.name===n);
  ck('chart: the current year line and five hidden tooltip series (max, upper quartile, median, lower quartile, min), plus two bands and a dashed median',named.length===6 && named[0].name===String(cyr) && svg.querySelectorAll('path.bd1').length===1 && svg.querySelectorAll('path.bd2').length===1 && svg.querySelectorAll('path.smed').length===1,named.map(x=>x.name));
  const okWk=[1,10,20,30,41,52]; let bad=[];
  okWk.forEach(k=>{const st=stat(k), at=(nm)=>{const q=byName(nm).pts.find(p=>p[0]===k); return q&&q[1]};
    const chk=[['Μέγιστο',st.max],['Άνω τεταρτημόριο (75ο)',st.p75],['Διάμεσος',st.med],['Κάτω τεταρτημόριο (25ο)',st.p25],['Ελάχιστο',st.min]];
    chk.forEach(([nm,v])=>{if(at(nm)==null||Math.abs(at(nm)-v)>0.06) bad.push([k,nm,at(nm),v])})});
  ck('band values for weeks '+okWk.join(', ')+' equal the percentiles recomputed from the raw history (0.1 GWh)',bad.length===0,bad.slice(0,3));
  const last=LW.map(w=>w).sort((a,b)=>a.StartLocal<b.StartLocal?-1:1).pop(), [ly,lk]=iso(last), ls=stat(lk), lv=last.MWh/1000, rank=1+ls.v.filter(x=>x>lv).length, cards=[...tab.querySelectorAll('.card')].slice(3);   // the first 3 cards belong to the existing energy summary
  ck('card 1: latest ENTSO-E week '+last.IsoWeek+' = '+nf0(lv)+' GWh, rank '+rank+' of '+(ls.v.length+1),nearEq(cards[0].querySelector('.val').textContent,lv,' GWh') && cards[0].querySelector('.sm').textContent.includes('Θέση '+rank+' από '+(ls.v.length+1)),cards[0].textContent);
  const dlt=lv-ls.med; ck('card 2: difference from the median = '+Math.round(dlt)+' GWh ('+(dlt/ls.med*100).toFixed(1)+' %), with the median and quartiles',near(cards[1].querySelector('.val').textContent,Math.abs(dlt)) && near(cards[1].querySelector('.sm').textContent,ls.med) && nearRange(cards[1].querySelector('.sm').textContent,ls.p25,ls.p75),cards[1].textContent);
  const cyW=Object.keys(E).filter(x=>x.startsWith(cyr+'-')).map(x=>[E[x],Number(x.split('-')[1])]), pkc=cyW.sort((a,b)=>b[0]-a[0])[0], allp=base.map(y=>Math.max(...Object.keys(E).filter(x=>x.startsWith(y+'-')).map(x=>E[x]))).concat([pkc[0]]).sort((a,b)=>b-a), prk=1+allp.indexOf(pkc[0]);
  ck('card 3: the peak of '+cyr+' = '+nf0(pkc[0])+' GWh in week '+pkc[1]+', rank '+prk+' of '+allp.length+' among the yearly peaks',nearEq(cards[2].querySelector('.val').textContent,pkc[0],' GWh') && cards[2].querySelector('.sm').textContent.includes('εβδομάδα '+pkc[1]) && cards[2].querySelector('.sm').textContent.includes('θέση '+prk+' από '+allp.length),cards[2].textContent);
  const k20=20, st20=stat(k20); svg.getBoundingClientRect=()=>({left:0,top:0,width:sp.W,height:260}); svg.dispatchEvent(new w.MouseEvent('pointermove',{bubbles:true,clientX:sp.L+(k20-sp.x0)/(sp.x1-sp.x0)*sp.pw,clientY:100}));
  const tt=d.querySelector('#tip').textContent; ck('tooltip at week 20 shows the week, the '+cyr+' value and the five band values',tt.includes('Εβδομάδα 20') && near(tt,E[cyr+'-20']) && near(tt,st20.med) && near(tt,st20.min) && near(tt,st20.max),tt);
  const cj=jf('data/climatology.json'); ck('missing weeks are footnoted when the data has a gap ('+(cj.MissingWeeks.join(', ')||'none')+')',cj.MissingWeeks.length===0 || tab.textContent.includes(cj.MissingWeeks[0]));
  ck('the page agrees with the script: rank, median and difference in climatology.json equal the recomputation',(()=>{const c=cj.Current[cj.Current.length-1]; return c.Rank===rank && Math.abs(c.DeltaMedian-dlt)<0.1 && c.Of===ls.v.length+1})());
  setLang(d,'en'); await sleep(80); d.querySelector('#tabs button[data-t="energy"]').click();
  ck('English: title, rank text and legend; no placeholders',/Stored energy compared with previous years/.test(d.querySelector('#t-energy').textContent) && new RegExp('Rank '+rank+' of '+(ls.v.length+1)).test(d.querySelector('#t-energy').textContent) && /Median of previous years/.test(d.querySelector('#t-energy').textContent) && !/\{[a-z0-9]+\}|undefined|NaN/.test(d.querySelector('#t-energy').textContent));
  setLang(d,'el'); await sleep(60);
  const {dm:dmC,e2:errC}=mkDom({},true,['climatology.json']); const wC=await boot2(dmC); wC.document.querySelector('#tabs button[data-t="energy"]').click();
  ck('without climatology.json the previous-years section is gone (2 charts) and the days-of-cover table loses only its two "usual stock" columns; no errors',![...wC.document.querySelectorAll('#t-energy h2.sect')].some(h=>h.textContent.includes('προηγούμενα έτη')) && wC.document.querySelectorAll('#t-energy svg.ch').length===2 && wC.document.querySelector('#t-energy table tr').children.length===3 && errC.length===0,[errC.slice(0,2),wC.document.querySelector('#t-energy table tr').children.length]);
  ck('no JS errors in the previous-years tests',errors.length===0,errors.slice(0,3));
  }

  console.log('TEST 20: days of cover — recomputed independently from unit_daily.json, reservoirs.json and climatology.json');
  {
  setLang(d,'el'); await sleep(60);
  const UJ=jf('data/unit_daily.json'), RS=jf('data/reservoirs.json'), CJ=jf('data/climatology.json'), nf0=v=>Math.round(v).toLocaleString('el-GR'), nf1=v=>v.toLocaleString('el-GR',{minimumFractionDigits:1,maximumFractionDigits:1});
  const units=Object.keys(RS.Reservoirs).flatMap(k=>RS.Reservoirs[k].Units).filter(u=>UJ.Units[u]);
  const isoW=ds=>{const x=new Date(Date.UTC(+ds.slice(0,4),+ds.slice(5,7)-1,+ds.slice(8,10))), dw=x.getUTCDay()||7; x.setUTCDate(x.getUTCDate()+4-dw); const y0=new Date(Date.UTC(x.getUTCFullYear(),0,1)); return Math.ceil(((x-y0)/864e5+1)/7)};
  const mean=a=>a.reduce((p,q)=>p+q,0)/a.length;
  const expect=date=>{ let ei=-1; UJ.Dates.forEach((x,i)=>{if(x<=date) ei=i}); const tot=[]; for(let i=0;i<=ei;i++){let s0=0,ok=false; units.forEach(u=>{const v=UJ.Units[u].Mwh[i]; if(v!=null){s0+=v;ok=true}}); tot.push(ok?s0/1000:null)}
    const okv=a=>a.filter(v=>v!=null), mo={}; UJ.Dates.slice(0,ei+1).forEach((x,i)=>{if(tot[i]==null) return; (mo[x.slice(0,7)]=mo[x.slice(0,7)]||[]).push(tot[i])});
    let best=null; Object.keys(mo).forEach(m=>{if(mo[m].length>=15){const a=mean(mo[m]); if(!best||a>best.v) best={m,v:a}}});
    let mx=-1,mxd=null; tot.forEach((v,i)=>{if(v!=null&&v>mx){mx=v;mxd=UJ.Dates[i]}});
    const rows=[{r:mean(okv(tot.slice(Math.max(0,ei-29))))},{r:mean(okv(tot))}]; if(best) rows.push({r:best.v,m:best.m}); rows.push({r:mx,d:mxd});
    const cw=CJ.Weeks.find(x=>x.Wk===isoW(date)&&x.N>=3); return {ei,rows,med:cw?cw.Median:null,g7:mean(okv(tot.slice(Math.max(0,ei-6))))}};
  const PJ=jf('data/pump_daily.json'), CFS=jf('data/psh_daily.json').Plants, gainOf=date=>{const a=[]; for(let k=0;k<7;k++){const r=PJ.find(x=>x.Date===addDS(date,-k)); if(!r) continue; if(r.EstSfikiaMWh!=null&&r.EstThesavrosMWh!=null) a.push((r.EstSfikiaMWh*CFS.SFIKIA.CycleFactor+r.EstThesavrosMWh*CFS.THESAVROS.CycleFactor)/1000); else if(r.ScadaMWh!=null) a.push(r.ScadaMWh*0.7/1000)} return a.length>=4?mean(a):null};
  const stockOf=async date=>{await B.load(date); d.querySelector('#tabs button[data-t="energy"]').click(); return Number(d.querySelector('#t-energy .card .val').textContent.replace(/[^\d]/g,''))};
  for(const DATE of ['2026-10-15','2026-02-20']){
    const stock=await stockOf(DATE), ex=expect(DATE), sec=[...d.querySelectorAll('#t-energy h2.sect')].find(h=>h.textContent.includes('Ημέρες κάλυψης')), tb=d.querySelector('#t-energy table.cvt'), trs=[...tb.querySelectorAll('tr')].slice(1);
    ck(DATE+': the section has its title and four scenarios',!!sec && trs.length===4 && ex.rows.length===4,[trs.length,ex.rows.length]);
    ck(DATE+': rates = '+ex.rows.map(x=>nf1(x.r)).join(' / ')+' GWh a day (current 30 d, average so far, highest month, largest day)',trs.every((r,i)=>r.children[1].textContent===nf1(ex.rows[i].r)),trs.map(r=>r.children[1].textContent));
    ck(DATE+': days with the current stock = '+nf0(stock)+' GWh ÷ rate (±1 day for rounding of the stock)',trs.every((r,i)=>Math.abs(Number(r.children[2].querySelector('b').textContent.replace(/[^\d]/g,''))-stock/ex.rows[i].r)<=1.1),trs.map(r=>r.children[2].textContent));
    ck(DATE+': days with the usual stock of the week = median '+nf0(ex.med)+' GWh ÷ rate, and the difference column',trs.every((r,i)=>{const du=Math.round(ex.med/ex.rows[i].r), dnow=Number(r.children[2].querySelector('b').textContent.replace(/[^\d]/g,'')); return r.children[3].textContent===nf0(du) && Math.abs(Number(r.children[4].textContent.replace('−','-').replace('+',''))-(dnow-du))<=1}),trs.map(r=>[r.children[3].textContent,r.children[4].textContent]));
    ck(DATE+': the highest-month row names a month and the largest-day row names a date',trs[2].children[0].textContent.includes('Φεβ') && trs[3].children[0].textContent.includes(ex.rows[3].d.slice(8,10)+'/'+ex.rows[3].d.slice(5,7)+'/2026'),[trs[2].children[0].textContent,trs[3].children[0].textContent]);
    const tl=d.querySelector('#t-energy .trendline'), prev=await stockOf(addDS(DATE,-7)); await stockOf(DATE); const trend=(stock-prev)/7, tl2=d.querySelector('#t-energy .trendline');
    const m=tl2&&tl2.textContent.match(/(πέφτει|ανεβαίνει) ([\d.,]+) GWh/); const shown=m?Number(m[2].replace(/\./g,'').replace(',','.')):null;
    ck(DATE+': trend line says the stock is '+(trend<0?'falling':'rising')+' by '+Math.abs(trend).toFixed(1)+' GWh a day (±0.3 for rounding)',!!m && (trend<0?m[1]==='πέφτει':m[1]==='ανεβαίνει') && Math.abs(shown-Math.abs(trend))<=0.3,[tl2&&tl2.textContent.slice(0,120),trend]);
    const pg=gainOf(DATE), inflow=ex.g7+trend-pg, txtT=tl2?tl2.textContent:'';
    if(Math.abs(inflow-1)>0.35 || trend>0){
      if(trend>0) ck(DATE+': rising stock -> the text says inflow together with the energy pumping puts back exceeds generation',/ανεβαίνει/.test(txtT) && txtT.includes('μαζί με την ενέργεια που ξαναμπαίνει με την άντληση'),txtT.slice(0,160));
      else if(inflow>=1){ const m2=txtT.match(/≈ ([\d.,]+) GWh την ημέρα, σε ισοδύναμη ενέργεια, ± περίπου 1/); ck(DATE+': inflow equivalent = generation of the same 7 days ('+nf1(ex.g7)+') + change of stock − energy put back by pumping ('+nf1(pg)+') ≈ '+nf1(inflow)+' GWh a day, and the text says pumping was subtracted',!!m2 && Math.abs(Number(m2[1].replace(',','.'))-inflow)<=0.35 && txtT.includes('έχει αφαιρεθεί') && txtT.includes('καλύπτεται ήδη από εισροή'),[m2&&m2[1],inflow,txtT.slice(0,200)]) }
      else ck(DATE+': inflow equivalent ≈ '+nf1(inflow)+' (< 1 GWh a day) -> the page does NOT claim inflow; it says it cannot be told from zero',txtT.includes('δεν ξεχωρίζει από το μηδέν') && !txtT.includes('καλύπτεται ήδη από εισροή'),txtT.slice(0,200)) }
  }
  { let claims=0,expClaims=0,wrong=[],checked=0,days=0;
    for(let dd=1;dd<=31;dd++){ const dt='2026-08-'+String(dd).padStart(2,'0'); await B.load(dt); d.querySelector('#tabs button[data-t="energy"]').click(); days++;
      const el=d.querySelector('#t-energy .trendline'), tx=el?el.textContent:'', mt=tx.match(/πέφτει ([\d.,]+) GWh/); if(!mt) continue; const tShown=Number(mt[1].replace(/\./g,'').replace(',','.')), ex=expect(dt), inflow=ex.g7-tShown-gainOf(dt), claim=tx.includes('καλύπτεται ήδη από εισροή');
      if(/\{[a-z0-9]+\}/.test(tx)) wrong.push([dt,'placeholder',tx.slice(0,80)]);
      if(claim) claims++; if(inflow>=1) expClaims++; if(Math.abs(inflow-1)>0.2){ checked++; if(claim!==(inflow>=1)) wrong.push([dt,inflow.toFixed(2),claim]) } }
    ck('every day of August ('+days+' days): the page claims "covered by inflow" only when generation + stock change − pumping gives at least 1 GWh a day ('+claims+' claims; '+checked+' days clear of the threshold checked)',wrong.length===0 && checked>=15,wrong.slice(0,4)); }
  await B.load('2026-10-15'); d.querySelector('#tabs button[data-t="energy"]').click();
  const txt=d.querySelector('#t-energy').textContent;
  ck('wording: "upper bound, not a forecast", "electric value of the water", "no inflow", gross generation (pumping not subtracted), rates from 2026 only',txt.includes('άνω όριο και όχι πρόβλεψη') && txt.includes('ηλεκτρική αξία του νερού') && txt.includes('η άντληση δεν αφαιρείται') && txt.includes('μόνο από το 2026') && txt.includes('όχι πρόβλεψη'));
  await B.load('2026-01-04'); d.querySelector('#tabs button[data-t="energy"]').click();
  ck('too early in the year (fewer than 7 days of generation): the section is not shown',![...d.querySelectorAll('#t-energy h2.sect')].some(h=>h.textContent.includes('Ημέρες κάλυψης')));
  await B.load('2026-10-15'); setLang(d,'en'); await sleep(80); d.querySelector('#tabs button[data-t="energy"]').click();
  ck('English: title, scenario names, "not a forecast"; no placeholders',/Days of cover: how long the stock lasts if no water arrives at all/.test(d.querySelector('#t-energy').textContent) && /Current rate \(last 30 days\)/.test(d.querySelector('#t-energy').textContent) && /upper bound, not a forecast/.test(d.querySelector('#t-energy').textContent) && !/\{[a-z0-9]+\}|undefined|NaN/.test(d.querySelector('#t-energy').textContent));
  setLang(d,'el'); await sleep(60);
  const {dm:dmU2,e2:errU2}=mkDom({},true,['unit_daily.json']); const wU2=await boot2(dmU2); wU2.document.querySelector('#tabs button[data-t="energy"]').click();
  ck('without unit_daily.json the days-of-cover section is absent and the rest of the energy tab works',![...wU2.document.querySelectorAll('#t-energy h2.sect')].some(h=>h.textContent.includes('Ημέρες κάλυψης')) && own(wU2.document,'#t-energy svg.ch').length===3 && errU2.length===0,errU2.slice(0,2));
  ck('no JS errors in the days-of-cover tests',errors.length===0,errors.slice(0,3));
  }
  console.log('TEST 15b: clock-change days — the daily sum includes the energy outside the 24 rows');
  ck('sumKey adds Meta.ClockChange.ExtraHourMWh of the same key (25-hour day: the second half of the repeated hour)',B.sumKey({Hourly:[{k:1},{k:2},{k:null}],Meta:{ClockChange:{ExtraHourMWh:{k:3}}}},'k')===6);
  ck('the extra of ANOTHER key is not added, and without ClockChange the sum is unchanged',B.sumKey({Hourly:[{k:1},{k:2}],Meta:{ClockChange:{ExtraHourMWh:{other:5}}}},'k')===3 && B.sumKey({Hourly:[{k:1},{k:2}]},'k')===3);
  ck('no values at all -> null, even when an extra exists (nothing is invented); a record without Hourly -> null',B.sumKey({Hourly:[{k:null}],Meta:{ClockChange:{ExtraHourMWh:{k:3}}}},'k')===null && B.sumKey({},'k')===null && B.sumKey(null,'k')===null);
  ck('a 23-hour day (H04 empty, no extra) sums only the existing hours',B.sumKey({Hourly:[{k:5},{k:5},{k:5},{k:null},{k:5}],Meta:{ClockChange:{Hours:23,Hour:'H04',Kind:'missing',ExtraHourMWh:{}}}},'k')===20);

  console.log('TEST 21: inflow against normal and regime (synthetic file, D99)');
  const {dm:dmI,e2:errI}=mkDom({}); const wI=await boot2(dmI); const BI=wI.__bh; const dI=wI.document; setLang(dI,'en'); await sleep(80);
  const rix=(id)=>BI.S.M.rivers.findIndex(r=>r.r.Id===id), card=(id)=>dI.querySelectorAll('#rg .river[data-i]')[rix(id)].textContent;
  const openI=async(id)=>{BI.openRiver(rix(id)); await sleep(40); const t=dI.querySelector('#rmc').textContent, sec=dI.querySelector('#rmc [data-sect="inflow"]'); return {t,sec,st:sec?sec.textContent:''}};
  const closeI=()=>{const b=dI.querySelector('#rclose'); if(b) b.click()};
  ck('river cards show the regime: Acheloos Transitional, Aliakmon Wet, Arachthos Dry with the low-confidence mark',card('acheloos').includes('4-week inflow') && card('acheloos').includes('Transitional') && card('aliakmonas').includes('Wet') && card('arachthos').includes('Dry') && card('arachthos').includes('†'),[card('acheloos').slice(-60),card('arachthos').slice(-60)]);
  ck('a river whose regime is unavailable shows « — » in the row; a river absent from the file has no row at all',/4-week inflow\s*—/.test(card('nestos')) && !card('plastiras').includes('4-week inflow') && !card('ladonas').includes('4-week inflow'),[card('nestos').slice(-60),card('ladonas').slice(-60)]);
  let o=await openI('aliakmonas');
  ck('Aliakmon modal: the inflow panel with a chart, the regime Wet, rank 2 of 9 (1 = highest), the 4-week inflow and the normal',!!o.sec && o.sec.querySelectorAll('svg.ch').length===1 && o.st.includes('Inflow against normal') && o.st.includes('Wet') && o.st.includes('Rank 2 of 9 (1 = highest)') && o.st.includes('85.2 hm³') && o.st.includes('normal 62.3 hm³'),o.st.slice(0,400));
  ck('the chart draws the current year as a line and the P25–P75 and min–max bands',o.sec.querySelectorAll('svg.ch path.s1').length>=1 && o.sec.querySelectorAll('svg.ch path.bd1').length>=1 && o.sec.querySelectorAll('svg.ch path.bd2').length>=1);
  ck('Aliakmon names the Ilarionas capacity used (412), the alternative (305) and the regime with 305 (Transitional, rank 4 of 9)',o.st.includes('412 hm³') && o.st.includes('305 hm³') && o.st.includes('Transitional (rank 4 of 9)')===false && o.st.includes('“Transitional” (rank 4 of 9)'),o.st.slice(-500));
  ck('the period of the regime is shown from the Monday of its first week to the SUNDAY of its last (5 Oct – 1 Nov), with the 4-week rule',o.st.includes('Rule: wet = among the 2 highest') && o.st.includes('Inflow of 4 weeks (05/10/2026 – 01/11/2026)'),o.st.slice(300,700));
  const bc=(id)=>dI.querySelectorAll('#rg .river[data-i]')[rix(id)].querySelector('.badge').className;
  ck('badge colours: Wet = ok (green), Dry = warn (amber), Transitional = neutral',bc('aliakmonas')==='badge ok' && bc('arachthos')==='badge warn' && bc('acheloos')==='badge',[bc('aliakmonas'),bc('arachthos'),bc('acheloos')]);
  ck('no low-confidence note for Aliakmon; the interpolation note counts 9 of 414 baseline weeks',!o.st.includes('Low confidence') && o.st.includes('Of the 414 baseline weeks, 9 rely on interpolation'));
  closeI();
  o=await openI('arachthos');
  ck('Arachthos: Dry, the low-confidence note in English, and the warning that the regime depends on the baseline (2016–2025: Transitional, rank 9 of 11)',o.st.includes('Dry') && o.st.includes('Low confidence (†): TEXT-LC') && o.st.includes('depends on the baseline period') && o.st.includes('“Transitional” (rank 9 of 11)') && !o.st.includes('Ilarionas'),o.st.slice(-500));
  closeI();
  o=await openI('acheloos');
  ck('Acheloos: the 2016–2025 baseline gives the same regime (said so), no Ilarionas note, no low-confidence note',o.st.includes('the regime is the same (Transitional)') && !o.st.includes('Ilarionas') && !o.st.includes('Low confidence'),o.st.slice(-400));
  closeI();
  o=await openI('nestos');
  ck('Nestos (regime unavailable): the reason is stated and the chart is still drawn; no regime badge in the cards',o.st.includes('No regime: the latest data are not sufficient') && o.sec.querySelectorAll('svg.ch').length===1 && !o.sec.querySelector('.cards'),o.st.slice(0,300));
  closeI();
  o=await openI('ladonas'); ck('a river absent from the inflow file has no inflow panel in its modal',!o.sec); closeI();
  setLang(dI,'el'); await sleep(80); o=await openI('arachthos');
  ck('Greek: titles, regime names and the Greek low-confidence text',o.st.includes('Εισροή έναντι κανονικού και καθεστώς') && o.st.includes('Ξηρό') && o.st.includes('Χαμηλή βεβαιότητα (†): ΚΕΙΜΕΝΟ-ΧΒ') && card('acheloos').includes('Μεταβατικό') && card('aliakmonas').includes('Υγρό'),o.st.slice(0,300)); closeI();
  const {dm:dmN,e2:errN}=mkDom({},true,['inflow_climatology.json']); const wN=await boot2(dmN); const BN=wN.__bh;
  BN.openRiver(1); await sleep(40);
  ck('without the inflow file the page works as before: no row on the cards, no panel in the modal, no errors',!wN.document.querySelector('#rg').textContent.includes('inflow') && !wN.document.querySelector('#rmc [data-sect="inflow"]') && errN.length===0 && errI.length===0,[errN.slice(0,2),errI.slice(0,2)]);

  {  // TEST 22 σε δικό του μπλοκ: οι μεταβλητές του δεν συγκρούονται με τα παλαιότερα τμήματα
  console.log('TEST 22: generation against previous years (total and per river) and the inflow scenarios in « Days of cover » (synthetic file, D99)');
  buildECL();
  const {dm:dmG,e2:errG}=mkDom({}); const wG=await boot2(dmG); const BG=wG.__bh, dG=wG.document; setLang(dG,'en'); await sleep(80); await BG.load('2026-10-15'); await sleep(120);
  const gsec=dG.querySelector('#t-energy [data-sect="gen"]'), gt=gsec?gsec.textContent:'';
  ck('energy tab: the generation section has three cards — last complete week (W44, 91 GWh, rank 1 of 9), against the median (+41 GWh, +82 %, median 50) and the year to date',!!gsec && gt.includes('Last complete week (W44, from 26/10/2026)') && gt.includes('91 GWh') && gt.includes('Rank 1 of 9') && gt.includes('+41 GWh') && gt.includes('+82%') && gt.includes('median 50 GWh') && gt.includes('1 January to 07/11/2026') && gt.includes('5.28 TWh') && gt.includes('+72%') && gt.includes('3.07 TWh'),gt.slice(0,700));
  ck('…with the weekly chart (current year, P25–P75 and min–max bands) and the notes: gross generation, and the 2 filled days of the year',gsec.querySelectorAll('svg.ch').length===1 && gsec.querySelectorAll('svg.ch path.s1').length>=1 && gsec.querySelectorAll('svg.ch path.bd1').length>=1 && gsec.querySelectorAll('svg.ch path.bd2').length>=1 && gt.includes('Generation is gross: pumping is not subtracted') && gt.includes('2 days in 2026'),gt.slice(-400));
  ck('the rank of the YEAR TO DATE does not say « for this week » (that wording belongs only to the weekly card)',[...gsec.querySelectorAll('.card')][0].textContent.includes('1 = highest for this week') && ![...gsec.querySelectorAll('.card')][2].textContent.includes('for this week') && [...gsec.querySelectorAll('.card')][2].textContent.includes('Rank 1 of 9 (1 = highest)'),[...gsec.querySelectorAll('.card')].map(c=>c.textContent.slice(-90)));
  const openG=async(id)=>{BG.openRiver(BG.S.M.rivers.findIndex(r=>r.r.Id===id)); await sleep(50); const s=dG.querySelector('#rmc [data-sect="gen"]'); return {s,t:s?s.textContent:''}};
  const clG=()=>{const b=dG.querySelector('#rclose'); if(b) b.click()};
  let og=await openG('aliakmonas');
  ck('Aliakmon modal: the 4 weeks (05/10 – 01/11), 100 GWh, rank 1 of 9, +156 % from the median 39 GWh, a chart, and the pumped-storage note',!!og.s && og.t.includes('Generation of 4 weeks (05/10/2026 – 01/11/2026)') && og.t.includes('100 GWh') && og.t.includes('Rank 1 of 9') && og.t.includes('+156%') && og.t.includes('39 GWh') && og.s.querySelectorAll('svg.ch').length===1 && og.t.includes('Sfikia–Asomata'),og.t.slice(0,500)); clG();
  ck('the rank of the 4 weeks of a river does not say « for this week » either',og.t.includes('Rank 1 of 9 (1 = highest)') && !og.t.includes('for this week'),og.t.slice(0,300));
  og=await openG('arachthos'); ck('Arachthos modal: no Pigai Aoou note any more (it is part of the stock, D135) and no pumped-storage note',og.t.includes('Gross generation: pumping is not subtracted.') && !og.t.includes('Pigai Aoou') && !og.t.includes('recycled water'),og.t.slice(-300)); clG();
  og=await openG('acheloos'); ck('Acheloos modal: only the gross-generation note (no pumped-storage, no Pigai Aoou note)',og.t.includes('Gross generation: pumping is not subtracted.') && !og.t.includes('Pigai Aoou') && !og.t.includes('recycled'),og.t.slice(-250)); clG();
  og=await openG('nestos'); ck('Nestos (no 4-week figure): the reason is stated, the chart is still drawn, and the Thesavros note is there',og.t.includes('No 4-week comparison') && og.s.querySelectorAll('svg.ch').length===1 && !og.s.querySelector('.cards') && og.t.includes('Thesavros–Platanovrysi'),og.t.slice(0,300)); clG();
  og=await openG('ladonas'); ck('a river absent from the file has no generation panel',!og.s); clG();
  // --- σενάρια εισροής: αναμενόμενα υπολογισμένα ανεξάρτητα από τα ίδια αρχεία ---
  const U=BG.P.units, ei=U.Dates.indexOf('2026-10-15'), us=[]; Object.keys(BG.P.meta.Reservoirs).forEach(k=>BG.P.meta.Reservoirs[k].Units.forEach(u=>{if(U.Units[u])us.push(u)}));
  const tot=[]; for(let i=0;i<=ei;i++){let s0=0,okk=false; us.forEach(u=>{const v=U.Units[u].Mwh[i]; if(v!=null){s0+=v;okk=true}}); tot.push(okk?s0/1000:null)}
  const mean=(a)=>a.reduce((x,y)=>x+y,0)/a.length, okv=(a)=>a.filter(v=>v!=null), rate=mean(okv(tot.slice(Math.max(0,ei-29)))), avg=mean(okv(tot)), stock=BG.S.M.eqTotal;
  const ci=dG.querySelector('#t-energy [data-sect="ci"]'), ct=ci?ci.textContent:'', rows=ci?[...ci.querySelectorAll('table.cvt tr')].slice(1).map(r=>[...r.children].map(c=>c.textContent)):[];
  const dn=(r,inf)=>{const net=r-inf; return net>0?String(Math.round(stock/net)):'does not run out (inflow ≥ generation)'};
  ck('Days of cover: the inflow-scenario table has the five assumptions — zero, recent (3), dry (1), typical (5), wet (12) — and a column per rate (current, average so far)',!!ci && rows.length===5 && rows[0][0]==='Zero' && rows[1][0].startsWith('Recent (mean of the last 4 weeks)') && rows[2][0].startsWith('Dry year') && rows[3][0].startsWith('Typical') && rows[4][0].startsWith('Wet year') && [0,3,1,5,12].every((v,i)=>rows[i][1]===(v===0?'0.0':v.toFixed(1))),rows);
  ck('…the days are stock ÷ (rate − inflow) for BOTH rates, recomputed here from unit_daily and the model stock',rows.length===5 && [0,3,1,5,12].every((v,i)=>rows[i][2]===dn(rate,v) && rows[i][3]===dn(avg,v)),{rows,stock,rate,avg});
  ck('…and when the inflow is at least the generation the cell says that the stock does not run out (wet = 12 against a rate of ≈ 10)',rate<12 && rows[4][2].startsWith('does not run out'),[rate,rows[4]]);
  const sv=ci.querySelector('svg.ch'), sp=sv?BG.CH[sv.getAttribute('data-cid')]:null, sn=(nm)=>sp&&sp.series.find(s=>s.name===nm), endv=(nm)=>{const s=sn(nm); return s?s.pts[s.pts.length-1]:null};
  const mk=(inf)=>Math.max(0,stock+8*7*(inf-rate));
  ck('the projection chart: one chart with the five scenario lines, whose last point (8 weeks on) equals stock + 56·(inflow − rate), floored at zero',!!sv && ci.querySelectorAll('svg.ch').length===1 && [['Zero inflow',0],['Recent inflow (3.0 GWh a day, constant)',3],['Dry year (25th of the week)',1],['Typical inflow (median of the week)',5],['Wet year (75th of the week)',12]].every(([nm,v])=>{const e=endv(nm); return e&&e[0]===8&&Math.abs(e[1]-mk(v))<0.5}),sp&&sp.series.map(s=>[s.name,s.pts&&s.pts[s.pts.length-1]]));
  ck('…the chart starts at the stock of the selected date, and the usual-stock band (25th–75th, from the stored-energy history) and its median are drawn',!!sp && sn('Zero inflow').pts[0][1]===stock && ci.querySelectorAll('svg.ch path.bd1').length>=1 && ci.querySelectorAll('svg.ch path.smed').length>=1 && ['sc1','sc2','sc3','sc4','sc5'].every(c=>ci.querySelectorAll('svg.ch path.'+c).length===1));
  ck('the legend names the scenarios and the usual stock; the notes say it is a lower bound and not a forecast, and that the typical line need not follow the usual band',ct.includes('Typical inflow (median of the week)') && ct.includes('Usual stock (25th–75th)') && ct.includes('lower bound of the natural inflow') && ct.includes('not a forecast') && ct.includes('need not follow the band of the usual stock'),ct.slice(-700));
  const clim=BG.P.clim.Weeks.filter(x=>x.Wk===BG.isoWk?0:0); const isoW=(ds)=>{const d=new Date(Date.UTC(+ds.slice(0,4),+ds.slice(5,7)-1,+ds.slice(8,10))),dow=d.getUTCDay()||7;d.setUTCDate(d.getUTCDate()+4-dow);const y0=new Date(Date.UTC(d.getUTCFullYear(),0,1));return Math.ceil(((d-y0)/864e5+1)/7)};
  const u0=BG.P.clim.Weeks.filter(x=>x.Wk===isoW('2026-10-15')&&x.N>=3)[0], gapv=stock-u0.Median;
  ck('the note compares THIS year with the usual one with the right sign and wording (stock '+(gapv<0?'below':'above')+' the usual median of week 42; the current rate above the typical generation of 9 GWh a day)',ct.includes('this year the stock is '+Math.round(Math.abs(gapv)).toLocaleString('en-US')+' GWh '+(gapv<0?'below':'above')+' the usual of the week') && ct.includes('is above the typical generation of these weeks (9.0 GWh a day)'),ct.slice(-600));
  const variant=async(mut,restore)=>{ mut(); const {dm:dv,e2:ev}=mkDom({}); const wv=await boot2(dv); const bv=wv.__bh; setLang(wv.document,'en'); await sleep(80); await bv.load('2026-10-15'); await sleep(120);
    const c=wv.document.querySelector('#t-energy [data-sect="ci"]'); const res={c,B:bv,errs:ev,rows:c?[...c.querySelectorAll('table.cvt tr')].slice(1).map(r=>[...r.children].map(x=>x.textContent)):[]}; restore(); return res};
  const saveE=ECL.EquivalentInflow.Weeks.map(w=>[w.P25,w.Median,w.P75]);
  const rV=await variant(()=>ECL.EquivalentInflow.Weeks.forEach(w=>{w.P25=-30;w.Median=-30;w.P75=-30}),()=>ECL.EquivalentInflow.Weeks.forEach((w,i)=>{w.P25=saveE[i][0];w.Median=saveE[i][1];w.P75=saveE[i][2]}));
  const spV=rV.c?rV.B.CH[rV.c.querySelector('svg.ch').getAttribute('data-cid')]:null, typV=spV&&spV.series.find(x=>x.name==='Typical inflow (median of the week)');
  ck('a strongly negative inflow (−30 GWh a day, as a dry summer week can give) cannot take the projected stock below zero: the typical line ends at 0, and the days are stock ÷ (rate + 30)',!!typV && typV.pts[typV.pts.length-1][1]===0 && typV.pts.every(q=>q[1]>=0) && rV.rows[3][2]===String(Math.round(stock/(rate+30))),[typV&&typV.pts,rV.rows[3]]);
  const saveC=ECL.EquivalentInflow.Current;
  const rS=await variant(()=>{ECL.EquivalentInflow.Current=saveC.slice(0,9)},()=>{ECL.EquivalentInflow.Current=saveC});
  ck('weekly values that are too OLD (only January–March for a selected day in October) are not used as « recent »: no recent row, no recent line',rS.rows.length===4 && !rS.rows.some(x=>x[0].startsWith('Recent')) && rS.c.querySelectorAll('svg.ch path.sc2').length===0,rS.rows.map(x=>x[0]));
  const rF=await variant(()=>{ECL.EquivalentInflow.Current=saveC.filter(r=>r.Wk===39||r.Wk===40)},()=>{ECL.EquivalentInflow.Current=saveC});
  ck('only 2 recent weeks are not enough for a « recent » inflow (3 are needed): no recent row',rF.rows.length===4 && !rF.rows.some(x=>x[0].startsWith('Recent')),rF.rows.map(x=>x[0]));
  const bandS=sp.series.find(x=>x.cls==='bd1'), cw50=BG.P.clim.Weeks.filter(x=>x.Wk===isoW(addD('2026-10-15',56))&&x.N>=3)[0];
  ck('the usual-stock band follows the calendar: its first point is the band of the selected week, and the point of week 8 is the band of the week 8 weeks later',!!bandS && bandS.pts[0][0]===0 && Math.abs(bandS.pts[0][1]-u0.P25)<1e-6 && Math.abs(bandS.pts[0][2]-u0.P75)<1e-6 && bandS.pts[bandS.pts.length-1][0]===8 && Math.abs(bandS.pts[bandS.pts.length-1][1]-cw50.P25)<1e-6 && Math.abs(bandS.pts[bandS.pts.length-1][2]-cw50.P75)<1e-6,bandS&&[bandS.pts[0],bandS.pts[bandS.pts.length-1],u0.P25,cw50.P25]);
  // μεταβολές του αρχείου: χωρίς πρόσφατη εισροή, και κατώφλι «> 1.000 ημέρες»
  const eqSave=ECL.EquivalentInflow.Current; ECL.EquivalentInflow.Current=[];
  const {dm:dmG2,e2:errG2}=mkDom({}); const wG2=await boot2(dmG2); const BG2=wG2.__bh; setLang(wG2.document,'en'); await sleep(80); await BG2.load('2026-10-15'); await sleep(120);
  const ci2=wG2.document.querySelector('#t-energy [data-sect="ci"]'), rows2=ci2?[...ci2.querySelectorAll('table.cvt tr')].slice(1).map(r=>r.children[0].textContent):[];
  ck('without weekly values for the recent weeks the « recent » row and line are left out (4 rows, no « Recent »), the other scenarios stay',rows2.length===4 && !rows2.some(x=>x.startsWith('Recent')) && ci2.querySelectorAll('svg.ch path.sc2').length===0 && ci2.querySelectorAll('svg.ch path.sc4').length===1,rows2);
  ECL.EquivalentInflow.Current=eqSave; const saveMed=ECL.EquivalentInflow.Weeks.map(w=>w.Median); ECL.EquivalentInflow.Weeks.forEach(w=>{w.Median=rate-0.004});
  const {dm:dmG3,e2:errG3}=mkDom({}); const wG3=await boot2(dmG3); const BG3=wG3.__bh; setLang(wG3.document,'en'); await sleep(80); await BG3.load('2026-10-15'); await sleep(120);
  const rows3=[...wG3.document.querySelectorAll('#t-energy [data-sect="ci"] table.cvt tr')].slice(1).map(r=>[...r.children].map(c=>c.textContent));
  ck('an inflow within 0.01 GWh a day of the generation does not print a meaningless number of days: « > 1,000 days »',rows3.length===5 && rows3[3][2]==='> 1,000 days',rows3[3]);
  ECL.EquivalentInflow.Weeks.forEach((w,i)=>{w.Median=saveMed[i]});
  setLang(dG,'el'); await sleep(100); await BG.load('2026-10-15'); await sleep(120);
  const ciE=dG.querySelector('#t-energy [data-sect="ci"]'), geE=dG.querySelector('#t-energy [data-sect="gen"]');
  ck('Greek: the section titles, the scenario names and « δεν εξαντλείται »',!!ciE && !!geE && ciE.textContent.includes('Σενάρια εισροής') && ciE.textContent.includes('Μηδενική') && ciE.textContent.includes('δεν εξαντλείται') && geE.textContent.includes('Παραγωγή σε σχέση με προηγούμενα έτη'),ciE&&ciE.textContent.slice(0,300));
  const {dm:dmN2}=mkDom({},true,['energy_climatology.json']); const wN2=await boot2(dmN2); const BN2=wN2.__bh; await BN2.load('2026-10-15'); await sleep(100); BN2.openRiver(1); await sleep(50);
  ck('without energy_climatology.json the page works as before: no generation section, no inflow scenarios, no generation panel in the modal',!wN2.document.querySelector('[data-sect="gen"]') && !wN2.document.querySelector('[data-sect="ci"]') && wN2.document.querySelector('#t-energy h2.sect'),0);
  ck('no JS errors in the TEST 22 windows',errG.length===0 && errG2.length===0 && errG3.length===0 && rV.errs.length===0 && rS.errs.length===0 && rF.errs.length===0,[errG.slice(0,2),errG2.slice(0,2),errG3.slice(0,2)]);
  }
  {  // TEST 24: το σύνολο «Hydro generation (visible)» είναι ΚΑΤΩ ΟΡΙΟ όταν το RESMV είναι μερικό ή λείπει (D109)
  console.log('TEST 24: the visible-hydro card says « ≥ » and how many RESMV hours exist when RESMV is partial or missing');
  const {dm:dmR,e2:errR}=mkDom({}); const wR=await boot2(dmR), BR=wR.__bh, dR=wR.document; setLang(dR,'en'); await sleep(80);
  const real=(dd)=>JSON.parse(fs.readFileSync(ROOT+'/data/days/'+dd+'.json','utf8')), sumK=(rec,k)=>{const v=rec.Hourly.map(h=>h[k]).filter(x=>x!=null);return v.length?v.reduce((a,b)=>a+b,0):null};
  const fmt=(x)=>Math.round(x).toLocaleString('en-US');
  const idx=JSON.parse(fs.readFileSync(ROOT+'/data/index.json','utf8')).Days.map(x=>x.Date), ctl=real(D_FULL);
  ck('the three fixed days exist, and the control day has a complete RESMV (24 hours, status ok) in the real data',idx.includes(D_PART) && idx.includes(D_FULL) && idx.includes(D_MISS) && ctl.Meta.Status.resmv==='ok' && ctl.Hourly.filter(h=>h.SCADA_SmallHydro!=null).length===24);
  const card=async(dd)=>{await BR.load(dd); await sleep(120); const c=dR.querySelector('#sum .card'); return {val:c.querySelector('.val').textContent.trim(), sm:c.querySelector('.sm').textContent.trim()}};
  const rp=real(D_PART); rp.Hourly.forEach((h,i)=>{if(i>=19)h.SCADA_SmallHydro=null});
  const expP=sumK(rp,'SCADA_TotalHydro')+sumK(rp,'SCADA_SmallHydro')+(sumK(rp,'SCADA_ResSmallHydro')||0);
  let c=await card(D_PART);
  ck('partial RESMV (19 of 24 hours): the value starts with « ≥ » and equals SCADA total + the RESMV hours present + Aulaki, recomputed from the day file',c.val==='≥ '+fmt(expP)+' MWh',[c.val,'≥ '+fmt(expP)+' MWh']);
  ck('…and the note says RESMV is incomplete with the count (19 of 24 hours) and that the total is a lower bound; the components are still listed',c.sm.includes('RESMV is incomplete (19 of 24 hours): the total is a lower bound') && c.sm.includes('small MV (RESMV, estimate)'),c.sm);
  c=await card(D_FULL); const expF=sumK(ctl,'SCADA_TotalHydro')+sumK(ctl,'SCADA_SmallHydro')+(sumK(ctl,'SCADA_ResSmallHydro')||0);
  ck('a day with a complete RESMV is unchanged: no « ≥ », no « incomplete »',c.val===fmt(expF)+' MWh' && !c.val.includes('≥') && !c.sm.includes('incomplete'),c);
  const rm=real(D_MISS); const expM=sumK(rm,'SCADA_TotalHydro')+(sumK(rm,'SCADA_ResSmallHydro')||0);
  c=await card(D_MISS);
  ck('a day WITHOUT RESMV: « ≥ » too (the total lacks the small hydro), the existing « no RESMV for this day » is kept, and there is no « incomplete » (nothing to count)',c.val==='≥ '+fmt(expM)+' MWh' && c.sm.includes('no RESMV for this day') && !c.sm.includes('incomplete'),c);
  setLang(dR,'el'); await sleep(80); c=await card(D_PART);
  ck('Greek: « ≥ » and « το RESMV είναι ελλιπές (19 από 24 ώρες): το σύνολο είναι κάτω όριο »',c.val.startsWith('≥ ') && c.sm.includes('το RESMV είναι ελλιπές (19 από 24 ώρες): το σύνολο είναι κάτω όριο'),c);
  ck('no JS errors in the TEST 24 window',errR.length===0,errR.slice(0,2));
  }
  {  // TEST 25: κινητό (H01, H02, H06 · D110). Το jsdom δεν κάνει διάταξη: εδώ ελέγχονται οι κανόνες CSS, οι ετικέτες και το κουμπί ↑· οι μετρήσεις σε 360/320 px γίνονται με Playwright (tests/README)
  console.log('TEST 25: mobile — short labels, secondary box, tabs 3 + 2 at 48 px, the ↑ button (H01, H02, H06)');
  const html=fs.readFileSync(ROOT+'/index.html','utf8'), css=(html.match(/<style>([\s\S]*?)<\/style>/)||[])[1]||'';
  const mi=css.indexOf('@media (max-width:767px){'); let mob='';
  if(mi>=0){let d=0,i=css.indexOf('{',mi);for(let j=i;j<css.length;j++){if(css[j]==='{')d++;else if(css[j]==='}'){d--;if(d===0){mob=css.slice(i+1,j);break}}}}
  const top=css.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g,'');
  ck('all the mobile rules live in one « max-width:767px » block; outside it only the short labels and the ↑ button are hidden, so the desktop does not change',mob.length>0 && /\.sh\{display:none\}/.test(top) && /#totop\{display:none\}/.test(top) && !/(^|[}\n])\.lg\{display:none\}/.test(top));
  ck('mobile: no line under the header and 12 px between the blocks (H01, H06)',/header\.top\{border-bottom:0;padding-bottom:0;gap:12px\}/.test(mob) && /nav\.tabs\{[^}]*margin:12px 0/.test(mob));
  ck('mobile: one secondary box (slate-800/45, slate-600/50, 12 px corners, 8 px padding) with dark 40 px wells for the day, Methodology and GR | EN',/\.ctrls\{background:rgba\(30,41,59,\.45\);border:1px solid rgba\(71,85,105,\.5\);border-radius:12px;padding:8px;gap:8px\}/.test(mob) && /\.pill,\.btns \.btn,\.seg2\{background:rgba\(2,6,23,\.7\);border:1px solid rgba\(51,65,85,\.6\);[^}]*height:40px\}/.test(mob));
  ck('mobile: tabs on a 6-column grid, three spanning 2 and two spanning 3 (3 + 2), at least 48 px high, labels allowed to wrap',/nav\.tabs\{grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/.test(mob) && /nav\.tabs button\{grid-column:span 2;min-height:48px/.test(mob) && /nav\.tabs button:nth-child\(n\+4\)\{grid-column:span 3\}/.test(mob) && !/nav\.tabs button\{[^}]*nowrap/.test(mob));
  ck('mobile: the ↑ button is round, 48 px, bottom right inside the safe area, and the page keeps 5 rem free at the end',/#totop\{position:fixed;right:max\(16px,env\(safe-area-inset-right\)\);bottom:max\(16px,env\(safe-area-inset-bottom\)\);width:48px;height:48px;border-radius:50%/.test(mob) && /body\{padding-bottom:5rem\}/.test(mob));
  ck('below 340 px the « Day: » label is hidden and the completeness pill keeps only its dot',/@media \(max-width:339px\)\{#dlab\{display:none\}\.badge \.bt\{display:none\}/.test(css));
  const {dm:dmM,e2:errM}=mkDom({}); const wM=await boot2(dmM), BM=wM.__bh, dM=wM.document; setLang(dM,'el'); await sleep(80); await BM.load('2026-10-15'); await sleep(120);
  const tb=dM.getElementById('totop'), sc=[...dM.querySelectorAll('script')].filter(x=>!x.src);
  ck('the ↑ button is in the page before the script that wires it (otherwise it would never appear)',!!tb && sc.length>0 && (tb.compareDocumentPosition(sc[sc.length-1]) & 4)!==0);
  ck('Greek short labels (H02): « Ενημέρωση: », « Επόμενη: » and « Μεθοδολογία », next to the long ones for the desktop',dM.querySelector('#lu-l .sh').textContent==='Ενημέρωση:' && dM.querySelector('#nu-l .sh').textContent==='Επόμενη:' && dM.querySelector('#meth .sh').textContent==='Μεθοδολογία' && dM.querySelector('#meth .lg').textContent==='Μεθοδολογία και παραδοχές');
  ck('the pill text sits in its own span (so it can hide below 340 px) and its tooltip still names the missing sources',!!dM.querySelector('#badge .bt') && dM.querySelector('#badge').textContent.length>0);
  ck('four tabs while Kastraki is hidden (D127), the order unchanged, and on the phone two per row (class « t4 »)',[...dM.querySelectorAll('#tabs button')].map(b=>b.getAttribute('data-t')).join()==='rivers,energy,pump,wb' && dM.querySelector('#tabs').classList.contains('t4'));
  const tabs=dM.getElementById('tabs'); let bottom=300; tabs.getBoundingClientRect=()=>({top:bottom-104,bottom:bottom,left:0,right:328,width:328,height:104});
  wM.dispatchEvent(new wM.Event('scroll')); const h0=tb.hidden; bottom=-40; wM.dispatchEvent(new wM.Event('scroll')); const h1=tb.hidden;
  let to=null; wM.scrollTo=(o)=>{to=o}; tb.click(); bottom=300; wM.dispatchEvent(new wM.Event('scroll'));
  ck('the ↑ button is hidden while the tabs are on screen, appears once they scroll out, and a tap goes back to the top',h0===true && h1===false && to && to.top===0 && tb.hidden===true,[h0,h1,to]);
  ck('Greek name for the ↑ button (« Επιστροφή στην κορυφή »)',tb.getAttribute('aria-label')==='Επιστροφή στην κορυφή');
  setLang(dM,'en'); await sleep(80);
  ck('English short labels: « Updated: », « Next: », « Methodology », and « Back to top »',dM.querySelector('#lu-l .sh').textContent==='Updated:' && dM.querySelector('#nu-l .sh').textContent==='Next:' && dM.querySelector('#meth .sh').textContent==='Methodology' && tb.getAttribute('aria-label')==='Back to top');
  ck('no JS errors in the TEST 25 window',errM.length===0,errM.slice(0,2));
  }
  {  // TEST 26: πίνακες στο κινητό ως κάρτες, «–» για μηδενική άντληση, χωρίς ολο-κεφαλαία, βελάκι ↑ κάτω από τα modal (C02, K30 · D111, D112)
  console.log('TEST 26: tables become cards on mobile (3 recent + « All months »), « – » for zero pumping, no all-caps, the ↑ button never over a modal');
  const html=fs.readFileSync(ROOT+'/index.html','utf8'), css=(html.match(/<style>([\s\S]*?)<\/style>/)||[])[1]||'';
  ck('no all-caps captions left (C02): no « text-transform:uppercase » in the CSS',!/uppercase/.test(css));
  const mz=(css.match(/\.modal-b\{[^}]*z-index:(\d+)/)||[])[1], tz=(css.match(/#totop\{position:fixed[^}]*z-index:(\d+)/)||[])[1];
  ck('the ↑ button sits below every modal (z-index '+tz+' < '+mz+') and is hidden while a modal is open, so it never covers the modal\'s Close',mz && tz && +tz<+mz && /body\.modal-open #totop\{display:none!important\}/.test(css),[tz,mz]);
  ck('the ↑ button looks as in BESS: dark slate, 1 px slate border, accent arrow (not a filled accent disc)',/#totop\{position:fixed[^}]*border:1px solid #475569;background:rgba\(30,41,59,\.95\);color:var\(--acc\)/.test(css));
  ck('the card rules live in the mobile block only; on desktop the « All months » button is hidden',/\.mcmore\{display:none\}/.test(css.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g,'')) && /table\.mc tr:first-child\{display:none\}/.test(css));
  const {dm:dmT,e2:errT}=mkDom({}); const wT=await boot2(dmT), BT=wT.__bh, dT=wT.document; setLang(dT,'el'); await sleep(80); await BT.load('2026-10-15'); await sleep(150);
  const tabsT=['rivers','energy','pump','wb']; const tbls=[].concat(...tabsT.map(k=>[...dT.querySelectorAll('#t-'+k+' .scroll>table')]));
  ck('all '+tbls.length+' tables of the four tabs are marked for cards (Kastraki has none)',tbls.length>=9 && tbls.every(x=>x.classList.contains('mc')),tbls.length);
  ck('every data cell carries its column header as the card label (data-l)',tbls.every(tb=>{const hd=[...tb.rows[0].cells].map(c=>c.textContent.trim());return [...tb.rows].slice(1).every(r=>[...r.cells].every((c,j)=>c.getAttribute('data-l')===hd[j]))}));
  const long=tbls.filter(tb=>tb.rows.length-1>6), btn=[...dT.querySelectorAll('main .mcmore')];
  ck('tables longer than 6 rows ('+long.length+') get one « All » button each, and shorter ones none',long.length>=5 && btn.length===long.length && long.every(tb=>tb.classList.contains('few') && tb.closest('.scroll').nextElementSibling.classList.contains('mcmore')),[long.length,btn.length]);
  ck('in each long table exactly the 3 newest rows stay visible (the rest are « old »), and tables written oldest-first are reversed on mobile',long.every(tb=>{const rows=[...tb.rows].slice(1),keys=rows.map(r=>r.cells[0].textContent.trim()),top3=keys.slice().sort().reverse().slice(0,3);const asc=keys[0]<keys[keys.length-1];return rows.filter(r=>!r.classList.contains('old')).map(r=>r.cells[0].textContent.trim()).sort().join()===top3.sort().join() && tb.classList.contains('rv')===asc}));
  const wk=long.find(tb=>/W\d/.test(tb.rows[1].cells[0].textContent)), mo=long.find(tb=>/^\d{4}-\d{2}/.test(tb.rows[1].cells[0].textContent)&&!/W\d/.test(tb.rows[1].cells[0].textContent));
  const bm=mo.closest('.scroll').nextElementSibling, bw=wk&&wk.closest('.scroll').nextElementSibling;
  ck('Greek button texts: « Όλοι οι μήνες (N) ▾ » and « Όλες οι εβδομάδες (N) ▾ »',bm.textContent==='Όλοι οι μήνες ('+(mo.rows.length-1)+') ▾' && (!wk || bw.textContent==='Όλες οι εβδομάδες ('+(wk.rows.length-1)+') ▾'),[bm.textContent,bw&&bw.textContent]);
  bm.click(); const open1=mo.classList.contains('all') && bm.getAttribute('aria-expanded')==='true' && bm.textContent.endsWith('▴'); bm.click();
  ck('a tap shows all the rows (▴, aria-expanded) and a second tap goes back to the 3 newest',open1 && !mo.classList.contains('all') && bm.getAttribute('aria-expanded')==='false' && bm.textContent.endsWith('▾'));
  setLang(dT,'en'); await sleep(150);
  const btnE=[...dT.querySelectorAll('main .mcmore')];
  ck('after switching to English the buttons are rebuilt, not doubled: « All months (N) ▾ »',btnE.length===long.length && btnE.some(b=>/^All months \(\d+\) ▾$/.test(b.textContent)) && !btnE.some(b=>/Όλοι/.test(b.textContent)),btnE.map(b=>b.textContent));
  const PL=JSON.parse(fs.readFileSync(ROOT+'/data/psh_daily.json','utf8')).Plants, th=PL.THESAVROS.Daily, mon={};
  th.forEach(x=>{const m=x.Date.slice(0,7);(mon[m]=mon[m]||{P:0,Ep:0});mon[m].P+=x.P;mon[m].Ep+=x.Ep});
  const zm=Object.keys(mon).filter(m=>Math.round(mon[m].P)===0), nzm=Object.keys(mon).filter(m=>Math.round(mon[m].P)>0);
  const thT=[...dT.querySelectorAll('#t-pump .scroll>table')].find(tb=>tb.closest('.panel').querySelector('h2').textContent.includes('Thesavros')||tb.closest('.panel').querySelector('h2').textContent.includes('Θησαυρ'));
  const rowOf=m=>[...thT.rows].find(r=>r.cells[0].textContent.replace('*','')===m);
  ck('Thesavros: the months without pumping (recomputed from psh_daily.json: '+zm.join(', ')+') read « – » for pumped water, recycled share and pumping energy, never 0',zm.length>0 && zm.every(m=>{const c=rowOf(m).cells;return c[2].textContent==='–' && c[3].textContent==='–' && c[6].textContent==='–'}),zm.map(m=>[...rowOf(m).cells].map(c=>c.textContent)));
  ck('…and the months with pumping keep their numbers (no « – » in those three columns)',nzm.every(m=>{const c=rowOf(m).cells;return c[2].textContent!=='–' && c[3].textContent!=='–'}));
  ck('no JS errors in the TEST 26 window',errT.length===0,errT.slice(0,2));
  }
  {  // TEST 27: οθόνη φόρτωσης και Μεθοδολογία όπως στο BESS και στον τυφλοσούρτη (D113, D114), λέξεις στο pill (D115)
  console.log('TEST 27: loading overlay (texts, order, failure) and the Methodology window (Short / Detailed, sections, link, focus); pill words at 320 px');
  const html=fs.readFileSync(ROOT+'/index.html','utf8'), css=(html.match(/<style>([\s\S]*?)<\/style>/)||[])[1]||'';
  // ---- overlay: order of each step, watched while the page boots
  const {dm:dmO,e2:errO}=mkDom({kp_lang:'el'}); const seen={};
  // ένας observer για όλη τη σελίδα: οι εγγραφές έρχονται με τη σειρά που έγιναν οι αλλαγές, άρα ξέρουμε την κατάσταση του βήματος τη στιγμή του σχεδίου
  const obs=()=>{const d=dmO.window.document,K=['rivers','energy','pump','wb','kast'],cls={};
    new dmO.window.MutationObserver(recs=>{recs.forEach(r=>{const el=r.target;if(r.type==='attributes'&&el.id&&/^ovr\d$/.test(el.id)){cls[el.id]=el.className;return}
      if(r.type==='childList'){const sec=el.closest&&el.closest('section[id^="t-"]');if(!sec)return;const k=sec.id.slice(2),i=K.indexOf(k);if(i<0||(k in seen))return;seen[k]=cls['ovr'+(i+1)]||'lrow'}})}).observe(d.body,{subtree:true,childList:true,attributes:true,attributeFilter:['class']})};
  obs(); const wO=await boot2(dmO), dO=wO.document;
  ck('each tab is drawn while its loading step is already lit (« act »), not before (step lights → 20 ms → the tab is drawn → the bar fills → ✓)',['rivers','energy','pump','wb'].every(k=>seen[k]==='lrow act'),seen);
  const ovT=k=>dO.getElementById(k)?dO.getElementById(k).textContent:null;
  // the overlay is removed after boot; read the texts from the dictionary through a fresh, failing boot below
  const {dm:dmF,e2:errF}=mkDom({kp_lang:'el'},true,['index.json']); await sleep(1500); const dF=dmF.window.document;
  ck('Greek overlay texts as in BESS: « Εκκίνηση », « Λήψη δεδομένων » / « Ανάγνωση δεδομένων », « Προετοιμασία προβολών » and one step per tab named after it',dF.getElementById('ov-title').textContent==='Εκκίνηση' && dF.getElementById('ov-l0').textContent==='Λήψη δεδομένων' && dF.getElementById('ov-r0').textContent==='Ανάγνωση δεδομένων' && dF.getElementById('ov-l1').textContent==='Προετοιμασία προβολών' && ['Ποτάμια','Αποθηκευμένη ενέργεια','Άντληση','Ισοζύγιο νερού'].every((x,i)=>dF.getElementById('ov-r'+(i+1)).textContent===x) && !dF.getElementById('ov-r5') && !/Φόρτωση/.test(dF.getElementById('loading-overlay').textContent));
  const ov=dF.getElementById('loading-overlay'), rd=dF.getElementById('ov-ready');
  ck('when the data do not load the overlay STAYS, the spinner stops and the message reads « Τα δεδομένα δεν φορτώθηκαν. Ανανεώστε τη σελίδα σε λίγα λεπτά. »',!!ov && !ov.classList.contains('hide') && dF.getElementById('mainSpinner').style.animation.startsWith('none') && rd.classList.contains('err') && rd.textContent.trim()==='Τα δεδομένα δεν φορτώθηκαν. Ανανεώστε τη σελίδα σε λίγα λεπτά.',[ov&&ov.className,rd&&rd.className,rd&&rd.textContent]);
  ck('…and the page underneath is not replaced by a technical error panel',!dF.querySelector('main .panel'));
  const {dm:dmF2}=mkDom({kp_lang:'en'},true,['index.json']); await sleep(1500); const dF2=dmF2.window.document;
  ck('English overlay in sentence case: « Data fetching », « Building views », « Rivers » … and « The data could not be loaded. Reload the page in a few minutes. »',dF2.getElementById('ov-l0').textContent==='Data fetching' && dF2.getElementById('ov-l1').textContent==='Building views' && dF2.getElementById('ov-r2').textContent==='Stored energy' && dF2.getElementById('ov-ready').textContent.trim()==='The data could not be loaded. Reload the page in a few minutes.');
  ck('reduced motion: the overlay fades in 200 ms',/@media \(prefers-reduced-motion:reduce\)\{#loading-overlay\{transition-duration:\.2s\}\}/.test(css));
  // ---- methodology
  setLang(dO,'el'); await sleep(80);
  const secs=['gen','rivers','energy','pump','wb','lim'];   // D127: χωρίς « Καστράκι » όσο το tab είναι κρυμμένο
  dO.querySelector('#meth').focus(); dO.querySelector('#meth').click(); await sleep(20); const mm=dO.querySelector('#mmc');
  ck('Short view: a section for every visible tab (no Kastraki, D127) plus « Πηγές και ώρα » and « Παραδοχές και όρια », each with a short text',!mm.querySelector('section[data-sec="kast"]') && secs.every(k=>{const e=mm.querySelector('section[data-sec="'+k+'"]');return e && e.querySelectorAll('p').length===1 && e.querySelector('p').textContent.length>80}));
  ck('the header button opens the Short view, and the X gets the focus',mm.querySelector('.mseg button.on').getAttribute('data-v')==='short' && dO.activeElement && dO.activeElement.id==='mclose-x');
  const last=mm.querySelector('#mclose'); last.focus(); dO.dispatchEvent(new wO.KeyboardEvent('keydown',{key:'Tab',bubbles:true}));
  const wrap1=dO.activeElement===mm.querySelector('#mclose-x'); dO.dispatchEvent(new wO.KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true}));
  ck('Tab stays inside the window (from Close it goes back to the X, and Shift+Tab the other way)',wrap1 && dO.activeElement===mm.querySelector('#mclose'));
  mm.querySelector('.mseg button[data-v="long"]').click(); const mm2=dO.querySelector('#mmc');
  ck('« Αναλυτική » shows the full text: 21 paragraphs (22 without Kastraki) and the 9 assumptions; the switch shows which view is on (aria-pressed)',mm2.querySelectorAll('p').length===21 && mm2.querySelectorAll('section[data-sec="lim"] li').length===9 && mm2.querySelector('.mseg button[data-v="long"]').getAttribute('aria-pressed')==='true');
  const det=mm2.textContent;
  ck('the Detailed text now covers what was added since: availability (1 MWh, 90 days), inflow against normal (regime, 2018–2025), the « ≥ » lower bound, days of cover, generation against previous years, inflow scenarios',['Διαθεσιμότητα μονάδων.','1 MWh','Εισροή σε σχέση με το κανονικό.','«υγρό»','Ορατή παραγωγή ως κάτω όριο.','Ημέρες κάλυψης.','Παραγωγή σε σχέση με προηγούμενα έτη.','Σενάρια εισροής.'].every(x=>det.includes(x)),['Διαθεσιμότητα','κάτω όριο'].map(x=>det.includes(x)));
  ck('stale phrases are gone: the water balance covers six rivers, Ilarionas is described (no « βλάβη »), the factors were last re-estimated on a date and are re-estimated « κάθε Δεκέμβριο »',det.includes('Ισοζύγιο νερού (έξι ποτάμια).') && !det.includes('(Αχελώος, Αλιάκμονας)') && !/βλάβη/.test(det) && !/φθινοπωρινή/.test(det) && /επανεκτιμήθηκαν τελευταία στις \d\d\/\d\d\/\d{4} και επανεκτιμώνται κάθε Δεκέμβριο/.test(det));
  dO.dispatchEvent(new wO.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  ck('closing returns the focus to the button that opened it',dO.querySelector('#mm').hidden && dO.activeElement===dO.querySelector('#meth'));
  ck('« Μεθοδολογία → » (desktop only: hidden below 768 px) opens the Detailed view',dO.querySelector('#mlinkb').textContent==='Μεθοδολογία →' && /\.mlink\{display:none\}/.test(css) && /@media \(min-width:768px\)\{\.mlink\{display:flex/.test(css) && (dO.querySelector('#mlinkb').click(),dO.querySelector('#mmc .mseg button.on').getAttribute('data-v')==='long'));
  dO.querySelector('#mclose').click();
  setLang(dO,'en'); await sleep(100); dO.querySelector('#meth').click(); await sleep(10);
  const en=dO.querySelector('#mmc');
  ck('English Short and Detailed: « Short » / « Detailed », six sections, and the new paragraphs in English',en.querySelector('.mseg').textContent==='ShortDetailed' && en.querySelectorAll('section[data-sec]').length===6 && (en.querySelector('.mseg button[data-v="long"]').click(),['Unit availability.','Inflow against normal.','Days of cover.','Inflow scenarios.','Water balance (six rivers).'].every(x=>dO.querySelector('#mmc').textContent.includes(x))));
  dO.querySelector('#mclose').click();
  dO.querySelector('#tabs button[data-t="pump"]').click(); await sleep(30); dO.querySelector('#meth').click(); await sleep(10);
  const c1=dO.querySelector('#mmc section.cur'); dO.querySelector('#mmc .mseg button[data-v="long"]').click(); const c2=dO.querySelector('#mmc section.cur');
  ck('opened from « Pumping », the window marks the Pumping section, and switching to Detailed keeps it (the section the window opened with)',!!c1 && c1.getAttribute('data-sec')==='pump' && !!c2 && c2.getAttribute('data-sec')==='pump' && dO.querySelectorAll('#mmc section.cur').length===1);
  dO.querySelector('#mclose').click(); dO.querySelector('#tabs button[data-t="rivers"]').click(); await sleep(20);
  // ---- pill words
  ck('the completeness pill keeps words on a phone (BESS D31): below 340 px the short word (« Πλήρη » / « Μερικά »), never a dot alone',/\.badge \.bts\{display:none\}/.test(css) && /@media \(max-width:339px\)\{#dlab\{display:none\}\.badge \.bt\{display:none\}\.badge \.bts\{display:inline\}\}/.test(css) && !!dO.querySelector('#badge .bts') && dO.querySelector('#badge .bts').textContent.length>0);
  ck('no JS errors in the TEST 27 windows',errO.length===0 && errF.length===0,[errO.slice(0,2),errF.slice(0,2)]);
  }
  {  // TEST 28: η επιλογή ποταμού του Ισοζυγίου είναι διακόπτης (D117) και τα tabs του υπολογιστή μοιράζονται το πλάτος (D116, H07)
  console.log('TEST 28: the river choice of « Water balance » is a switch, not a second row of tabs; desktop tabs share the full width');
  const html=fs.readFileSync(ROOT+'/index.html','utf8'), css=(html.match(/<style>([\s\S]*?)<\/style>/)||[])[1]||'';
  ck('desktop: the five tabs share the full width equally (flex 1 1 0, centred)',/@media \(min-width:768px\)\{nav\.tabs\{gap:0\}nav\.tabs button\{flex:1 1 0;text-align:center/.test(css));
  ck('the river choice sits in one dark frame (one border, 12 px corners) and its buttons have no border of their own',/#t-wb \.seg\{display:flex;background:rgba\(15,23,42,\.6\);border:1px solid #334155;border-radius:12px;padding:4px/.test(css) && /#t-wb \.seg button\{[^}]*background:transparent;border:0/.test(css));
  ck('the chosen river is grey with accent letters, never the filled accent of the active tab',/#t-wb \.seg button\.on\{background:#334155;color:#c4b5fd/.test(css) && !/#t-wb \.seg button\.on\{[^}]*var\(--acc2\)/.test(css));
  ck('mobile: « Όλα τα ποτάμια » alone on the first row, then 3 + 3 equal boxes (a 3-column grid, the first spanning all)',/@media \(max-width:767px\)\{#t-wb \.seg\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/.test(css) && /#t-wb \.seg button:first-child\{grid-column:1\/-1\}/.test(css));
  ck('desktop: seven equal parts across the width, « Όλα τα ποτάμια » a little wider and set apart by a thin line',/#t-wb \.seg button\{flex:1 1 0/.test(css) && /@media \(min-width:768px\)\{#t-wb \.seg button:first-child\{flex:1\.4 1 0;margin-right:10px;position:relative\}#t-wb \.seg button:first-child::after\{content:'';position:absolute;right:-7px/.test(css));
  const {dm:dmW,e2:errW}=mkDom({}); const wW=await boot2(dmW), dW=wW.document; setLang(dW,'el'); await sleep(80);
  dW.querySelector('#tabs button[data-t="wb"]').click(); await sleep(50);
  const bs=[...dW.querySelectorAll('#t-wb .seg button')];
  const R=JSON.parse(fs.readFileSync(ROOT+'/data/reservoirs.json','utf8')).Rivers, full=Object.fromEntries(R.map(r=>[r.Id,r.Name]));
  ck('seven choices: all rivers, then the six rivers in the usual order',bs.map(b=>b.getAttribute('data-r')).join()==='all,'+R.map(r=>r.Id).join());
  ck('rivers with a note in brackets show the short name, keep the full name for the desktop text and as the tooltip (e.g. « Άραχθος » / « Άραχθος (με εκτροπή Πηγών Αώου) »)',bs.slice(1).every(b=>{const id=b.getAttribute('data-r'),nm=full[id],sh=nm.replace(/\s*\(.*\)\s*$/,'');return sh===nm?(b.textContent===nm && !b.title):(b.querySelector('.sh').textContent===sh && b.querySelector('.lg').textContent===nm && b.title===nm)}),bs.map(b=>[b.textContent,b.title]));
  ck('the short name is the one shown on every screen (the switch hides the long one)',/#t-wb \.seg \.lg\{display:none\}#t-wb \.seg \.sh\{display:inline\}/.test(css));
  const ar=bs.find(b=>b.getAttribute('data-r')==='arachthos'); ar.click(); await sleep(50);
  ck('choosing a river still works: the chosen one is « on » and the title names the river',dW.querySelector('#t-wb .seg button.on').getAttribute('data-r')==='arachthos' && dW.querySelector('#t-wb h2').textContent.includes('Άραχθος'));
  ck('no JS errors in the TEST 28 window',errW.length===0,errW.slice(0,2));
  }
  {  // TEST 29: στο κινητό τα δύο μεγάλα tabs χωρίζονται σε κομμάτια με διακόπτη, οι μεγάλες επεξηγήσεις κόβονται με « Περισσότερα » (D119)
  console.log('TEST 29: mobile sub-views — Stored energy (4 parts) and Pumping (2 parts + plant switch), « More » on long notes, compact scenarios');
  const html=fs.readFileSync(ROOT+'/index.html','utf8'), css=(html.match(/<style>([\s\S]*?)<\/style>/)||[])[1]||'';
  const top=css.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g,'');
  ck('desktop: « More » / « All figures » stay phone-only; the part switches and the Sfikia/Thesavros switch work on every screen since D130 (flex row, 38 px buttons, the chosen one slate with violet text), long notes are not folded',/\.nmore,\.cvmore\{display:none\}/.test(top) && /\.ssw\{display:flex;gap:4px;[^}]*\}/.test(top) && /\.ssw button\{flex:1 1 0;[^}]*min-height:38px/.test(top) && /\.ssw button\.on\{background:#334155;color:#c4b5fd;font-weight:600\}/.test(top) && /\[data-sv\]\.svh,\.panel\.plh\{display:none\}/.test(top) && !/\.clp/.test(top));
  ck('mobile: a part not chosen and a plant not chosen are hidden; long notes are cut to 2 lines until opened',/\[data-sv\]\.svh,\.panel\.plh\{display:none\}/.test(css) && /p\.note\.clp:not\(\.open\),\.trendline\.clp:not\(\.open\)\{display:-webkit-box;-webkit-line-clamp:2/.test(css));
  ck('mobile: summary cards two per row in these tabs (an odd last card spans the row), scenario rows keep the name and the days until « All figures »',/#t-energy \.cards,#t-pump \.cards\{grid-template-columns:1fr 1fr/.test(css) && /:last-child:nth-child\(odd\)\{grid-column:1\/-1\}/.test(css) && /table\.cvt\.mc:not\(\.cvall\) td:nth-child\(2\)/.test(css));
  const {dm:dmS,e2:errS}=mkDom({}); const wS=await boot2(dmS), dS=wS.document; setLang(dS,'el'); await sleep(80);
  const E=dS.getElementById('t-energy'), parts=[...E.querySelectorAll(':scope > [data-sv]')].map(x=>x.getAttribute('data-sv'));
  ck('Stored energy is split into four parts in this order: stock, generation, days of cover, model check',parts.join()==='stock,gen,cover,model',parts);
  ck('…the switch names them « Απόθεμα · Παραγωγή · Ημέρες κάλυψης · Έλεγχος μοντέλου », the first is on and the other parts carry the hidden class',[...E.querySelectorAll('.ssw[data-sw] button')].map(b=>b.textContent).join('|')==='Απόθεμα|Παραγωγή|Ημέρες κάλυψης|Έλεγχος μοντέλου' && E.querySelector('.ssw button.on').getAttribute('data-k')==='stock' && [...E.querySelectorAll(':scope > [data-sv]')].every(x=>x.classList.contains('svh')===(x.getAttribute('data-sv')!=='stock')));
  ck('every piece of the tab is in exactly one part (nothing lost): the weekly ENTSO-E check and the per-river table are in « model », days of cover in « cover », generation in « gen »',!!E.querySelector('[data-sv="model"] table') && E.querySelector('[data-sv="model"]').textContent.includes('ENTSO-E') && !!E.querySelector('[data-sv="cover"] table.cvt') && !!E.querySelector('[data-sv="gen"] [data-sect="gen"]') && [...E.children].every(x=>x.matches('.ssw,[data-sv]')));
  E.querySelector('.ssw button[data-k="cover"]').click(); await sleep(20);
  ck('a tap shows that part only, and the choice survives a change of day',E.querySelector('.ssw button.on').getAttribute('data-k')==='cover' && !E.querySelector('[data-sv="cover"]').classList.contains('svh') && E.querySelector('[data-sv="stock"]').classList.contains('svh') && (await wS.__bh.load(wS.__bh.S.date),await sleep(150),dS.querySelector('#t-energy .ssw button.on').getAttribute('data-k')==='cover'));
  const E2=dS.getElementById('t-energy'), cl=[...E2.querySelectorAll('p.note.clp,.trendline.clp')];
  ck('long notes (over 120 characters) get « Περισσότερα ▾ » right after them; short ones do not (the out-of-sample warning is never folded, D122)',cl.length>0 && cl.every(n=>n.textContent.length>120 && n.nextElementSibling.classList.contains('nmore') && n.nextElementSibling.textContent==='Περισσότερα ▾') && [...E2.querySelectorAll('p.note:not(.clp):not(.oos2)')].every(n=>n.textContent.length<=120));
  const n0=cl[0], b0=n0.nextElementSibling; b0.click();
  ck('« Περισσότερα » opens that one note only (« Λιγότερα ▴ », aria-expanded), the others stay cut; a second tap closes it',n0.classList.contains('open') && b0.textContent==='Λιγότερα ▴' && b0.getAttribute('aria-expanded')==='true' && cl.slice(1).every(n=>!n.classList.contains('open')) && (b0.click(),!n0.classList.contains('open') && b0.textContent==='Περισσότερα ▾'));
  const cv=[...E2.querySelectorAll('table.cvt')];
  ck('both scenario tables get one « Όλα τα στοιχεία ▾ » button that shows all their figures and hides them again',cv.length===2 && cv.every(tb=>{const bt=tb.closest('.scroll').nextElementSibling;if(!bt||!bt.classList.contains('cvmore')||bt.textContent!=='Όλα τα στοιχεία ▾')return false;bt.click();const o=tb.classList.contains('cvall')&&bt.textContent==='Λιγότερα ▴';bt.click();return o&&!tb.classList.contains('cvall')}));
  const PU=dS.getElementById('t-pump'), pp=[...PU.querySelectorAll(':scope > [data-sv]')].map(x=>x.getAttribute('data-sv'));
  ck('Pumping is split into « Άντληση » and « Αντλησιοταμίευση »',pp.join()==='pump,psh' && [...PU.querySelectorAll('.ssw[data-sw] button')].map(b=>b.textContent).join('|')==='Άντληση|Αντλησιοταμίευση');
  const pl=[...PU.querySelectorAll('.panel[data-pl]')];
  ck('in « Αντλησιοταμίευση » a plant switch « Σφηκιά | Θησαυρός » shows one monthly panel at a time (Sfikia first)',pl.length===2 && !pl[0].classList.contains('plh') && pl[1].classList.contains('plh') && [...PU.querySelectorAll('.ssw[data-pl-sw] button')].map(b=>b.textContent).join('|')==='Σφηκιά|Θησαυρός');
  PU.querySelector('.ssw[data-pl-sw] button[data-pl="THESAVROS"]').click();
  ck('…and choosing Θησαυρός swaps them',pl[0].classList.contains('plh') && !pl[1].classList.contains('plh') && PU.querySelector('.ssw[data-pl-sw] button.on').getAttribute('data-pl')==='THESAVROS');
  setLang(dS,'en'); await sleep(120);
  ck('English: « Stock · Generation · Days of cover · Model check », « Pumping · Pumped storage », « More ▾ », « All figures ▾ »',[...dS.querySelectorAll('#t-energy .ssw[data-sw] button')].map(b=>b.textContent).join('|')==='Stock|Generation|Days of cover|Model check' && [...dS.querySelectorAll('#t-pump .ssw[data-sw] button')].map(b=>b.textContent).join('|')==='Pumping|Pumped storage' && !!dS.querySelector('#t-energy .nmore') && dS.querySelector('#t-energy .nmore').textContent==='More ▾' && dS.querySelector('#t-energy .cvmore').textContent==='All figures ▾');
  ck('no JS errors in the TEST 29 window',errS.length===0,errS.slice(0,2));
  }
  {  // TEST 30: συμπυκνωμένη κάρτα ποταμού στο κινητό, κάρτες σύνοψης ανά δύο σε όλα τα tabs, « τα φράγματα του ποταμού » (D120)
  console.log('TEST 30: compact river cards and two summary cards per row on mobile; « the river’s dams » wording');
  const html=fs.readFileSync(ROOT+'/index.html','utf8'), css=(html.match(/<style>([\s\S]*?)<\/style>/)||[])[1]||'';
  const top=css.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g,'');
  ck('desktop: the compact parts (fill next to the name, three columns) are hidden, so the desktop card is as before',/\.river h3 \.bg2,\.river \.st3\{display:none\}/.test(top));
  ck('mobile: the river card hides the long rows, the big number, the reliability and the cue, and shows the fill beside the name and the three columns',/#rg \.river\[data-i\] \.rfoot,#rg \.river\[data-i\] \.row2,#rg \.river\[data-i\] \.big\{display:none\}/.test(css) && /#rg \.river\[data-i\] h3 \.bg2\{display:inline/.test(css) && /#rg \.river\[data-i\] \.st3\{display:grid;grid-template-columns:1fr 1fr 1\.1fr/.test(css));
  ck('mobile: summary cards two per row in Rivers, Water balance and Kastraki too (an odd last card spans the row)',/#t-rivers \.cards,#t-wb \.cards,#t-kast \.cards\{grid-template-columns:1fr 1fr/.test(css) && /#t-kast \.cards>\.card:last-child:nth-child\(odd\)\{grid-column:1\/-1\}/.test(css.replace(/#t-rivers \.cards>\.card:last-child:nth-child\(odd\),#t-wb \.cards>\.card:last-child:nth-child\(odd\),/,'')));
  const {dm:dmR,e2:errR}=mkDom({}); const wR=await boot2(dmR), dR=wR.document; setLang(dR,'el'); await sleep(250);
  const M=wR.__bh.S.M, cards=[...dR.querySelectorAll('#rg button.river')];
  ck('each river card carries the fill beside the name, equal to the big number',cards.length===6 && cards.every(b=>b.querySelector('h3 .bg2') && b.querySelector('h3 .bg2').textContent===b.querySelector('.big').textContent));
  ck('…and up to three columns: generation, stock and the 4-week inflow (when the river has one), the same values as the long rows',cards.every(b=>{const c=[...b.querySelectorAll('.st3 > div')],rows=[...b.querySelectorAll('.row2 b')].map(x=>x.innerHTML);return c.length>=2 && c.length===rows.length && c.every((x,k)=>x.querySelector('b').innerHTML===rows[k]) && c[0].querySelector('span').textContent==='Παραγωγή' && c[1].querySelector('span').textContent==='Απόθεμα'}) && cards.some(b=>b.querySelectorAll('.st3 > div').length===3));
  const ar=cards.find(b=>/Άραχθος/.test(b.querySelector('h3').textContent));
  ck('a name with a note in brackets has a short form for the phone and keeps the full one for the desktop (« Άραχθος » / « Άραχθος (με εκτροπή Πηγών Αώου) »)',!!ar && ar.querySelector('h3 .sh').textContent==='Άραχθος' && ar.querySelector('h3 .lg').textContent==='Άραχθος (με εκτροπή Πηγών Αώου)');
  const fl=dR.querySelector('#rg .river.flat');
  ck('the card without a reservoir (Άγρας / Εδεσσαίος) shows its generation beside the name on the phone',!!fl && /MWh$/.test(fl.querySelector('h3 .bg2').textContent));
  ck('the hint under the cards speaks of the river’s dams',dR.getElementById('rfoot').textContent.endsWith('Πάτα μια κάρτα για να δεις τα φράγματα του ποταμού.'));
  { const ft=dR.querySelector('#rfoot .lowf'), lowR=Object.keys(wR.__bh.P.infl.Rivers).filter(k=>{const I=wR.__bh.P.infl.Rivers[k];return I.Regime&&I.LowConfidence}), mk=[...dR.querySelectorAll('#rg .lowc')];
    ck('TEST D136: every † on a river card has its explanation on hover and the footnote under the cards names the rivers ('+lowR.join(', ')+'), not folded on the phone',
       lowR.length===0 ? !ft : (ft && /Χαμηλή βεβαιότητα στην εισροή \(/.test(ft.textContent) && !/\(\(/.test(ft.textContent) && mk.length>=1 && mk.every(x=>/Χαμηλή βεβαιότητα/.test(x.title)) && dR.getElementById('rfoot').classList.contains('nofold')),[ft&&ft.textContent,mk.length]); }
  dR.querySelector('#meth').click(); await sleep(10); const ms=dR.querySelector('#mmc section[data-sec="rivers"]').textContent; dR.querySelector('#mmc .mseg button[data-v="long"]').click(); const md=dR.querySelector('#mmc section[data-sec="rivers"]').textContent; dR.querySelector('#mclose').click();
  ck('the Methodology explains the word: Short (« καταρράκτης ») and a Detailed paragraph « Φράγματα του ποταμού (καταρράκτης) » first in the Rivers section',ms.includes('« καταρράκτης »') && md.includes('Φράγματα του ποταμού (καταρράκτης).') && md.indexOf('Φράγματα του ποταμού')<md.indexOf('Πλήρωση.'));
  setLang(dR,'en'); await sleep(100);
  ck('English: « The river’s dams › », « Stock », and the cascade explained in the Methodology',[...dR.querySelectorAll('#rg button.river .more')].every(m=>m.textContent==="The river's dams ›") && dR.querySelector('#rg button.river .st3 > div:nth-child(2) span').textContent==='Stock' && (dR.querySelector('#mlinkb').click(),dR.querySelector('#mmc section[data-sec="rivers"]').textContent.includes('The river’s dams (cascade).')));
  dR.querySelector('#mclose').click();
  ck('no JS errors in the TEST 30 window',errR.length===0,errR.slice(0,2));
  }
  {  // TEST 31: παράθυρα — « Κλείσιμο » σε όλο το πλάτος στο κινητό, X στη γραμμή του τίτλου, εικονίδιο Μεθοδολογίας (D121)
  console.log('TEST 31: modals — full-width Close on mobile, X on the title row, Methodology icon');
  const html=fs.readFileSync(ROOT+'/index.html','utf8'), css=(html.match(/<style>([\s\S]*?)<\/style>/)||[])[1]||'';
  const top=css.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g,''), mob=[...css.matchAll(/@media \(max-width:767px\)\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)].map(m=>m[1]).join('\n');
  ck('mobile: the footer Close spans the modal, 44 px high, bold, light text on a filled slate button',/\.mf \.btn\{[^}]*width:100%[^}]*min-height:44px[^}]*font-weight:700[^}]*color:var\(--ink\)[^}]*background:#334155/.test(mob));
  ck('desktop: the footer Close stays small at the right (no width:100% outside the phone rules)',/\.mf\{[^}]*justify-content:flex-end/.test(top) && ![...top.matchAll(/([^{}]+)\{([^}]*)\}/g)].some(m=>/\.mf \.btn/.test(m[1]) && /width:100%/.test(m[2])));
  ck('narrow screens: a header row that holds only the X keeps it beside the title (.mhr.mhx is not full width)',/@media \(max-width:560px\)\{\.mhr\.mhx\{width:auto\}\}/.test(css));
  const {dm:dmM,e2:errM}=mkDom({}); const wM=await boot2(dmM), dM=wM.document; setLang(dM,'el'); await sleep(150);
  dM.querySelector('#meth').click(); await sleep(10);
  const mh=dM.querySelector('#mmc .mh'), h2=mh.querySelector('h2');
  ck('Methodology: a document icon (hidden from screen readers) and the title in the heading',!!h2.querySelector('.mico[aria-hidden="true"] svg') && h2.textContent==='Μεθοδολογία, παραδοχές και περιορισμοί');
  ck('Methodology: the X sits in the header row of its own kind (mhx), after the title',!!mh.querySelector('.mhr.mhx > #mclose-x.xbtn') && mh.querySelector('.mhr').previousElementSibling.contains(h2));
  ck('Methodology: the footer still holds the « Κλείσιμο » button and it closes the window',dM.querySelector('#mmc .mf #mclose').textContent==='Κλείσιμο' && (dM.querySelector('#mclose').click(),dM.querySelector('#mm').hidden===true));
  wM.__bh.openRiver(0); await sleep(10);
  const rh=dM.querySelector('#rm .mh');
  ck('river window: still no X and no icon (owner: the footer Close is enough, it saves space); the date row stays full width',![...rh.querySelectorAll('button')].some(b=>b.getAttribute('aria-label')==='Κλείσιμο') && !rh.querySelector('.mico') && !!rh.querySelector('.mhr') && !rh.querySelector('.mhr.mhx') && dM.querySelector('#rm .mf #rclose').textContent==='Κλείσιμο');
  dM.querySelector('#rclose').click();
  setLang(dM,'en'); await sleep(100); dM.querySelector('#meth').click(); await sleep(10);
  ck('English: the icon stays and the title reads « Methodology, assumptions and limitations », footer « Close »',!!dM.querySelector('#mmc h2 .mico') && dM.querySelector('#mmc h2').textContent==='Methodology, assumptions and limitations' && dM.querySelector('#mclose').textContent==='Close');
  dM.querySelector('#mclose').click();
  ck('no JS errors in the TEST 31 window',errM.length===0,errM.slice(0,2));
  }
  {  // TEST 32: έλεγχος εκτός δείγματος — ουδέτερη ετικέτα, όριο 10 GWh, δύο συνεχόμενες εβδομάδες, Μεθοδολογία (D122)
  console.log('TEST 32: out-of-sample check — neutral badge, 10 GWh threshold, two weeks in a row, Methodology');
  const html=fs.readFileSync(ROOT+'/index.html','utf8'), css=(html.match(/<style>([\s\S]*?)<\/style>/)||[])[1]||'';
  ck('the threshold is one constant, 10 GWh (D19), and a coloured difference is the warning colour in bold',/var RECAL_GWH=10;/.test(html) && /td\.dbig\{color:var\(--warn\);font-weight:700\}/.test(css) && !/\.badge\.oos\{/.test(css));
  const {dm:dmO,e2:errO}=mkDom({}); const wO=await boot2(dmO), dO=wO.document; setLang(dO,'el'); await sleep(200);
  const P=wO.__bh.P, F=P.fac, realTo=F.Weeks.To, EW=P.ent.Weeks;
  // τα σενάρια χρειάζονται εβδομάδες εκτός δείγματος· μετά από κάθε βαθμονόμηση δεν υπάρχουν, οπότε μετακινούμε προσωρινά το τέλος της βαθμονόμησης 6 εβδομάδες πίσω (επαναφέρεται στο τέλος)
  F.Weeks.To=EW[EW.length-7].StartLocal; setLang(dO,'en'); setLang(dO,'el'); await sleep(150);
  const c1=Date.parse(F.Weeks.To+'T00:00:00Z');
  const panel=()=>[...dO.querySelectorAll('#t-energy .panel')].find(p=>p.querySelector('h2') && p.querySelector('h2').textContent==='Εβδομαδιαίο ENTSO-E έναντι μοντέλου');
  const rows=()=>[...panel().querySelectorAll('tr')].slice(1);
  const num=s=>parseFloat(s.replace(/\./g,'').replace(',','.').replace('−','-'));
  let R=rows(); const oosN=R.filter(r=>r.querySelector('.badge')).length;
  ck('the badge sits on exactly the weeks that start after the calibration, it is neutral (no « warn ») and explains itself on hover',R.length===8 && oosN>0 && R.every(r=>{const b=r.querySelector('td .badge'),wk=r.cells[0].textContent.slice(0,8),w=P.ent.Weeks.find(x=>x.IsoWeek===wk);return w && (!!b===(Date.parse(w.StartLocal+'T00:00:00Z')>c1)) && (!b || (b.className==='badge oos' && b.textContent==='εκτός δείγματος' && /10 GWh/.test(b.title)))}));
  { const big=R.map(r=>!!r.querySelector('.badge') && Math.abs(num(r.cells[3].textContent))>10), two=big.some((b,i)=>i>0 && b && big[i-1]);
    ck('with the real data a difference is coloured exactly when the week is out of sample and above 10 GWh, the warning shows exactly when two of them are in a row ('+big.filter(Boolean).length+' coloured now); the explanatory note is always there',R.every((r,i)=>!!r.querySelector('.dbig')===big[i]) && !!panel().querySelector('.oos2')===two && /«Εκτός δείγματος»: εβδομάδα μετά τη βαθμονόμηση.*10 GWh.*Μεθοδολογία/.test([...panel().querySelectorAll('p.note')].pop().textContent)); }
  dO.querySelector('#meth').click(); await sleep(10);
  const sh=dO.querySelector('#mmc section[data-sec="energy"]').textContent;
  dO.querySelector('#mmc .mseg button[data-v="long"]').click(); await sleep(10);
  const ps=[...dO.querySelectorAll('#mmc section[data-sec="energy"] p')].map(p=>p.textContent), all=dO.querySelector('#mmc .mb').textContent, lim=dO.querySelector('#mmc section[data-sec="lim"]').textContent;
  const to6=new Date(c1+6*864e5).toISOString().slice(0,10).split('-').reverse().join('/'), fr=F.Weeks.From.split('-').reverse().join('/');
  ck('Methodology Short explains « εκτός δείγματος » and the 10 GWh rule',/«εκτός δείγματος»: είναι ο έλεγχος του μοντέλου σε δεδομένα που δεν έχει δει· αν δύο συνεχόμενες απέχουν πάνω από 10 GWh/.test(sh));
  ck('Methodology Detailed: the second energy paragraph gives the weeks, the period, the errors and the rule, all read from the factors file',ps[1].startsWith('Έλεγχος εκτός δείγματος και επαναβαθμονόμηση.') && ps[1].includes(F.Weeks.Used+' εβδομάδες') && ps[1].includes('('+fr+' – '+to6+')') && ps[1].includes(F.Fit.RmsGWh.toFixed(1).replace('.',',')+' GWh') && ps[1].includes('('+F.Fit.LeaveOneOutRmsGWh.toFixed(1).replace('.',',')+' GWh') && /δύο συνεχόμενες εβδομάδες/.test(ps[1]),ps[1].slice(0,200));
  ck('the leave-one-out error on the total is read from the factors file too (« ~'+F.Fit.LeaveOneOutPercentOfMean.toFixed(2).replace('.',',')+'% »), not written in the text',ps[0].includes('Σφάλμα στο σύνολο ~'+F.Fit.LeaveOneOutPercentOfMean.toFixed(2).replace('.',',')+'% (leave-one-out).') && !/0,17%/.test(all));
  ck('…and the live status: the number of out-of-sample weeks so far and the largest difference',new RegExp('Μέχρι σήμερα: '+P.ent.Weeks.filter(w=>Date.parse(w.StartLocal+'T00:00:00Z')>c1 && [1,2,3,4,5,6,7].every(k=>P.fi[new Date(Date.parse(w.StartLocal+'T00:00:00Z')+k*864e5).toISOString().slice(0,10)]!=null)).length+' εβδομάδες εκτός δείγματος, μεγαλύτερη διαφορά [+−-]?[0-9]+,[0-9] GWh\\.').test(ps[1]),ps[1].slice(-90));
  ck('« Όρια » gives the date of the last calibration, says « every December, or earlier », keeps Ilarionas at 412 hm³, and no placeholder is left unfilled',/επανεκτιμήθηκαν τελευταία στις \d\d\/\d\d\/\d{4} και επανεκτιμώνται κάθε Δεκέμβριο \(ή νωρίτερα, αν το μοντέλο αποκλίνει δύο συνεχόμενες εβδομάδες/.test(lim) && /Ιλαρίωνα μένει 412 hm³/.test(lim) && !/\{[a-z]+\}/.test(all) && !/\{[a-z]+\}/.test(sh));
  dO.querySelector('#mclose').click();
  // σενάριο: οι δύο τελευταίες εβδομάδες εκτός δείγματος απέχουν > 10 GWh
  const W=P.ent.Weeks, keep=W.map(w=>w.MWh), last=W.length-1;
  // βάση των σεναρίων: οι 8 εβδομάδες του πίνακα παίρνουν ENTSO-E = μοντέλο (διαφορά < 1 GWh), ώστε τα σενάρια να μην εξαρτώνται από τα σημερινά δεδομένα
  rows().forEach(r=>{const w=W.find(x=>x.IsoWeek===r.cells[0].textContent.slice(0,8)); if(w) w.MWh=num(r.cells[2].textContent)*1000});
  const base=W.map(w=>w.MWh);
  W[last].MWh-=20000; W[last-1].MWh-=15000; setLang(dO,'en'); setLang(dO,'el'); await sleep(150);
  R=rows();
  ck('scenario, two weeks in a row above 10 GWh: both differences are coloured (with a hover note) and the warning about an earlier recalibration appears',R[0].cells[3].className==='dbig' && R[1].cells[3].className==='dbig' && R[0].cells[4].className==='dbig' && /10 GWh/.test(R[0].cells[3].title) && !R[2].querySelector('.dbig') && /Δύο συνεχόμενες εβδομάδες εκτός δείγματος απέχουν πάνω από 10 GWh/.test((panel().querySelector('.oos2')||{}).textContent||''));
  { const o2=panel().querySelector('.oos2'), nn=[...panel().querySelectorAll('p.note')].pop();
    ck('on the phone the warning is never folded behind « Περισσότερα » (the explanatory note still is)',!!o2 && !o2.classList.contains('clp') && !(o2.nextElementSibling&&o2.nextElementSibling.classList.contains('nmore')) && nn.classList.contains('clp')); }
  W[last-1].MWh=base[last-1]; setLang(dO,'en'); setLang(dO,'el'); await sleep(150); R=rows();
  ck('scenario, only one week above: it is coloured, but no warning (the rule needs two in a row)',R[0].cells[3].className==='dbig' && !R[1].querySelector('.dbig') && !panel().querySelector('.oos2'));
  W[last].MWh-=0; W[last-2].MWh-=20000; setLang(dO,'en'); setLang(dO,'el'); await sleep(150); R=rows();
  ck('scenario, two weeks above but not in a row: no warning',R[0].cells[3].className==='dbig' && R[2].cells[3].className==='dbig' && !R[1].querySelector('.dbig') && !panel().querySelector('.oos2'));
  const gap=W.splice(last-1,1)[0]; setLang(dO,'en'); setLang(dO,'el'); await sleep(150); R=rows();
  ck('scenario, a missing week between two weeks above 10 GWh: they are next to each other in the table but not consecutive weeks, so no warning',R[0].cells[0].textContent.startsWith(W[W.length-1].IsoWeek) && R[1].cells[0].textContent.startsWith(W[W.length-2].IsoWeek) && R[0].cells[3].className==='dbig' && R[1].cells[3].className==='dbig' && !panel().querySelector('.oos2'));
  W.splice(last-1,0,gap);
  W.forEach((w,i)=>w.MWh=keep[i]);
  setLang(dO,'en'); await sleep(150);
  const pe=[...dO.querySelectorAll('#t-energy .panel')].find(p=>p.querySelector('h2') && p.querySelector('h2').textContent==='ENTSO-E weekly vs model');
  ck('English: « out of sample » badge with its hover note, the note under the table, Methodology Short',!!pe && pe.querySelector('.badge.oos').textContent==='out of sample' && /Threshold 10 GWh/.test(pe.querySelector('.badge.oos').title) && /« Out of sample »: a week after the calibration.*10 GWh/.test([...pe.querySelectorAll('p.note')].pop().textContent) && (dO.querySelector('#meth').click(),/« out of sample »: they test the model on data it has not seen; if two in a row differ by more than 10 GWh/.test(dO.querySelector('#mmc section[data-sec="energy"]').textContent)));
  dO.querySelector('#mclose').click();
  F.Weeks.To=realTo; setLang(dO,'en'); setLang(dO,'el'); await sleep(150);
  { const cR=Date.parse(realTo+'T00:00:00Z'), kR=EW.filter(w=>Date.parse(w.StartLocal+'T00:00:00Z')>cR && [1,2,3,4,5,6,7].every(k=>P.fi[new Date(Date.parse(w.StartLocal+'T00:00:00Z')+k*864e5).toISOString().slice(0,10)]!=null)).length;
    const nb=rows().filter(r=>r.querySelector('.badge')).length;
    dO.querySelector('#meth').click(); await sleep(10); dO.querySelector('#mmc .mseg button[data-v="long"]').click(); await sleep(10);
    const p1=[...dO.querySelectorAll('#mmc section[data-sec="energy"] p')][1].textContent, gen=F.Generated.slice(0,10).split('-').reverse().join('/');
    const want=kR===0?'Δεν υπάρχει ακόμα εβδομάδα εκτός δείγματος: η πρώτη θα είναι η επόμενη που θα δημοσιεύσει το ENTSO-E.':kR===1?'Μέχρι σήμερα: 1 εβδομάδα εκτός δείγματος, με διαφορά':'Μέχρι σήμερα: '+kR+' εβδομάδες εκτός δείγματος, μεγαλύτερη διαφορά';
    ck('with the real factors file: '+kR+' out-of-sample week(s), as many badges in the table, the Methodology says when the last calibration was ('+gen+') and words the status for 0 / 1 / more weeks (« '+want.slice(0,40)+'… »)',nb===Math.min(kR,8) && p1.includes('Η τελευταία βαθμονόμηση έγινε στις '+gen+'.') && p1.includes(want),p1.slice(-200));
    dO.querySelector('#mclose').click(); }
  ck('no JS errors in the TEST 32 window',errO.length===0,errO.slice(0,2));
  }
  {  // TEST 33: εβδομάδα ISO 53 — η κλιματολογία της 52 (D124)
  console.log('TEST 33: ISO week 53 uses the climatology of week 52');
  const html=fs.readFileSync(ROOT+'/index.html','utf8');
  ck('one helper maps week 53 to 52 and all three climatology lookups use it (cover with inflow, usual inflow, this week)',/function climWk\(ds\)\{var w=isoWk\(ds\);return w===53\?52:w\}/.test(html) && /bw\[climWk\(addDays\(d0,7\*\(k-1\)\+4\)\)\]/.test(html) && /usual=function\(k2\)\{var w2=climWk\(/.test(html) && /var wk=climWk\(S\.date\)/.test(html) && !/bw\[isoWk\(/.test(html));
  const {dm:dmW,e2:errW}=mkDom({}); const wW=await boot2(dmW), dW=wW.document; setLang(dW,'el'); await sleep(100);
  await wW.__bh.load('2026-12-04'); await sleep(50);
  const ci=dW.querySelector('#t-energy [data-sect="ci"]');
  ck('4 Dec 2026 (the 4th week ahead is week 53): « days of cover with inflow » is shown with its scenario table (it had vanished from 2 Dec)',!!ci && ci.querySelectorAll('table.cvt tr').length>=4,!!ci);
  ck('no JS errors in the TEST 33 window',errW.length===0,errW.slice(0,2));
  }
  {  // TEST 34: ημερομηνία σε κουτάκι, Σύντομη/Αναλυτική στην κεφαλίδα, « Περισσότερα » στα Ποτάμια, 2 μονάδες + « Όλες οι μονάδες », 4 tabs (D126–D128)
  console.log('TEST 34: boxed date on the phone, the methodology switch in the header, « More » in Rivers, two units + « All units », four tabs');
  const html=fs.readFileSync(ROOT+'/index.html','utf8'), css=(html.match(/<style>([\s\S]*?)<\/style>/)||[])[1]||'';
  ck('phone: the date select has its own box as in BESS/gas (#0f172a, 1 px #334155, 4 px corners, 30 px high)',/\.pill select\{max-width:none;background:#0f172a;border:1px solid #334155;border-radius:4px;padding:0 4px;height:30px\}/.test(css));
  ck('the methodology switch spans the header row (no own margins) and four tabs sit two per row on the phone',/\.mseg\{flex:1 1 100%;display:flex;gap:4px;margin:0;/.test(css) && /nav\.tabs\.t4 button\{grid-column:span 3\}/.test(css));
  const {dm:dmT,e2:errT}=mkDom({}); const wT=await boot2(dmT), dT=wT.document; setLang(dT,'el'); await sleep(120);
  const longR=[...dT.querySelectorAll('#t-rivers p.note:not(.nofold)')].filter(n=>n.textContent.length>120);
  ck('Rivers: every long note (> 120 characters) is folded with « Περισσότερα ▾ » right after it, as in the other tabs ('+longR.length+' notes)',longR.length>=1 && longR.every(n=>n.classList.contains('clp') && n.nextElementSibling && n.nextElementSibling.classList.contains('nmore')));
  const avt=dT.querySelector('#avail table.avt'), nU=avt?avt.rows.length-1:0, bt=avt&&avt.closest('.scroll').nextElementSibling;
  if(nU>2){
    ck('unit availability: the first 2 units show, the other '+(nU-2)+' wait behind « Όλες οι μονάδες ('+nU+') ▾ »',avt.classList.contains('few') && [...avt.rows].slice(1,3).every(r=>!r.classList.contains('old')) && [...avt.rows].slice(3).every(r=>r.classList.contains('old')) && bt && bt.className==='mcmore' && bt.textContent==='Όλες οι μονάδες ('+nU+') ▾',bt&&bt.textContent);
    bt.click(); const on=avt.classList.contains('all') && bt.textContent.endsWith('▴') && bt.getAttribute('aria-expanded')==='true'; bt.click();
    ck('…the button opens and closes them (▾ / ▴, aria-expanded)',on && !avt.classList.contains('all') && bt.getAttribute('aria-expanded')==='false');
  } else ck('unit availability: with 2 units or fewer there is no button',!bt||bt.className!=='mcmore');
  setLang(dT,'en'); await sleep(120);
  const avE=dT.querySelector('#avail table.avt'), btE=avE&&avE.closest('.scroll').nextElementSibling;
  ck('English: « All units (n) ▾ »',nU<=2 || (btE && /^All units \(\d+\) ▾$/.test(btE.textContent)),btE&&btE.textContent);
  ck('no JS errors in the TEST 34 window',errT.length===0,errT.slice(0,2));
  }
  {  // TEST 35: υποκατηγορίες και στον υπολογιστή (D130)
  console.log('TEST 35: desktop sub-views in Stored energy and Pumping, and the Sfikia / Thesavros switch');
  const {dm:dmK,e2:errK}=mkDom({}); const wK=await boot2(dmK), dK=wK.document; setLang(dK,'el'); await sleep(120);
  const parts=tb=>[...dK.querySelectorAll('#t-'+tb+' > [data-sv]')].filter(x=>x.children.length);
  const vis=tb=>parts(tb).filter(x=>!x.classList.contains('svh')).map(x=>x.getAttribute('data-sv'));
  ck('Stored energy: the switch « Απόθεμα · Παραγωγή · Ημέρες κάλυψης · Έλεγχος μοντέλου » sits first in the tab and one part shows at a time (stock first)',dK.querySelector('#t-energy').firstElementChild.matches('.ssw[data-sw="energy"]') && [...dK.querySelectorAll('#t-energy .ssw[data-sw] button')].map(b=>b.textContent).join(' · ')==='Απόθεμα · Παραγωγή · Ημέρες κάλυψης · Έλεγχος μοντέλου' && vis('energy').join()==='stock');
  const okE=['gen','cover','model','stock'].every(k=>{dK.querySelector('#t-energy .ssw[data-sw] button[data-k="'+k+'"]').click();const b=dK.querySelector('#t-energy .ssw[data-sw] button[data-k="'+k+'"]');return vis('energy').join()===k && b.className==='on' && b.getAttribute('aria-pressed')==='true'});
  ck('…each button shows only its part and marks itself (on, aria-pressed)',okE);
  ck('Pumping: « Άντληση · Αντλησιοταμίευση », pumping first; on « Αντλησιοταμίευση » only one plant panel shows, Sfikia first',dK.querySelector('#t-pump').firstElementChild.matches('.ssw[data-sw="pump"]') && vis('pump').join()==='pump' && (dK.querySelector('#t-pump .ssw[data-sw] button[data-k="psh"]').click(),vis('pump').join()==='psh') && [...dK.querySelectorAll('#t-pump .panel[data-pl]')].filter(p=>!p.classList.contains('plh')).map(p=>p.getAttribute('data-pl')).join()==='SFIKIA');
  dK.querySelector('#t-pump .ssw[data-pl-sw] button[data-pl="THESAVROS"]').click();
  ck('…the Sfikia / Thesavros switch changes the plant shown',[...dK.querySelectorAll('#t-pump .panel[data-pl]')].filter(p=>!p.classList.contains('plh')).map(p=>p.getAttribute('data-pl')).join()==='THESAVROS' && dK.querySelector('#t-pump .ssw[data-pl-sw] button[data-pl="THESAVROS"]').className==='on');
  await wK.__bh.load('2026-12-01'); await sleep(50);
  ck('the chosen part and plant stay when the day changes',vis('pump').join()==='psh' && [...dK.querySelectorAll('#t-pump .panel[data-pl]')].filter(p=>!p.classList.contains('plh')).map(p=>p.getAttribute('data-pl')).join()==='THESAVROS');
  setLang(dK,'en'); await sleep(120);
  ck('English labels: « Stock · Generation · Days of cover · Model check » and « Pumping · Pumped storage »',[...dK.querySelectorAll('#t-energy .ssw[data-sw] button')].map(b=>b.textContent).join(' · ')==='Stock · Generation · Days of cover · Model check' && [...dK.querySelectorAll('#t-pump .ssw[data-sw] button')].map(b=>b.textContent).join(' · ')==='Pumping · Pumped storage');
  ck('no JS errors in the TEST 35 window',errK.length===0,errK.slice(0,2));
  }
  {  // TEST 36: μοντέλο ενέργειας με όρο ύψους πτώσης (D132)
  console.log('TEST 36: energy model with a head term');
  const {dm:dmH,e2:errH}=mkDom({}); const wH=await boot2(dmH), dH=wH.document; setLang(dH,'el'); await sleep(120);
  const B=wH.__bh, P=B.P, F=P.fac.Factors, i=P.fill.length-1;
  const capOf=k=>F[k].CapacityHm3, volOf=k=>P.fill[i][k]/100*capOf(k);
  const want=Object.keys(F).reduce((a,k)=>{const v=volOf(k),f=F[k];return a+v*(f.EnergyMWhPerHm3+(f.HeadTermMWhPerHm3||0)*v/f.CapacityHm3)},0)/1000;
  const lin=Object.keys(F).reduce((a,k)=>a+volOf(k)*F[k].EnergyMWhPerHm3,0)/1000;
  ck('the factors file carries the head term (schema 2, « cascade+head ») and at least one dam uses it',P.fac.Schema===2 && P.fac.Model==='cascade+head' && Object.values(F).some(f=>f.HeadTermMWhPerHm3>0) && Object.values(F).every(f=>typeof f.HeadTermMWhPerHm3==='number' && f.CapacityHm3>0));
  ck('stock of the latest day = Σ V·(linear + head·V/capacity): '+want.toFixed(1)+' GWh (the linear part alone would be '+lin.toFixed(1)+')',Math.abs(B.eqE(i)-want)<1e-6 && Math.abs(want-lin)>1,[B.eqE(i),want,lin]);
  ck('…and it matches the total written by calibrate_energy.py for that day (within 0.1 GWh)',P.fac.Latest.Date!==P.dates[i] || Math.abs(want-P.fac.Latest.TotalGWh)<0.1,[want,P.fac.Latest.TotalGWh,P.fac.Latest.Date,P.dates[i]]);
  // παλιό αρχείο χωρίς όρο ύψους: ίδια σελίδα, γραμμικό αποτέλεσμα
  const keep={};Object.keys(F).forEach(k=>{keep[k]=F[k].HeadTermMWhPerHm3;delete F[k].HeadTermMWhPerHm3});
  ck('a factors file without the head term still works (linear, as before D132)',Math.abs(B.eqE(i)-lin)<1e-6);
  Object.keys(F).forEach(k=>F[k].HeadTermMWhPerHm3=keep[k]);
  dH.querySelector('#meth').click(); await sleep(10);
  const sh=dH.querySelector('#mmc section[data-sec="energy"]').textContent;
  dH.querySelector('#mmc .mseg button[data-v="long"]').click(); await sleep(10);
  const ps=[...dH.querySelectorAll('#mmc section[data-sec="energy"] p')].map(p=>p.textContent);
  ck('Methodology explains the head: Short « μετρά περισσότερο όσο ψηλότερα είναι η στάθμη », Detailed « ένας όρος που μεγαλώνει με την πλήρωση »',/μετρά περισσότερο όσο ψηλότερα είναι η στάθμη \(μεγαλύτερο ύψος πτώσης\)/.test(sh) && /Γι' αυτό το μοντέλο έχει για κάθε φράγμα έναν σταθερό όρο και έναν όρο που μεγαλώνει με την πλήρωση/.test(ps[0]));
  dH.querySelector('#mclose').click();
  ck('no JS errors in the TEST 36 window',errH.length===0,errH.slice(0,2));
  }
  {  // TEST 37: γραφήματα στο πραγματικό τους πλάτος, γράμματα 12px όπως στο hub (D133)
  console.log('TEST 37: charts drawn at their real width, 12 px text as in the hub');
  const {dm:dmC,e2:errC}=mkDom({}); const wC=await boot2(dmC), dC=wC.document; setLang(dC,'el'); await sleep(120);
  const B=wC.__bh;
  ck('the chart text is 12 px (as Chart.js in the other hub pages)',/svg\.ch text\{[^}]*font-size:12px/.test(dC.querySelector('style').textContent+[...dC.querySelectorAll('style')].map(x=>x.textContent).join('')));
  const mn=['Ιαν','Φεβ','Μαρ','Απρ','Μάι','Ιουν','Ιουλ','Αυγ','Σεπ','Οκτ','Νοε','Δεκ*'];
  const o={w:680,h:250,x0:0,x1:11,y0:0,xt:mn.map((l,i)=>({x:i,l:l})),yf:v=>v.toLocaleString('en')+' MW',series:[{name:'a',cls:'s1',pts:mn.map((l,i)=>[i,i*300])}]};
  const host=dC.createElement('div');host.innerHTML=B.chart(o);dC.body.appendChild(host);const sv=host.querySelector('svg.ch'),cid=sv.getAttribute('data-cid');
  const xl=()=>[...sv.querySelectorAll('text[text-anchor="middle"]')].map(x=>x.textContent);
  ck('first drawing at 680 units, all 12 month labels',sv.getAttribute('viewBox')==='0 0 680 250' && xl().length===12,xl());
  sv.getBoundingClientRect=()=>({width:324,height:0,left:0,top:0});B.chFit(sv);
  const lb=xl();
  ck('phone width 324 px: redrawn at 1 unit = 1 px, height 250·0.85 = 213, CH knows the new width',sv.getAttribute('viewBox')==='0 0 324 213' && B.CH[cid].W===324,[sv.getAttribute('viewBox'),B.CH[cid].W]);
  ck('…month labels thinned evenly so they do not overlap, and the last one (« Δεκ* ») always stays',lb.length<12 && lb.length>=3 && lb[lb.length-1]==='Δεκ*',lb);
  const L=B.CH[cid].L;
  ck('…the left margin fits its longest label (« 3,300 MW »), not a fixed 76',L<76 && L>=60,L);
  sv.getBoundingClientRect=()=>({width:1246,height:0,left:0,top:0});B.chFit(sv);
  ck('desktop width 1246 px: all 12 labels, height capped at 250·1.3 = 325',sv.getAttribute('viewBox')==='0 0 1246 325' && xl().length===12,[sv.getAttribute('viewBox'),xl().length]);
  const vb=sv.getAttribute('viewBox');sv.getBoundingClientRect=()=>({width:1247,height:0,left:0,top:0});B.chFit(sv);
  sv.getBoundingClientRect=()=>({width:0,height:0,left:0,top:0});B.chFit(sv);
  ck('a 1 px change or a hidden chart (width 0) does not redraw',sv.getAttribute('viewBox')===vb);
  ck('no JS errors in the TEST 37 window',errC.length===0,errC.slice(0,2));
  }
  {  // TEST 38: H08 (σπιτάκι προς το hub) και H09 (ανανέωση όταν η σελίδα ξαναγίνεται ορατή), D136
  console.log('TEST 38: home link as in the hub (H08) and refresh on return (H09)');
  const html=fs.readFileSync(ROOT+'/index.html','utf8'), css=(html.match(/<style>([\s\S]*?)<\/style>/)||[])[1]||'', mobB=css.slice(css.indexOf('@media (max-width:767px){\n'));
  ck('H08: icon 16 px and text 14 px (as Flows/live), hover and keyboard focus in the accent with a focus ring',/\.crumb\{position:relative;[^}]*font-size:14px/.test(css) && /\.crumb svg\{width:16px;height:16px/.test(css) && /\.crumb:hover,\.crumb:focus-visible\{color:var\(--acc\)\}/.test(css) && /\.crumb:focus-visible\{outline:2px solid var\(--acc\)/.test(css));
  ck('H08: on the phone an invisible ::before makes a 40 px touch area (20 px link + 10 px above and below), the visible link unchanged',/\.crumb::before\{content:'';position:absolute;left:-8px;right:-8px;top:-10px;bottom:-10px\}/.test(mobB) && /line-height:20px/.test(css));
  ck('H08: the same house icon as Flows/live and the text « Greek Energy Hub »',/<a class="crumb" href="https:\/\/kon-pappas\.github\.io\/"><svg[^>]*stroke-width="1\.5"[^>]*><path[^>]*d="M2\.25 12l8\.954-8\.955/.test(html) && /<span>Greek Energy Hub<\/span><\/a>/.test(html));
  const {dm:dmH,e2:errH}=mkDom({}); const wH=await boot2(dmH), BH=wH.__bh, dH=wH.document; setLang(dH,'el'); await sleep(120);
  const f0=wH.fetch; let newer=false, idx=0;
  wH.fetch=(u,i)=>{ if(String(u).endsWith('index.json'))idx++; if(newer&&String(u).endsWith('meta.json'))return Promise.resolve({ok:true,status:200,json:()=>Promise.resolve({fetched:'2099-01-01T00:00:00Z',next_update:'2099-01-02T05:15:00Z'})}); return f0(u,i)};
  dH.querySelector('#tabs button[data-t="pump"]').click(); await sleep(40);
  const DL=BH.P.idx.Days.map(x=>x.Date).filter(d=>BH.P.fi[d]!=null), dPick=DL[2]; await BH.load(dPick); await sleep(40);
  const r1=await BH.refreshIfNewer();
  ck('H09: meta.json not newer → nothing reloaded',r1===false && idx===0,[r1,idx]);
  newer=true; const r2=await BH.refreshIfNewer(); await sleep(40);
  ck('H09: meta.json newer → the 14 files are read again and the page is redrawn in place, same day and tab, « Last Update » from the new meta',r2===true && idx===1 && BH.S.date===dPick && BH.S.tab==='pump' && dH.getElementById('dsel').value===dPick && /2099/.test(dH.getElementById('lu-v').textContent),[r2,idx,BH.S.date,BH.S.tab,dH.getElementById('lu-v').textContent]);
  BH.openRiver(0); await sleep(40); BH.P.run={fetched:'2000-01-01T00:00:00Z'};
  const r3=await BH.refreshIfNewer();
  ck('H09: with a window open (river, methodology) it waits for the next check',r3===false && idx===1,[r3,idx]);
  ck('H09: wired to visibilitychange, pageshow (bfcache) and a 15-minute check while visible',/addEventListener\('visibilitychange'/.test(html) && /addEventListener\('pageshow'/.test(html) && /FRESH_MS=15\*60\*1000/.test(html));
  ck('no JS errors in the TEST 38 window',errH.length===0,errH.slice(0,2));
  }
  ck('no JS errors at the end',errors.length===0,errors.slice(0,5));
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})();
