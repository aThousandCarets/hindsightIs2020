(()=>{const host=window.webkit&&window.webkit.messageHandlers?'wkwebview':(window.chrome&&window.chrome.webview?'webview2':(window.Android?'android_webview':(window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches?'pwa':'web')));
        const getOri=()=>window.innerWidth>window.innerHeight?'landscape':'portrait';
        window.__kobanShell={host,slug:"hindsight_shell",orientation:getOri(),getDepth:()=>{try{return localStorage.getItem('kbn_depth_'+"hindsight_shell")||'baseline';}catch{return 'baseline';}},setDepth:(d)=>{try{localStorage.setItem('kbn_depth_'+"hindsight_shell",d);}catch{void 0;}}};
        let ot=0,lastOri=getOri();const onFlip=()=>{const cur=getOri();if(cur===lastOri)return;const max=Math.max(1,document.documentElement.scrollHeight-window.innerHeight),ratio=window.scrollY/max;lastOri=cur;window.__kobanShell.orientation=cur;document.documentElement.dataset.orientating='true';clearTimeout(ot);ot=setTimeout(()=>{const nMax=Math.max(1,document.documentElement.scrollHeight-window.innerHeight);window.scrollTo(0,Math.round(ratio*nMax));delete document.documentElement.dataset.orientating;},120);};
        window.addEventListener('orientationchange',onFlip);if(screen.orientation&&screen.orientation.addEventListener)screen.orientation.addEventListener('change',onFlip);window.addEventListener('resize',onFlip);
        if('serviceWorker'in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('/hindsight_shell.sw.js').catch(()=>void 0);})();
(()=>{const SLUG="hindsight_shell",SPEC={"slug":"hindsight_shell","default_theme":"warm-basalt","status_pills":[],"views":[{"id":"play","label":"Play","route":"/","state":"play","state_id":0,"event":"go_play","event_id":1,"layout":"stack","tier":"primary","why":"Daily puzzle board","widgets":[{"grid_size":5,"kind":"grid_board","par":10,"title":"Today"}]},{"id":"hindsight","label":"Hindsight","route":"/hindsight","state":"hindsight","state_id":1,"event":"go_hindsight","event_id":0,"layout":"stack","tier":"primary","why":"Post-game timeline review","widgets":[{"api":"/api/hindsight","kind":"data_table","title":"Timeline"}]},{"id":"streaks","label":"Streaks","route":"/streaks","state":"streaks","state_id":2,"event":"go_streaks","event_id":3,"layout":"stack","tier":"secondary","why":"UTC streak history","widgets":[{"api":"/api/streaks","kind":"svg_bars","title":"Streaks"}]},{"id":"status","label":"Status","route":"/status","state":"status","state_id":3,"event":"go_status","event_id":2,"layout":"stack","tier":"advanced","why":"Runtime \u0026 spec health","widgets":[{"api":"/api/status","kind":"stat_list","title":"Health"}]}],"shortcuts":[]};
const SVG_NS='http://www.w3.org/2000/svg';
function el(t,c,tx){const n=document.createElement(t);if(c)n.className=c;if(tx!==undefined&&tx!==null)n.textContent=String(tx);return n;}
function svgEl(t,a){const n=document.createElementNS(SVG_NS,t);if(a){for(const[k,v]of Object.entries(a)){if(v!==undefined&&v!==null)n.setAttribute(k,String(v));}}return n;}
function getPath(o,p){if(o===null||o===undefined)return undefined;if(!p||p==='.')return o;let c=o;for(const k of String(p).split('.')){if(!k)continue;if(c===null||c===undefined||typeof c!=='object')return undefined;c=c[k];}return c;}
function humanKey(k){return String(k||'').replace(/[_-]+/g,' ').trim().replace(/\b\w/g,ch=>ch.toUpperCase());}
function fmtVal(v){if(v===null||v===undefined||v==='')return '-';if(typeof v==='boolean')return v?'yes':'no';if(typeof v==='number')return Number.isFinite(v)?(Number.isInteger(v)&&Math.abs(v)>=1000?v.toLocaleString():String(v)):'-';if(typeof v==='string')return v;
  if(Array.isArray(v))return !v.length?'none':v.length<=4?v.map(fmtVal).join(', '):v.slice(0,3).map(fmtVal).join(', ')+' (+'+(v.length-3)+')';
  if(typeof v==='object'){const ks=Object.keys(v);return !ks.length?'{}':ks.slice(0,3).map(k=>humanKey(k)+': '+fmtVal(v[k])).join(' · ')+(ks.length>3?' …':'');}return String(v);}
function mkChips(arr){if(!Array.isArray(arr)||!arr.length)return el('span','kbn-kpi-label','none');const box=el('div','kbn-chips');for(const x of arr)box.appendChild(el('span','kbn-badge',fmtVal(x)));return box;}
window.getPath=getPath;window.fmtVal=fmtVal;window.humanKey=humanKey;
function pickList(d,p){if(Array.isArray(d))return d;if(p){const h=getPath(d,p);if(Array.isArray(h))return h;}for(const k of['items','lanes','repos','rows','seats','entries','cards','profiles','data']){if(d&&Array.isArray(d[k]))return d[k];}return [];}
function toast(msg,isErr){
  let b=document.getElementById('kbn-toast');if(!b){b=el('div','kbn-toast');b.id='kbn-toast';b.setAttribute('role','status');b.setAttribute('aria-live','polite');document.body.appendChild(b);}
  b.textContent=String(msg||'');b.dataset.err=isErr?'true':'false';b.hidden=false;clearTimeout(b._t);b._t=setTimeout(()=>{b.hidden=true;},2600);
}
async function apiPost(url,body){
  const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body||{})});
  const t=await r.text();let j=null;try{j=t?JSON.parse(t):{};}catch{j={raw:t};}
  if(!r.ok)throw new Error(j&&(j.error||j.message)||('HTTP '+r.status));return j;
}
function showDetail(title,obj,insp){
  const b=el('div','kbn-form');
  if(obj&&typeof obj==='object'){for(const[k,v]of Object.entries(obj)){const r=el('div','kbn-kpi');r.append(el('span','kbn-kpi-label',humanKey(k)),Array.isArray(v)?mkChips(v):el('span','',fmtVal(v)));b.appendChild(r);}}
  else b.appendChild(el('p','',fmtVal(obj)));
  if(insp){insp.textContent='';insp.append(el('h3','',title||'Details'),b);return;}
  let d=document.getElementById('kbn-detail-modal');if(!d){d=el('div','kbn-modal');d.id='kbn-detail-modal';d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');document.body.appendChild(d);}
  d.textContent='';const c=el('div','kbn-box'),hd=el('div','kbn-view-head'),x=el('button','kbn-pill','Close');x.type='button';x.onclick=()=>{d.hidden=true;};
  hd.append(el('h3','',title||'Details'),x);c.append(hd,b);d.appendChild(c);d.hidden=false;d.onclick=(e)=>{if(e.target===d)d.hidden=true;};x.focus();
}
function fmtNum(v){if(v===null||v===undefined||v==='')return '-';const n=Number(v);if(!Number.isFinite(n))return fmtVal(v);return Number.isInteger(n)?n.toLocaleString('en-US'):n.toLocaleString('en-US',{maximumFractionDigits:2});}
function evalMetric(src,expr){const s=String(expr||'');if(!s)return undefined;
  if(s.startsWith('len:')){const v=getPath(src,s.slice(4));return Array.isArray(v)?v.length:(v&&typeof v==='object'?Object.keys(v).length:0);}
  if(s.startsWith('count_eq:')){const p=s.split(':'),arr=getPath(src,p[1]),pr=p[2],val=p.slice(3).join(':');return Array.isArray(arr)?arr.filter(r=>r&&String(r[pr])===val).length:0;}
  if(s.startsWith('count_gt:')){const p=s.split(':'),arr=getPath(src,p[1]),pr=p[2],thr=Number(p.slice(3).join(':'));return Array.isArray(arr)?arr.filter(r=>r&&Number(r[pr])>thr).length:0;}
  return getPath(src,s);}
function renderKpiStrip(host,w,data,sec){
  const grid=el('div','kbn-kpi-grid'),items=Array.isArray(w.items)?w.items:null;
  if(w.title)host.appendChild(el('h3','',w.title));
  if(items&&items.length){for(const it of items){const src=it.source==='secondary'?sec:data,raw=evalMetric(src,it.path||it.key||it.field||''),tone=it.tone?' tone-'+it.tone:'',card=el('div','kbn-kpi'+tone);
    const valStr=(it.prefix||'')+(typeof raw==='number'?fmtNum(raw):fmtVal(raw))+(it.suffix||'');
    card.append(el('span','kbn-kpi-label',it.label||humanKey(it.key||it.field||'metric')),el('strong','kbn-kpi-val',valStr));
    if(it.sub_path){const sub=evalMetric(src,it.sub_path);if(sub!==undefined&&sub!==null&&sub!=='')card.appendChild(el('span','kbn-kpi-label',typeof sub==='number'?fmtNum(sub):fmtVal(sub)));}
    grid.appendChild(card);}
  }else if(data&&typeof data==='object'){for(const[k,v]of Object.entries(data)){if(v!==null&&typeof v==='object')continue;const card=el('div','kbn-kpi');
    card.append(el('span','kbn-kpi-label',humanKey(k)),el('strong','kbn-kpi-val',typeof v==='number'?fmtNum(v):fmtVal(v)));grid.appendChild(card);}}
  host.appendChild(grid);
}
function renderSvgDonut(host,w,data,sec){
  const mk=(it,src)=>{
    const num=Number(evalMetric(src,it.value_path||it.key||it.field||'value')||0);
    const den=Math.max(1,Number(it.total_path?evalMetric(src,it.total_path):it.total)||Math.max(num,1));
    const pct=Math.max(0,Math.min(100,Math.round((num/den)*100)));
    const r=44,cx=60,cy=60,circ=2*Math.PI*r,dash=((pct/100)*circ).toFixed(2),wrap=el('div','kbn-svg-box');
    const svg=svgEl('svg',{viewBox:'0 0 120 120',width:120,height:120,role:'img','aria-label':(it.title||it.label||'Progress')+' '+pct+'%'});
    svg.append(svgEl('circle',{cx,cy,r,fill:'none',stroke:'var(--b,#36302b)','stroke-width':12}),
      svgEl('circle',{cx,cy,r,fill:'none',stroke:'var(--cu,#d87c4a)','stroke-width':12,'stroke-linecap':'round','stroke-dasharray':dash+' '+circ.toFixed(2),transform:'rotate(-90 '+cx+' '+cy+')'}));
    const tM=svgEl('text',{x:cx,y:cy+4,'text-anchor':'middle',fill:'var(--ink,#f2ece4)','font-size':18,'font-weight':700});tM.textContent=pct+'%';
    const tS=svgEl('text',{x:cx,y:cy+20,'text-anchor':'middle',fill:'var(--muted,#a69b8f)','font-size':9});tS.textContent=fmtNum(num)+'/'+fmtNum(den);
    svg.append(tM,tS);const leg=el('div','kbn-form');
    leg.append(el('strong','',it.title||it.caption||it.label||'Progress'),el('span','kbn-kpi-val',fmtNum(num)+' / '+fmtNum(den)+' ('+pct+'%)'),el('span','kbn-kpi-label',it.subtitle||(fmtNum(Math.max(0,den-num))+' remaining')));
    wrap.append(svg,leg);return wrap;};
  if(w.title)host.appendChild(el('h3','',w.title));
  if(Array.isArray(w.items)&&w.items.length){const row=el('div','kbn-donut-row');for(const it of w.items)row.appendChild(mk(it,it.source==='secondary'?sec:data));host.appendChild(row);}
  else host.appendChild(mk(w,w.source==='secondary'?sec:data));
}
function renderSvgBars(host,w,data,sec){
  const src=w.source==='secondary'?sec:data,hf=w.highlight_field,suf=w.value_suffix||'';
  const rows=Array.isArray(w.items)?w.items.map(it=>({label:it.label||humanKey(it.key||it.field),value:Number(evalMetric(src,it.path||it.key||it.field)||0),hi:hf?!!getPath(it,hf):true}))
    :pickList(src,w.list_path).map(r=>({label:fmtVal(r[w.label_field||'label']||r.name||r.id),value:Number(r[w.value_field||'value']||r.count||0),hi:hf?!!getPath(r,hf):true}));
  if(w.title)host.appendChild(el('h3','',w.title));
  if(!rows.length){host.appendChild(el('div','kbn-empty',w.empty_text||'No chart data'));return;}
  const maxV=Math.max(1,...rows.map(r=>Math.max(0,r.value))),bars=el('div','kbn-bars');
  for(const r of rows){const val=Math.max(0,r.value),pct=val<=0?0:Math.max(2,Math.round((val/maxV)*100));
    const rw=el('div','kbn-bar-row'),tr=el('div','kbn-bar-track'),fl=el('div','kbn-bar-fill'+(r.hi?'':' muted'));
    fl.style.width=pct+'%';tr.appendChild(fl);
    rw.append(el('span','kbn-kpi-label',String(r.label||'')),tr,el('span','kbn-kpi-val',fmtNum(r.value)+suf));bars.appendChild(rw);}
  host.appendChild(bars);
}
function renderSwimlanes(host,w,data,sec,reload){
  const list=pickList(w.source==='secondary'?sec:data,w.list_path||'lanes'),bar=el('div','kbn-toolbar'),pills=el('div','kbn-nav'),wrap=el('div','kbn-form');
  const filters=['All','Clean','Dirty','Ahead'];let cur='All';
  const match=(r)=>{const dirty=r.clean===false||Number(r.dirty_count||0)>0,ahead=Number(r.ahead_count||r.commits_to_dev||r.commits_to_main||r.ahead_dev||r.ahead_main||0)>0;
    return cur==='Clean'?(!dirty&&!ahead):cur==='Dirty'?dirty:cur==='Ahead'?ahead:true;};
  const draw=()=>{wrap.textContent='';const shown=list.filter(match);
    if(!shown.length){wrap.appendChild(el('div','kbn-empty',w.empty_text||('No lanes match filter: '+cur)));return;}
    for(const r of shown){const c=el('div','kbn-swimlane'),hd=el('div','kbn-view-head'),repo=r.repo||r.repo_id||r.name||'repo',dCnt=Number(r.dirty_count||0),dirty=r.clean===false||dCnt>0;
      const bDev=Number(r.commits_to_dev||r.ahead_dev||0),bMain=Number(r.commits_to_main||r.ahead_main||0),badges=el('div','kbn-nav');
      if(r.head_sha||r.sha)badges.appendChild(el('span','kbn-badge',String(r.head_sha||r.sha).slice(0,7)));
      badges.appendChild(el('span','kbn-badge'+(dirty?' tone-warn':''),dCnt>0?(dCnt+' dirty'):(dirty?'dirty':'clean')));
      if(bDev>0)badges.appendChild(el('span','kbn-badge','dev +'+bDev));
      if(bMain>0)badges.appendChild(el('span','kbn-badge','main +'+bMain));
      const actUrl=w.action_api||r.action_api;
      if(actUrl&&!dirty&&bDev>0&&r.mode==='opt_in_full'){const ab=el('button','kbn-pill kbn-btn-sm',w.action_label||'Promote');ab.type='button';
        ab.onclick=()=>{ab.disabled=true;apiPost(actUrl,{repo}).then(()=>{toast('Promoted '+repo);if(reload)reload();}).catch(e=>toast('Promote failed: '+fmtVal(e.message||e),true)).finally(()=>{ab.disabled=false;});};badges.appendChild(ab);}
      hd.append(el('h3','',fmtVal(repo)),badges);
      const sub=el('div','kbn-kpi-label',(r.branch||'-')+(r.owner_seat?' · '+r.owner_seat:'')+(r.bottleneck?' · '+r.bottleneck:'')),rg=el('div','kbn-rungs');
      const stages=Array.isArray(r.stages)&&r.stages.length?r.stages:[{label:'Local',state:dirty?'err':'ok'},{label:'dev Staging',state:bDev>0?'warn':'ok'},{label:'main Prod',state:bMain>0?'warn':'ok'},{label:'Live Edge',state:(!dirty&&bMain===0)?'ok':'warn'}];
      for(const st of stages){const v=String(st.state||''),cls=(v==='err'||v==='blocked'||v==='failed'||v==='red'||st.ok===false)?' err':(v==='done'||v==='green'||v==='ok'||st.ok===true)?' ok':(v==='warn'||v==='active'||v==='pending'||v==='amber')?' warn':'';rg.appendChild(el('span','kbn-rung'+cls,st.label||st.id||'stage'));}
      c.append(hd,sub,rg);wrap.appendChild(c);}};
  for(const f of filters){const b=el('button','kbn-pill',f);b.type='button';b.dataset.active=f===cur?'true':'false';b.onclick=()=>{cur=f;pills.querySelectorAll('button').forEach(x=>x.dataset.active=x===b?'true':'false');draw();};pills.appendChild(b);}
  if(w.title)host.appendChild(el('h3','',w.title));bar.appendChild(pills);host.append(bar,wrap);draw();
}
function makeFilterBar(list,field,onChange){
  const wrap=el('div','kbn-toolbar'),q=el('input','kbn-search'),pills=el('div','kbn-nav');
  q.type='search';q.placeholder='Search…';
  const ff=field||['status','state','kind','tier','group'].find(k=>list.some(r=>r&&r[k]!==undefined))||'';
  const vals=ff?['All',...new Set(list.map(r=>r&&r[ff]).filter(v=>v!==undefined&&v!==null&&v!=='').map(String))].slice(0,10):[];
  let cur='All';
  const emit=()=>onChange(q.value.trim().toLowerCase(),cur,ff);q.oninput=emit;
  for(const v of vals){const b=el('button','kbn-pill',v);b.type='button';b.dataset.active=v===cur?'true':'false';b.onclick=()=>{cur=v;pills.querySelectorAll('button').forEach(x=>x.dataset.active=x===b?'true':'false');emit();};pills.appendChild(b);}
  wrap.appendChild(q);if(vals.length>1)wrap.appendChild(pills);return wrap;
}
function renderCardGrid(host,w,data,sec,insp){
  const list=pickList(w.source==='secondary'?sec:data,w.list_path),grid=el('div','kbn-card-grid'),titleF=w.title_field||'title',idF=w.id_field||'id',subF=w.subtitle_field||'summary';
  if(w.title)host.appendChild(el('h3','',w.title));
  const draw=(term,flt,ff)=>{grid.textContent='';const rows=list.filter(r=>(flt==='All'||String(r&&r[ff])===flt)&&(!term||JSON.stringify(r).toLowerCase().includes(term)));
    if(!rows.length){grid.appendChild(el('div','kbn-empty',w.empty_text||'No matching cards'));return;}
    rows.forEach((r,i)=>{const ttl=fmtVal(r[titleF]||r.name||r[idF]||'Item'),c=el('button','kbn-tile'),hd=el('div','kbn-tile-head'),bd=el('div','kbn-tile-body'),meta=r.status||r.state||r.tier||'';c.type='button';
      hd.appendChild(el('strong','',ttl));if(meta)hd.appendChild(el('span','kbn-badge',fmtVal(meta)));bd.appendChild(el('span','kbn-kpi-label',fmtVal(r[subF]||r.description||'')));c.append(hd,bd);
      c.onclick=()=>{grid.querySelectorAll('.kbn-tile').forEach(x=>x.classList.remove('active'));c.classList.add('active');showDetail(ttl,r,insp);};
      if(insp&&i===0){c.classList.add('active');showDetail(ttl,r,insp);}grid.appendChild(c);});};
  host.append(makeFilterBar(list,w.filter_field,draw),grid);draw('','All','');
}
function renderDataTable(host,w,data,sec,insp,reload){
  const list=pickList(w.source==='secondary'?sec:data,w.list_path).filter(r=>r&&typeof r==='object'),cols=Array.isArray(w.columns)&&w.columns.length?w.columns:(list.length?Object.keys(list[0]).slice(0,8):[]);
  const acts=Array.isArray(w.row_actions)?w.row_actions:[],badgeCols=new Set(['status','clean','mode','tier','source']),box=el('div','kbn-tbl-wrap');let sortCol='',sortAsc=true,lastQ='',lastF='All',lastFF='';
  const stTone=(lc,val)=>{const s=String(val||'').toLowerCase();return lc==='clean'?(val===true?' tone-ok':(val===false?' tone-warn':'')):lc==='status'?((s==='running'||s==='ok'||s==='online')?' tone-ok':(s==='stopped'||s==='standby')?' tone-warn':(s==='errored'||s==='failed')?' tone-err':''):'';};
  if(w.title)host.appendChild(el('h3','',w.title));
  const draw=(term,flt,ff)=>{lastQ=term;lastF=flt;lastFF=ff;box.textContent='';
    let rows=list.filter(r=>(flt==='All'||String(r[ff])===flt)&&(!term||JSON.stringify(r).toLowerCase().includes(term)));
    if(sortCol){rows=[...rows].sort((a,b)=>{const av=fmtVal(a[sortCol]),bv=fmtVal(b[sortCol]);return sortAsc?av.localeCompare(bv,undefined,{numeric:true}):bv.localeCompare(av,undefined,{numeric:true});});}
    if(!rows.length||!cols.length){box.appendChild(el('div','kbn-empty',w.empty_text||'No rows'));return;}
    const tbl=el('table','kbn-tbl'),th=el('thead'),hr=el('tr'),tb=el('tbody');
    for(const col of cols){const c=el('th','',humanKey(col)+(sortCol===col?(sortAsc?' ▲':' ▼'):''));c.tabIndex=0;c.style.cursor='pointer';c.setAttribute('aria-sort',sortCol===col?(sortAsc?'ascending':'descending'):'none');
      c.onclick=()=>{if(sortCol===col)sortAsc=!sortAsc;else{sortCol=col;sortAsc=true;}draw(lastQ,lastF,lastFF);};c.onkeydown=(e)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();c.onclick();}};hr.appendChild(c);}
    if(acts.length)hr.appendChild(el('th','','Actions'));th.appendChild(hr);tbl.appendChild(th);
    for(const r of rows){const tr=el('tr');tr.style.cursor='pointer';tr.onclick=()=>showDetail(fmtVal(r[cols[0]]),r,insp);
      for(const col of cols){const td=el('td',''),lc=String(col).toLowerCase(),val=r[col];
        if(badgeCols.has(lc))td.appendChild(el('span','kbn-badge'+stTone(lc,val),fmtVal(val)));else td.textContent=fmtVal(val);tr.appendChild(td);}
      if(acts.length){const td=el('td',''),grp=el('div','kbn-nav');
        for(const act of acts){if(act.kind_match&&String(r.kind)!==act.kind_match)continue;
          const ab=el('button','kbn-pill kbn-btn-sm',act.label||act.action||'Run');ab.type='button';
          ab.onclick=(e)=>{e.stopPropagation();const pk=act.payload_key||'label',key=r[act.key_field||'label'],body={action:act.action};body[pk]=key;ab.disabled=true;
            apiPost(act.api,body).then(()=>{toast((act.label||act.action)+': '+fmtVal(key));if(reload)reload();if(String(key)==='com.athousandcarets.workbench')setTimeout(()=>location.reload(),1800);})
              .catch(err=>toast('Action failed: '+fmtVal(err.message||err),true)).finally(()=>{ab.disabled=false;});};grp.appendChild(ab);}
        td.appendChild(grp);tr.appendChild(td);}tb.appendChild(tr);}
    tbl.appendChild(tb);box.appendChild(tbl);};
  host.append(makeFilterBar(list,w.filter_field,draw),box);draw('','All','');
}
function renderComparator(host,w,data,sec){
  const list=pickList(w.source==='secondary'?sec:data,w.list_path||'seats');
  if(w.title)host.appendChild(el('h3','',w.title));
  if(!list.length){host.appendChild(el('div','kbn-empty',w.empty_text||'No entities to compare'));return;}
  const idF=w.id_field||'id',lblF=w.label_field||'name',denyF=w.deny_field||'hard_deny_paths';
  const ovF=w.overlap_field||['allowed_paths','seams','repos','tags'].find(k=>list.some(r=>Array.isArray(r&&r[k])))||'allowed_paths';
  const row=el('div','kbn-toolbar'),sA=el('select','kbn-search'),sB=el('select','kbn-search'),seam=el('div','kbn-seam-box'),out=el('div','kbn-cmp');
  list.forEach((it,i)=>{const lbl=fmtVal(it[lblF]||it[idF]||('Item '+i));sA.appendChild(el('option','',lbl));sB.appendChild(el('option','',lbl));});
  if(list.length>1)sB.selectedIndex=1;
  const addGrp=(lbl,arr)=>{const g=el('div','kbn-kpi');g.append(el('span','kbn-kpi-label',lbl+' ('+arr.length+')'),mkChips(arr));seam.appendChild(g);};
  const draw=()=>{out.textContent='';seam.textContent='';const a=list[sA.selectedIndex]||list[0],b=list[sB.selectedIndex]||list[0];
    const aL=Array.isArray(a[ovF])?a[ovF].map(String):[],bL=Array.isArray(b[ovF])?b[ovF].map(String):[],sAset=new Set(aL),sBset=new Set(bL);
    const dA=new Set(Array.isArray(a[denyF])?a[denyF].map(String):[]),dB=new Set(Array.isArray(b[denyF])?b[denyF].map(String):[]);
    addGrp('Shared Seams',bL.filter(x=>sAset.has(x)));addGrp('Only in A',aL.filter(x=>!sBset.has(x)));
    addGrp('Only in B',bL.filter(x=>!sAset.has(x)));addGrp('Shared Denies',[...dB].filter(x=>dA.has(x)));
    for(const it of[a,b]){const c=el('div','kbn-cmp-col');c.appendChild(el('h3','',fmtVal(it[lblF]||it[idF])));
      for(const[k,v]of Object.entries(it)){if(k===lblF||k===idF)continue;const rw=el('div','kbn-kpi');rw.append(el('span','kbn-kpi-label',humanKey(k)),Array.isArray(v)?mkChips(v):el('span','',fmtVal(v)));c.appendChild(rw);}out.appendChild(c);}};
  sA.onchange=draw;sB.onchange=draw;row.append(sA,sB);host.append(row,seam,out);draw();
}
function renderActionForm(host,w,data,sec,reload){
  const det=el('details','kbn-box'),sum=el('summary','',w.title||'Quick Action'),fm=el('form','kbn-form'),res=el('div','kbn-kpi'),inputs={};res.hidden=true;
  const fields=Array.isArray(w.fields)&&w.fields.length?w.fields:[{name:'title',label:'Title',required:true},{name:'note',label:'Note'}];
  for(const f of fields){const row=el('div','kbn-kpi');const inp=f.type==='select'&&Array.isArray(f.options)?el('select',''):el('input','');
    if(inp.tagName==='SELECT'){for(const o of f.options)inp.appendChild(el('option','',String(o)));}else{inp.type=f.type||'text';inp.placeholder=f.placeholder||'';if(f.required)inp.required=true;}
    inputs[f.name]=inp;row.append(el('label','kbn-kpi-label',f.label||humanKey(f.name)),inp);fm.appendChild(row);}
  const go=el('button','kbn-btn-pri',w.submit_label||'Submit');go.type='submit';fm.appendChild(go);
  fm.onsubmit=(e)=>{e.preventDefault();const body={};for(const[k,n]of Object.entries(inputs))body[k]=n.value;
    go.disabled=true;apiPost(w.action_api||w.api||'/api/action',body).then(j=>{res.textContent='';res.append(el('span','kbn-kpi-label','Result'),el('span','kbn-kpi-val',fmtVal(j&&(j.message||j.status||j.id||j))));res.hidden=false;det.open=true;toast('Saved');fm.reset();if(reload&&w.reload_on_success)reload();}).catch(err=>toast('Error: '+fmtVal(err.message||err),true)).finally(()=>{go.disabled=false;});};
  det.append(sum,fm,res);host.appendChild(det);
}
function renderStatList(host,w,data,sec){
  const src=getPath(w.source==='secondary'?sec:data,w.path||''),box=el('div','kbn-form');
  if(w.title)host.appendChild(el('h3','',w.title));
  if(Array.isArray(w.items)&&w.items.length){for(const it of w.items){const r=el('div','kbn-kpi');r.append(el('span','kbn-kpi-label',it.label||humanKey(it.key||it.field)),el('span','',fmtVal(getPath(src,it.path||it.key||it.field))));box.appendChild(r);}}
  else if(src&&typeof src==='object'&&!Array.isArray(src)){for(const[k,v]of Object.entries(src)){const r=el('div','kbn-kpi');r.append(el('span','kbn-kpi-label',humanKey(k)),el('span','',fmtVal(v)));box.appendChild(r);}}
  else{box.appendChild(el('div','',fmtVal(src)));}
  host.appendChild(box);
}
function renderChatMsg(tx,w,rec,save){
  const cls=rec.cls||'seat',m=el('div','kbn-chat-msg '+cls),hd=el('div','kbn-view-head');
  if(cls==='meta-turn'){
    hd.appendChild(el('span','kbn-badge','Helmut · meta-trail'));
    m.append(hd,el('div','',fmtVal(rec.text)));
  }else if(cls==='cross-comm'){
    const lbl='@'+(rec.from||'studio')+' → @'+(rec.to||'studio')+' · '+(rec.kind||'sync');
    hd.appendChild(el('span','kbn-badge',lbl));
    m.append(hd,el('div','',fmtVal(rec.text)));
  }else if(cls==='fleet-note'){
    const evs=Array.isArray(rec.fleet_events)?rec.fleet_events:[];
    const chips=el('div','kbn-chips');
    for(const ev of evs){
      const txt=(ev&&typeof ev==='object')?((ev.runner||ev.seat||'runner')+': '+(ev.status||ev.state||'ok')):fmtVal(ev);
      chips.appendChild(el('span','kbn-badge',txt));
    }
    m.appendChild(chips);
  }else if(cls==='ack'){
    hd.appendChild(el('span','kbn-kpi-label',rec.meta||((rec.who||'seat')+' · roger / progress')));
    m.append(hd,el('div','',fmtVal(rec.text)));
  }else{
    hd.appendChild(el('span',rec.engine==='atlas-brain'?'kbn-badge kbn-engine-native':'kbn-kpi-label',rec.meta||rec.who||'seat'));
    if(rec.trust_badge)hd.appendChild(el('span','kbn-badge',String(rec.trust_badge)));
    if(w.stamp_api&&cls==='seat'&&!rec.isErr&&!rec.seed){
      const sb=el('button','kbn-pill kbn-btn-sm',rec.stamped?'Stamped':'✓ Stamp');
      sb.type='button';sb.disabled=!!rec.stamped;
      sb.onclick=()=>{sb.disabled=true;
        apiPost(w.stamp_api,{seat:rec.seat||rec.who,scope:rec.scope||'general',prompt:rec.prompt||'',reply:rec.text||'',note:String(rec.reply||rec.text||'').slice(0,180)})
          .then((res)=>{rec.stamped=true;sb.textContent='Stamped';save();
            const extra=res&&(res.rung_label||res.stamps!==undefined)?(' ('+[res.rung_label,res.stamps!==undefined?res.stamps+' stamps':''].filter(Boolean).join(' · ')+')'):'';
            toast('Stamped'+extra);})
          .catch(e=>{sb.disabled=false;toast('Stamp failed: '+fmtVal(e.message||e),true);});};
      hd.appendChild(sb);
    }
    m.append(hd,el('div','',fmtVal(rec.text)));
    if(Array.isArray(rec.honesty_flags)&&rec.honesty_flags.length){
      m.appendChild(el('span','kbn-badge tone-warn',rec.honesty_flags.join(', ')));
    }
    if(Array.isArray(rec.trace)&&rec.trace.length){
      const dt=el('details','kbn-trace'),okN=rec.trace.filter(t=>t&&t.ok).length;
      dt.appendChild(el('summary','',okN+'/'+rec.trace.length+' tools ok'));
      for(const t of rec.trace){
        dt.appendChild(el('div','kbn-trace-row','› '+fmtVal(t.step)+'. '+fmtVal(t.call)+' → '+fmtVal(t.status)));
      }
      m.appendChild(dt);
    }
  }
  tx.appendChild(m);tx.scrollTop=tx.scrollHeight;
}
function renderPresenceBar(hostEl,pData,onSelectSeat){
  if(!hostEl)return;hostEl.textContent='';
  if(!pData||typeof pData!=='object')return;
  if(pData.founder_priority)hostEl.appendChild(el('span','kbn-badge tone-warn','🎯 Steering Lane · Priority'));
  if(pData.tier1_mode)hostEl.appendChild(el('span','kbn-kpi-label','Tier-1: '+fmtVal(pData.tier1_mode)));
  const chips=Array.isArray(pData.chips)?pData.chips:[];
  for(const ch of chips){
    const s=String((ch&&ch.seat)||''),lbl=fmtVal((ch&&ch.label)||s||'seat');
    const b=el('button','kbn-badge kbn-presence-chip'+(ch&&ch.tone?' tone-'+ch.tone:''),lbl);
    b.type='button';if(s&&onSelectSeat)b.onclick=()=>onSelectSeat(s);
    hostEl.appendChild(b);
  }
}
function renderChatWindow(tx,w,hist,visLimit,onExpand,save){
  tx.textContent='';
  if(hist.length>visLimit){const b=el('button','kbn-pill','Show earlier ('+(hist.length-visLimit)+' older)');b.type='button';b.onclick=onExpand;tx.appendChild(b);}
  for(const rec of hist.slice(-visLimit))renderChatMsg(tx,w,rec,save);
}
function renderChatConsole(host,w,data,sec,insp){
  const list=pickList(w.source==='secondary'?sec:data,w.list_path||'seats');
  const lblF=w.label_field||'name',idF=w.id_field||'id',grpF=w.group_field||['group','tier','ring_ceiling','category'].find(k=>list.some(r=>r&&r[k]!==undefined))||'';
  const feat=new Set(Array.isArray(w.featured)?w.featured.map(String):[]),models=Array.isArray(w.models)?w.models.map(String):[],qps=Array.isArray(w.quick_prompts)?w.quick_prompts:[];
  const sid=(it)=>String(it&&(it[idF]||it[lblF]||'')||''),isQuar=(it)=>!!(it&&(it.id==='compass'||it.quarantined));
  const isOn=(it)=>!!(it&&(it.warm||it.active)),storeKey='kbn_chat_v3_'+SLUG;
  let onlyFeat=feat.size>0,multi=false,cur=(w.default_seat&&list.find(x=>String(x[idF])===String(w.default_seat)))||list[0]||null;
  cur=null;let sel=new Set(),curModel=models[0]||'',hist=[];
  try{const raw=JSON.parse(localStorage.getItem(storeKey)||'[]');if(Array.isArray(raw))hist=raw.filter(m=>{const mt=String((m&&m.meta)||'').toLowerCase();return !mt.includes('qwen')&&!mt.includes('ol'+'lama');});}catch{hist=[];}
  if(!hist.length&&w.feed_path){const seed=getPath(data,w.feed_path);if(Array.isArray(seed))hist=seed.map(m=>{
    if(typeof m==='string'){const i=m.indexOf(': '),pf=i>0?m.slice(0,i):'pulse';return {who:pf,meta:i>0?(pf+' · pulse'):'pulse',text:i>0?m.slice(i+2):m,cls:'seat',seed:true};}
    const raw=m.text||m.reply||m.body||m.message||m.prompt||fmtVal(m),i=typeof raw==='string'?raw.indexOf(': '):-1;
    const hasSrc=!!(m.who||m.seat||m.role||m.sender),pf=m.who||m.seat||m.role||m.sender||(i>0?raw.slice(0,i):'pulse');
    return {who:pf,meta:m.meta||(pf+' · pulse'),text:(!hasSrc&&i>0)?raw.slice(i+2):raw,cls:(m.role==='user'||m.cls==='me')?'me':'seat',stamped:!!m.stamped,seed:true};});}
  const save=()=>{try{localStorage.setItem(storeKey,JSON.stringify(hist.slice(-80)));}catch{void 0;}};
  const narBar=(w.narrator_label||(data&&data.narrator))?el('div','kbn-narrator-bar'):null,narNote=el('span','kbn-kpi-label','');
  const setNar=(note)=>{if(narBar)narNote.textContent=note||((data&&data.narrator&&data.narrator.note)||'Always-on Meta Narrator · Atlas Brain primary');};
  if(narBar){narBar.append(el('span','kbn-dot on'),el('strong','',w.narrator_label||'Helmut · Meta Orchestrator'),narNote);setNar();}
  const ctrls=el('div','kbn-nav'),bar=el('div','kbn-chat-pills'),ban=el('div','kbn-seat-banner'),presBar=w.presence_api?el('div','kbn-presence-bar'):null,tx=el('div','kbn-chat-log');
  const pollPresence=()=>{if(!presBar||!w.presence_api||!host.isConnected)return;
    const activeParts=['helmut','keel',...[...sel].filter(x=>x!=='helmut'&&x!=='keel')];
    const u=w.presence_api+'?seat='+encodeURIComponent(cur?sid(cur):'keel')+'&participants='+encodeURIComponent(activeParts.join(','));
    fetch(u).then(r=>r.ok?r.json():null).then(pd=>{if(!pd)return;renderPresenceBar(presBar,pd,(s)=>{if(sel.has(s)){sel.delete(s);cur=null;}else{sel.add(s);cur=list.find(it=>sid(it)===s)||null;}drawPills(lastTerm,lastFlt,lastFF);setBanner();});
      if(Array.isArray(pd.proactive_turns)){for(const pt of pd.proactive_turns){if(pt&&pt.id&&pt.text&&activeParts.includes(String(pt.seat||'').toLowerCase())&&!hist.some(m=>m.proactive_id===pt.id)){
        const pRec={who:pt.seat||'studio',seat:pt.seat||'studio',meta:(pt.seat||'studio')+' · spontaneous · '+(pt.kind||'check-in'),text:String(pt.text),cls:'seat',proactive_id:String(pt.id),scope:'spontaneous:'+(pt.seat||'studio'),stamped:false};
        hist.push(pRec);drawMsg(pRec);save();tx.scrollTop=tx.scrollHeight;}}}}).catch(()=>{void 0;});};
  const qpBar=el('div','kbn-chips'),fm=el('div','kbn-chat-form'),inp=el('input','kbn-search'),btn=el('button','kbn-btn-pri','Send');
  btn.type='button';inp.placeholder=w.placeholder||'Message selected seat(s)…';if(w.title)host.appendChild(el('h3','',w.title));
  const modSel=models.length?el('select','kbn-search'):null;
  if(modSel){for(const md of models)modSel.appendChild(el('option','',md));modSel.value=curModel;modSel.onchange=()=>{curModel=modSel.value;};}
  const setBanner=()=>{ban.textContent='';const q=isQuar(cur),extras=[...sel].filter(s=>s!=='keel'&&s!=='helmut');
    if(!extras.length){ban.append(el('span','kbn-dot on'),el('strong','','Trio Room · Maxl · Keel · Helmut'),el('span','kbn-badge','default trio'));}
    else{ban.append(el('span','kbn-dot '+(q?'quar':(isOn(cur)?'on':'idle'))),el('strong','','Trio + '));
      for(const s of extras){const cb=el('button','kbn-badge','@'+s+' ×');cb.type='button';cb.onclick=()=>{sel.delete(s);if(cur&&sid(cur)===s)cur=null;drawPills(lastTerm,lastFlt,lastFF);setBanner();};ban.appendChild(cb);}}
    if(q)ban.appendChild(el('span','kbn-badge tone-err','Quarantined (0B)'));
    if(modSel)ban.appendChild(modSel);inp.disabled=q;btn.disabled=q;
    if(insp&&cur)showDetail(lbl,cur,insp);pollPresence();};
  const togBtn=feat.size?el('button','kbn-pill',onlyFeat?'All ('+list.length+')':'Featured'):null;
  const mulBtn=el('button','kbn-pill','Multi'),cpBtn=el('button','kbn-pill','Copy @'),clBtn=el('button','kbn-pill','Clear');
  let lastTerm='',lastFlt='All',lastFF='';
  const drawPills=(term,flt,ff)=>{lastTerm=term;lastFlt=flt;lastFF=ff;bar.textContent='';
    const shown=list.filter(it=>(!onlyFeat||feat.has(sid(it))||feat.has(String(it[lblF]||'')))&&(flt==='All'||String(it&&it[ff])===flt)&&(!term||String(it[lblF]||it[idF]||'').toLowerCase().includes(term)));
    if(!shown.length){bar.appendChild(el('div','kbn-empty',w.empty_text||'No matching seats'));return;}
    for(const it of shown){const id=sid(it),q=isQuar(it),lbl=fmtVal(it[lblF]||it[idF]||'seat'),b=el('button','kbn-pill');b.type='button';
      b.dataset.active=sel.has(id)?'true':'false';b.setAttribute('aria-pressed',sel.has(id)?'true':'false');
      b.append(el('span','kbn-dot '+(q?'quar':(isOn(it)?'on':'idle'))),document.createTextNode(lbl));
      if(it.write_mode==='read_only')b.appendChild(el('span','kbn-badge','RO'));
      b.onclick=(e)=>{if(sel.has(id)){sel.delete(id);if(cur&&sid(cur)===id)cur=null;}else{if(!multi&&!e.shiftKey&&!e.metaKey&&!e.ctrlKey)sel.clear();sel.add(id);cur=it;}
        drawPills(lastTerm,lastFlt,lastFF);setBanner();};
      bar.appendChild(b);}};
  if(togBtn){togBtn.type='button';togBtn.onclick=()=>{onlyFeat=!onlyFeat;togBtn.textContent=onlyFeat?'All ('+list.length+')':'Featured';drawPills(lastTerm,lastFlt,lastFF);};ctrls.appendChild(togBtn);}
  mulBtn.type='button';mulBtn.dataset.active='false';mulBtn.onclick=()=>{multi=!multi;mulBtn.dataset.active=multi?'true':'false';mulBtn.setAttribute('aria-pressed',multi?'true':'false');};
  cpBtn.type='button';cpBtn.onclick=()=>{const txt=[...(sel.size?sel:(cur?[sid(cur)]:[]))].map(x=>'@'+x).join(' ');
    if(!txt){toast('No seats selected',true);return;}
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(txt).then(()=>toast('Copied '+txt)).catch(()=>toast(txt));else toast(txt);};
  clBtn.type='button';clBtn.onclick=()=>{hist=[];try{localStorage.removeItem(storeKey);}catch{void 0;}tx.textContent='';toast('Chat cleared');};
  ctrls.append(mulBtn,cpBtn,clBtn);
  let visLimit=12;const redraw=()=>renderChatWindow(tx,w,hist,visLimit,()=>{visLimit+=12;redraw();},save);
  const drawMsg=(rec)=>{if(hist.length>visLimit)redraw();else renderChatMsg(tx,w,rec,save);};
  redraw();
  for(const qp of qps){const lbl=typeof qp==='string'?qp:(qp.label||qp.prompt||''),val=typeof qp==='string'?qp:(qp.prompt||qp.label||'');
    const cb=el('button','kbn-pill',lbl);cb.type='button';cb.onclick=()=>{inp.value=val;inp.focus();};qpBar.appendChild(cb);}
  const postUrl=w.send_api||w.post_api||'/api/roundtable/proxy';
  const send=async()=>{const txt=inp.value.trim();if(btn.disabled||!txt)return;
    const rawIds=sel.size===0?[w.default_seat||'keel']:[...sel];
    const targetIds=rawIds.filter(id=>id&&id.toLowerCase()!=='compass'&&!isQuar(list.find(it=>sid(it)===id)));
    if(!targetIds.length){toast('No eligible seat selected',true);return;}
    const isBad=(m)=>!!(m.seed||m.isErr||/^Error\b/i.test(String(m.who||''))||String(m.text||'').toLowerCase().includes('not connected to the current status'));
    const llmHist=hist.filter(m=>!isBad(m)).slice(-8).map(m=>({role:m.cls==='me'?'user':'assistant',content:m.text}));
    const model=modSel?modSel.value:'';inp.value='';
    const uRec={who:'You -> '+targetIds.map(x=>'@'+x).join(' '),text:txt,cls:'me'};hist.push(uRec);drawMsg(uRec);save();btn.disabled=true;pollPresence();
    try{for(const target of targetIds){
      if(w.ack_api){try{const a=await apiPost(w.ack_api,{seat:target,prompt:txt,history:llmHist});
        if(a){const aRec={who:a.seat||target,meta:(a.seat||target)+' · roger',text:a.text||a.ack||a.message||a.reply||fmtVal(a),cls:'ack'};hist.push(aRec);drawMsg(aRec);save();}}catch{void 0;}}
      let th=el('div','kbn-chat-msg seat');th.appendChild(el('div','kbn-kpi-label','Thinking (@'+target+')…'));tx.appendChild(th);tx.scrollTop=tx.scrollHeight;const t0=Date.now();
      try{let curPrompt=txt,curRestarts=0,curBrief='';for(let beat=1;beat<=5;beat++){
        const j=await apiPost(postUrl,{seat:target,seats:targetIds,prompt:curPrompt,beat,restarts:curRestarts,restart_brief:curBrief,history:llmHist});
        if(j&&(Array.isArray(j.pulled_seats)||Array.isArray(j.release_seats))){let ch=0;for(const x of(j.pulled_seats||[])){const s=String(x||'').toLowerCase();if(s&&s!=='keel'&&s!=='helmut'&&s!=='compass'&&!sel.has(s)){sel.add(s);ch=1;}}for(const x of(j.release_seats||[])){if(sel.delete(String(x||'').toLowerCase()))ch=1;}if(ch){drawPills(lastTerm,lastFlt,lastFF);setBanner();}}
        if(th){th.remove();th=null;}
        if(j&&j.meta_turn){const mRec={who:'Helmut',text:typeof j.meta_turn==='string'?j.meta_turn:(j.meta_turn.text||fmtVal(j.meta_turn)),cls:'meta-turn'};hist.push(mRec);drawMsg(mRec);save();}
        if(j&&Array.isArray(j.cross_comms)){for(const cc of j.cross_comms){
          const cRec={from:cc.from||target,to:cc.to||'studio',kind:cc.kind||'sync',text:cc.summary||cc.text||fmtVal(cc),cls:'cross-comm'};hist.push(cRec);drawMsg(cRec);save();}}
        if(j&&Array.isArray(j.fleet_events)&&j.fleet_events.length){const fRec={fleet_events:j.fleet_events,cls:'fleet-note'};hist.push(fRec);drawMsg(fRec);save();}
        const elp=j&&j.elapsed_s!==undefined?Number(j.elapsed_s):Number(((Date.now()-t0)/1000).toFixed(1));
        const rs=(j&&j.seat)||target,rmd=(j&&j.mode)||'',eng=(j&&j.engine)||'';
        const us=j&&(j.elapsed_us!==undefined?j.elapsed_us:(j.latency_us!==undefined?j.latency_us:(j.us!==undefined?j.us:undefined)));
        const ms=us!==undefined?(Number(us)/1000).toFixed(1)+'ms':(Number.isFinite(elp)?(elp+'s'):'');
        const meta=[rs,eng||rmd||'atlas-brain',ms].filter(Boolean).join(' · ');
        if(j&&j.helmut_narration)setNar(String(j.helmut_narration));
        const rRec={who:rs,seat:rs,mode:rmd,engine:eng,elapsed_s:elp,prompt:curPrompt,meta,text:(j&&((j.continue_queued&&j.beat_note)||j.reply||j.message||j.status))||fmtVal(j),trace:Array.isArray(j&&j.trace)?j.trace:null,honesty_flags:Array.isArray(j&&j.honesty_flags)?j.honesty_flags:null,trust_badge:(j&&j.trust_badge)||'',scope:(j&&j.scope)||'general',cls:(j&&j.continue_queued)?'ack':'seat',stamped:false};
        hist.push(rRec);drawMsg(rRec);save();
        if(j&&j.continue_queued&&j.next_prompt&&beat<5){
          curPrompt=txt+'\n[Beat '+(beat+1)+' follow-up: '+String(j.next_prompt)+']';curRestarts=Number(j.restarts||0);curBrief=String(j.restart_brief||'');
          th=el('div','kbn-chat-msg seat');th.appendChild(el('div','kbn-kpi-label',j.beat_note||('Continuing (@'+target+' · beat '+(beat+1)+'): '+String(j.next_prompt).slice(0,90))));tx.appendChild(th);tx.scrollTop=tx.scrollHeight;
        }else{break;}
      }}catch(e){if(th)th.remove();const eRec={who:'Error ('+target+')',text:fmtVal(e.message||e),cls:'seat',isErr:true};hist.push(eRec);drawMsg(eRec);save();}
    }}finally{btn.disabled=isQuar(cur);pollPresence();}};
  inp.onkeydown=(e)=>{if(e.key==='Enter'){e.preventDefault();send();}};btn.onclick=send;
  fm.append(inp,btn);const fBar=makeFilterBar(list,grpF,drawPills);fBar.appendChild(ctrls);
  if(narBar)host.appendChild(narBar);host.append(fBar,bar,ban);if(presBar)host.appendChild(presBar);host.appendChild(tx);if(qps.length)host.appendChild(qpBar);host.appendChild(fm);drawPills('','All','');setBanner();
  if(presBar){const iv=setInterval(()=>{if(!host.isConnected){clearInterval(iv);return;}if(!document.hidden)pollPresence();},4000);}
}
function renderGridBoard(box,w){
  const N=Math.max(5,Math.min(9,Number(w.grid_size||5))),par=Number(w.par||N*2),sk='kbn_grid_'+(w.id||'default');
  let st={r:N-1,c:0,moves:0,vis:{},done:false,streak:0};try{const sv=JSON.parse(localStorage.getItem(sk)||'null');if(sv&&typeof sv.streak==='number')st.streak=sv.streak;}catch{void 0;}
  st.vis[st.r+','+st.c]=1;const goal={r:0,c:N-1};
  const hud=el('div','kbn-chips'),grid=el('div','kbn-grid-board'),acts=el('div','kbn-chips');
  grid.setAttribute('role','grid');grid.style.gridTemplateColumns='repeat('+N+',minmax(44px,1fr))';
  const mv=el('span','kbn-badge','Moves: 0'),pr=el('span','kbn-badge','Par: '+par),sr=el('span','kbn-badge','Streak: '+st.streak);
  hud.append(mv,pr,sr);
  const draw=()=>{grid.textContent='';mv.textContent='Moves: '+st.moves;sr.textContent='Streak: '+st.streak;
    for(let r=0;r<N;r++){for(let c=0;c<N;c++){
      const k=r+','+c,on=st.r===r&&st.c===c,seen=!!st.vis[k],b=el('button','kbn-pill',on?'●':(r===goal.r&&c===goal.c&&seen?'★':(seen?'·':'?')));
      b.type='button';b.style.minWidth='44px';b.style.minHeight='44px';b.setAttribute('role','gridcell');b.setAttribute('aria-label','Row '+(r+1)+' Col '+(c+1));
      if(on)b.dataset.active='true';b.onclick=()=>{if(Math.abs(r-st.r)+Math.abs(c-st.c)===1)step(r-st.r,c-st.c);};grid.appendChild(b);
    }}};
  const step=(dr,dc)=>{if(st.done)return;const nr=st.r+dr,nc=st.c+dc;if(nr<0||nr>=N||nc<0||nc>=N)return;
    st.r=nr;st.c=nc;st.moves++;st.vis[nr+','+nc]=1;if(nr===goal.r&&nc===goal.c){st.done=true;st.streak++;try{localStorage.setItem(sk,JSON.stringify({streak:st.streak}));}catch{void 0;}toast('Solved in '+st.moves+' moves!');}draw();};
  grid.tabIndex=0;grid.onkeydown=(e)=>{const m={ArrowUp:[-1,0],w:[-1,0],ArrowDown:[1,0],s:[1,0],ArrowLeft:[0,-1],a:[0,-1],ArrowRight:[0,1],d:[0,1]}[e.key];if(m){e.preventDefault();step(m[0],m[1]);}};
  const rev=el('button','kbn-pill','Reveal'),cp=el('button','kbn-pill','Share Copy');rev.type='button';cp.type='button';
  rev.onclick=()=>{for(let r=0;r<N;r++)for(let c=0;c<N;c++)st.vis[r+','+c]=1;draw();};
  cp.onclick=()=>{const txt=(w.title||'Grid')+' '+st.moves+'/'+par+' Streak:'+st.streak;if(navigator.clipboard)navigator.clipboard.writeText(txt).then(()=>toast('Copied')).catch(()=>toast(txt));else toast(txt);};
  acts.append(rev,cp);box.append(hud,grid,acts);draw();
}
function renderCompassDial(box,w){
  const words=['ANCHOR','BEACON','COMPASS','HARBOR','LANTERN','MARINER','VOYAGE'],sk='kbn_comp_'+(w.id||'default');
  const tgt=String(w.target_word||words[new Date().getDate()%words.length]).toUpperCase();
  let lo='A',hi='Z',tries=0,streak=0,done=false;try{const sv=JSON.parse(localStorage.getItem(sk)||'null');if(sv&&typeof sv.streak==='number')streak=sv.streak;}catch{void 0;}
  const wrap=el('div','kbn-compass'),hud=el('div','kbn-chips'),kb=el('div','kbn-chips'),log=el('div','kbn-chips');
  const svg=svgEl('svg',{viewBox:'0 0 120 120',width:'120',height:'120'});
  svg.append(svgEl('circle',{cx:'60',cy:'60',r:'52',fill:'none',stroke:'#262930','stroke-width':'6'}),svgEl('line',{x1:'60',y1:'60',x2:'60',y2:'18',stroke:'#d87c4a','stroke-width':'4'}),svgEl('line',{x1:'60',y1:'60',x2:'60',y2:'102',stroke:'#8e94a0','stroke-width':'3'}));
  const iv=el('span','kbn-badge','['+lo+' .. '+hi+']'),pr=el('span','kbn-badge','Par: 5'),rk=el('span','kbn-badge','Streak: '+streak);
  hud.append(iv,pr,rk);
  const guess=(ch)=>{if(done)return;tries++;const c0=tgt[0];let sym='✓';if(ch<c0){sym='→';if(ch>lo)lo=ch;}else if(ch>c0){sym='←';if(ch<hi)hi=ch;}else{sym='✦';done=true;streak++;try{localStorage.setItem(sk,JSON.stringify({streak}));}catch{void 0;}toast('Target '+tgt+' in '+tries+'!');}
    iv.textContent='['+lo+' .. '+hi+']';rk.textContent='Streak: '+streak;log.appendChild(el('span','kbn-badge',ch+' '+sym));};
  for(let i=65;i<=90;i++){const ch=String.fromCharCode(i),b=el('button','kbn-pill',ch);b.type='button';b.style.minWidth='44px';b.style.minHeight='44px';b.onclick=()=>guess(ch);kb.appendChild(b);}
  const cp=el('button','kbn-pill','Share Copy');cp.type='button';cp.onclick=()=>{const txt=(w.title||'Compass')+' '+tries+'/5 Streak:'+streak;if(navigator.clipboard)navigator.clipboard.writeText(txt).then(()=>toast('Copied')).catch(()=>toast(txt));else toast(txt);};
  wrap.append(svg,hud,log,kb,cp);box.appendChild(wrap);
}
const THEMES=['warm-basalt','black-label','sunlit-linen'];
const VIEWS=Array.isArray(SPEC.views)?SPEC.views:[],root=document.querySelector('[data-kbn-machine]')||document.body,themeKey='kbn_theme_'+SLUG;
function applyTheme(t){const v=THEMES.includes(t)?t:THEMES[0];document.documentElement.dataset.theme=v;document.documentElement.style.colorScheme=v==='sunlit-linen'?'light':'dark';try{localStorage.setItem(themeKey,v);}catch{void 0;}const b=document.querySelector('[data-kbn-theme-btn]');if(b)b.textContent='Theme: '+v;}
function cycleTheme(){const cur=document.documentElement.dataset.theme||THEMES[0];applyTheme(THEMES[(THEMES.indexOf(cur)+1)%THEMES.length]);}
function toggleZen(){const on=document.body.classList.toggle('kbn-zen');const b=document.querySelector('[data-kbn-zen-btn]');if(b)b.setAttribute('aria-pressed',on?'true':'false');}
function toggleHelp(force){
  let m=document.getElementById('kbn-shortcuts-modal');if(!m){m=el('div','kbn-modal');m.id='kbn-shortcuts-modal';m.hidden=true;document.body.appendChild(m);}
  if(!m.childElementCount){m.setAttribute('role','dialog');m.setAttribute('aria-modal','true');const c=el('div','kbn-box'),hd=el('div','kbn-view-head'),x=el('button','kbn-pill','Close');x.type='button';x.onclick=()=>{m.hidden=true;};
    hd.append(el('h3','','Keyboard Shortcuts'),x);c.appendChild(hd);const lst=el('div','kbn-form');
    const sc=Array.isArray(SPEC.shortcuts)&&SPEC.shortcuts.length?SPEC.shortcuts:[{key:'t',label:'Cycle theme'},{key:'z',label:'Toggle Zen mode'},{key:'r',label:'Refresh active view'},{key:'?',label:'Toggle shortcuts'},{key:'Esc',label:'Close modal or exit Zen'}];
    for(const s of sc){const rw=el('div','kbn-kpi');rw.append(el('kbd','kbn-badge',s.key),el('span','',s.label));lst.appendChild(rw);}
    c.appendChild(lst);m.appendChild(c);m.onclick=(e)=>{if(e.target===m)m.hidden=true;};}
  m.hidden=force!==undefined?!force:!m.hidden;
}
function matchViewByPath(path,fb){const p=String(path||'/').replace(/\/+$/,'')||'/';return VIEWS.find(v=>(v.route||('/'+v.id))===p||v.id===p.slice(1))||fb;}
function viewByState(st){return VIEWS.find(v=>Number(v.state_id)===st)||VIEWS[st]||VIEWS[0];}
function dispatchWidget(h,w,d,s,insp,rl){const k=(w&&(w.kind||w.type))||'';
  if(k==='kpi_strip'||k==='kpi')renderKpiStrip(h,w,d,s);else if(k==='svg_donut'||k==='donut')renderSvgDonut(h,w,d,s);
  else if(k==='svg_bars'||k==='bars')renderSvgBars(h,w,d,s);else if(k==='swimlanes')renderSwimlanes(h,w,d,s,rl);
  else if(k==='card_grid'||k==='cards')renderCardGrid(h,w,d,s,insp);else if(k==='data_table'||k==='table')renderDataTable(h,w,d,s,insp,rl);
  else if(k==='comparator')renderComparator(h,w,d,s);else if(k==='chat_console'||k==='chat')renderChatConsole(h,w,d,s,insp);
  else if(k==='grid_board')renderGridBoard(h,w);else if(k==='compass_dial')renderCompassDial(h,w);
  else if(k==='action_form'||k==='form')renderActionForm(h,w,d,s,rl);else renderStatList(h,w,d,s);}
const DEPTHS=['baseline','explore','all'],depthKey='kbn_depth_'+SLUG;
function getDepth(){try{const d=localStorage.getItem(depthKey);return DEPTHS.includes(d)?d:'baseline';}catch{return 'baseline';}}
function cycleDepth(){const c=getDepth(),n=DEPTHS[(DEPTHS.indexOf(c)+1)%DEPTHS.length];try{localStorage.setItem(depthKey,n);}catch{void 0;}const b=document.querySelector('[data-kbn-depth-btn]');if(b)b.textContent='Depth: '+n;return n;}
async function boot(){const db=document.querySelector('[data-kbn-depth-btn]');if(db){db.textContent='Depth: '+getDepth();db.onclick=()=>{cycleDepth();const v=viewByState(st);if(v)loadView(v);};}
  try{applyTheme(localStorage.getItem(themeKey)||SPEC.default_theme||THEMES[0]);}catch{applyTheme(THEMES[0]);}
  let wasm=null;try{const wr=await fetch(SLUG+'.wasm');if(wr.ok){const inst=await WebAssembly.instantiate(await wr.arrayBuffer(),{});wasm=inst.instance.exports;}}catch{wasm=null;}
  const initSt=wasm&&wasm.initial?wasm.initial():0,hit=matchViewByPath(location.pathname,viewByState(initSt));let st=hit&&hit.state_id!==undefined?Number(hit.state_id):initSt;
  const syncUrl=(v,push)=>{const rt=(v&&v.route)||'/';try{if(location.protocol!=='file:'&&location.pathname!==rt)history[push?'pushState':'replaceState']({st},'',rt);}catch{void 0;}};
  async function loadWidget(box,v,w,cachedGet,insp,reload){
    box.textContent='';box.dataset.hydrated='false';box.setAttribute('aria-busy','true');if(w.min_height)box.style.setProperty('--kbn-min-h',String(w.min_height));
    const u1=w.api||v.api,u2=w.secondary_api||v.secondary_api;if(!u1&&!u2){box.dataset.hydrated='true';box.setAttribute('aria-busy','false');dispatchWidget(box,w,{},null,insp,reload);return;}
    box.append(el('div','kbn-loading-pill',w.loading_label||('Loading '+(w.title||w.kind||'data')+'…')),el('div','kbn-skeleton'));
    try{const[d,sd]=await Promise.all([u1?cachedGet(u1):Promise.resolve({}),u2?(u1?cachedGet(u2).catch(()=>null):cachedGet(u2)):Promise.resolve(null)]);box.textContent='';box.dataset.hydrated='true';box.setAttribute('aria-busy','false');dispatchWidget(box,w,d,sd,insp,reload);}
    catch(err){box.textContent='';box.dataset.hydrated='true';box.setAttribute('aria-busy','false');const eb=el('div','kbn-kpi tone-err'),rb=el('button','kbn-pill','Retry');rb.type='button';rb.onclick=reload;eb.append(el('span','','Load failed: '+fmtVal(err.message||err)),rb);box.appendChild(eb);}
  }
  function loadView(v){const sec=root.querySelector('[data-kbn-view-id="'+v.id+'"]')||root.querySelector('[data-kbn-view="'+st+'"]'),pnl=sec&&(sec.querySelector('[data-kbn-panel]')||sec);if(!pnl)return;
    pnl.textContent='';const cache=new Map(),cachedGet=(u)=>{if(!cache.has(u))cache.set(u,fetch(u,{cache:'no-store'}).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.json();}));return cache.get(u);};
    const ws=Array.isArray(v.widgets)&&v.widgets.length?v.widgets:[{kind:'stat_list'}],isSplit=v.layout==='split',main=isSplit?el('div','kbn-split-main'):null,aside=isSplit?el('div','kbn-split-aside'):null,insp=isSplit?el('aside','kbn-inspector'):null;
    if(insp)insp.appendChild(el('div','kbn-kpi-label','Select an item to inspect'));
    for(const w of ws){const k=w.kind||w.type||'stat',box=el('div','kbn-box kbn-w-'+k),top=isSplit&&(k==='kpi_strip'||k==='kpi'||k==='action_form'||k==='form'),toAside=isSplit&&w.region==='aside',tgt=toAside?aside:isSplit&&!top?main:pnl;
      if(getDepth()==='baseline'&&(w.tier==='secondary'||w.tier==='advanced')){const det=el('details','kbn-disclosure');det.append(el('summary','',w.why||w.title||'More details'),box);tgt.appendChild(det);}else{tgt.appendChild(box);}
      void loadWidget(box,v,w,cachedGet,insp,()=>loadView(v));}
    if(isSplit){if(aside.childElementCount){aside.appendChild(insp);pnl.append(main,aside);}else pnl.append(main,insp);}}
  const sync=(push)=>{const v=viewByState(st);if(!v)return;root.dataset.kbnState=v.state||v.id;syncUrl(v,push);
    root.querySelectorAll('[data-kbn-view-id]').forEach(s=>{const on=s.dataset.kbnViewId===v.id;s.hidden=!on;s.setAttribute('aria-hidden',on?'false':'true');});
    document.querySelectorAll('a[data-kbn-event],button[data-kbn-event]').forEach(n=>{const on=n.dataset.kbnViewId===v.id||Number(n.dataset.kbnEvent)===Number(v.event_id);n.dataset.active=on?'true':'false';n.setAttribute('aria-pressed',on?'true':'false');if(on)n.setAttribute('aria-current','page');else n.removeAttribute('aria-current');});
    loadView(v);};
  const go=(ev,push)=>{st=wasm&&wasm.step?wasm.step(st,ev):(VIEWS.find(v=>Number(v.event_id)===ev)?.state_id??ev);sync(push);};
  document.addEventListener('click',(e)=>{const a=e.target.closest&&e.target.closest('[data-kbn-event]');if(a){e.preventDefault();go(Number(a.dataset.kbnEvent),true);return;}
    const j=e.target.closest&&e.target.closest('[data-kbn-jump]');if(j){const tgt=j.dataset.kbnJump,v=VIEWS.find(x=>x.id===tgt||x.route===tgt||x.state===tgt);if(v){e.preventDefault();go(Number(v.event_id),true);}}});
  window.addEventListener('popstate',()=>{const v=matchViewByPath(location.pathname,viewByState(initSt));if(v){st=Number(v.state_id);sync(false);}});
  document.querySelector('[data-kbn-theme-btn]')?.addEventListener('click',cycleTheme);
  document.querySelector('[data-kbn-zen-btn]')?.addEventListener('click',toggleZen);
  document.querySelector('[data-kbn-shortcuts-btn]')?.addEventListener('click',()=>toggleHelp());
  root.querySelectorAll('[data-kbn-refresh]').forEach(b=>b.addEventListener('click',()=>{const v=viewByState(st);if(v)loadView(v);}));
  document.addEventListener('keydown',(e)=>{const tag=(e.target&&e.target.tagName||'').toLowerCase();
    if(e.key==='Escape'){const dm=document.getElementById('kbn-detail-modal'),hm=document.getElementById('kbn-shortcuts-modal');if(hm&&!hm.hidden){hm.hidden=true;return;}if(dm&&!dm.hidden){dm.hidden=true;return;}if(document.body.classList.contains('kbn-zen'))toggleZen();return;}
    if(e.metaKey||e.ctrlKey||e.altKey||tag==='input'||tag==='textarea'||tag==='select'||(e.target&&e.target.isContentEditable))return;
    if(e.key==='t')cycleTheme();else if(e.key==='z')toggleZen();else if(e.key==='?')toggleHelp();else if(e.key==='r'){const v=viewByState(st);if(v)loadView(v);}});
  const strip=document.querySelector('[data-kbn-status-pills]'),pills=Array.isArray(SPEC.status_pills)?SPEC.status_pills:[];
  const pollPills=()=>{if(document.hidden)return;for(const p of pills){let n=document.querySelector('[data-kbn-pill="'+p.id+'"]');
    if(!n&&strip){n=p.target?el('button','kbn-pill kbn-status-pill',p.label+': …'):el('span','kbn-badge',p.label+': …');if(p.target){n.type='button';n.dataset.kbnJump=p.target;}n.dataset.kbnPill=p.id;strip.appendChild(n);}
    if(!p.api||!n)continue;fetch(p.api,{cache:'no-store'}).then(r=>r.ok?r.json():null).then(j=>{if(!j)return;n.textContent=p.label+': '+fmtVal(getPath(j,p.key||p.field||'state'));}).catch(()=>null);}};
  if(pills.length){pollPills();setInterval(pollPills,15000);}sync(false);
}boot();
})();
