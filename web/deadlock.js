/* Read-only signal diagnostics. Positions and conflicts come from the snapshot.
   The sample is deliberately separate and uses simplified drawing coordinates. */
(() => {
  'use strict';
  const esc = escapeHtml, out = $('#dl-content');
  const colors = ['#286bd4','#db468e','#159457','#dd7316','#8b51c4','#00868e','#bd452c'];
  const titles = {cycle:'疑似循环', queue:'前方占用', unknown:'待核实'};
  let report = null, data, item, active, sample = true, shifted = false;
  let full = false;
  const post = s => s ? `#${s.slot}${s.name?' · '+esc(s.name):''}` : '未确认';
  const name = id => esc(data.trains[id].name);
  const color = i => colors[i % colors.length];

  function example() {
    const trains = {};
    function add(n, wait, body, ahead, hit, target, meters, end) {
      trains[n] = {name:'GO '+n, wait:{slot:wait}, body, ahead, end:end?{slot:end}:null,
        hits:hit?[{point:hit,target,meters}]:[]};
    }
    add('033',716,[[74,232],[243,232]],[[243,232],[328,139],[shifted?377:439,139]],
        shifted?null:[431,139],'022',9.5,756);
    add('022',4,[[424,139],[652,139]],[[652,139],[760,46],[869,46]],[706,93],'096',null);
    add('096',755,[[852,139],[759,139],[655,46],[561,46]],[[561,46],[437,46]],[465,46],'040',32.3);
    add('040',717,[[478,46],[331,46],[239,139],[169,139]],[[169,139],[40,294],[14,294]],[92,232],'033',null,727);
    return {trains,cases:[{kind:shifted?'queue':'cycle',ids:Object.keys(trains)}]};
  }

  // Align the long axis of the local throat, expanding tight parallel tracks.
  function aheadOf(v) {
    if(sample||full||!v.hits.length)return v.ahead;
    const last=v.hits.reduce((a,b)=>a.distance>b.distance?a:b);
    if(last.leg==null||last.leg+2>=v.ahead.length)return v.ahead;
    return [...v.ahead.slice(0,last.leg+1),last.point];
  }
  function project(ids) {
    if(sample)return p=>p;
    const lines=ids.flatMap(id=>[data.trains[id].body,aheadOf(data.trains[id])]);
    const points=lines.flat();
    if(!points.length)return ()=>[490,163];
    const [lng,lat]=points[0], scale=Math.cos(lat*Math.PI/180);
    const meters=([x,y])=>[(x-lng)*111320*scale,(y-lat)*111320];
    let xx=0,yy=0,xy=0;
    for(const line of lines)for(let i=1;i<line.length;i++){
      const [x,y]=meters(line[i]), [a,b]=meters(line[i-1]);
      xx+=(x-a)**2; yy+=(y-b)**2; xy+=(x-a)*(y-b);
    }
    const angle=Math.atan2(2*xy,xx-yy)/2, cs=Math.cos(angle), sn=Math.sin(angle);
    const rotate=p=>{const [x,y]=meters(p);return [x*cs+y*sn,x*sn-y*cs];};
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for(const p of points){
      const [x,y]=rotate(p);
      x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
    }
    const sx=Math.min(816/Math.max(1,x1-x0),235/Math.max(1,y1-y0));
    const sy=Math.min(235/Math.max(1,y1-y0),sx*18);
    return p=>{const [x,y]=rotate(p);return [480+(x-(x1+x0)/2)*sx,161+(y-(y1+y0)/2)*sy];};
  }

  function diagram(ids) {
    const xy=project(ids), rails=[], paths=[], bodies=[], rings=[], labels=[], boxes=[], dots=[];
    const points=p=>p.map(([x,y])=>`${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    const tag=(id,content)=>`<g data-train="${esc(id)}"><title>${name(id)}</title>${content}</g>`;
    const ring=(p,r,stroke,width)=>`<circle cx="${p[0]}" cy="${p[1]}" r="${r}" fill="none" stroke="${stroke}" stroke-width="${width}"/>`;
    if(sample) {
      rails.push('<path d="M14 232H869M14 139H869M331 46H869M496 139L586 232M328 139L243 232"/>');
      labels.push(`<text x="900" y="52">10 股</text><text x="900" y="145">9 股</text><text x="900" y="238">8 股</text>
        <text x="742" y="218">UP 进站</text><text x="64" y="300">Exhibition GO</text>`);
    }
    for(const [i,id] of ids.entries()){
      const v=data.trains[id], body=v.body.map(xy), ahead=aheadOf(v).map(xy);
      const c=color(i), sel=id===active;
      for(const line of [body,ahead]){
        if(line.length<2)continue;
        rails.push(`<polyline points="${points(line)}"/>`);
        for(let a=1;a<line.length;a++){
          const [x,y]=line[a-1], [u,w]=line[a], n=Math.ceil(Math.hypot(x-u,y-w)/10);
          for(let j=0;j<n;j++)dots.push([x+(u-x)*j/n,y+(w-y)*j/n]);
        }
      }
      if(ahead.length>1)paths.push(tag(id,`<polyline points="${points(ahead)}" stroke="${c}" stroke-width="${sel?4:3}" stroke-dasharray="7 6" fill="none"/>`));
      if(body.length>1){
        const tip=body.at(-1), prev=body.slice(0,-1).reverse().find(p=>Math.hypot(p[0]-tip[0],p[1]-tip[1])>2);
        const deg=prev?Math.atan2(tip[1]-prev[1],tip[0]-prev[0])*180/Math.PI:0;
        bodies.push(tag(id,`<polyline points="${points(body)}" stroke="${c}" stroke-width="${sel?13:10}" fill="none" stroke-linejoin="round"/>
          <path d="M5 0L-12 -10V10Z" fill="${c}" transform="translate(${tip}) rotate(${deg})"/>`));
      }
      for(const h of v.hits)if(ids.includes(h.target)){
        const at=xy(h.point);dots.push(at);
        rings.push(tag(id,(sel?ring(at,17,c,2):'')+ring(at,11,'#fff',6)+ring(at,11,'#172b3e',2.4)));
      }
    }
    // Put the selected name first and score candidate positions against paths.
    for(const id of [active,...ids.filter(k=>k!==active)]){
      const v=data.trains[id], body=v.body.map(xy);
      if(!body.length&&!v.ahead.length)continue;
      const title=Array.from(v.name).slice(0,18).join('')+(v.name.length>18?'…':'')+
        (sample||!v.wait?'':' · #'+v.wait.slot);
      const w=Array.from(title).reduce((n,c)=>n+(c.charCodeAt(0)>255?17:10),10);
      const pos=body.length?body.at(-1):xy(v.ahead[0]);
      const anchors=[pos];
      for(let j=body.length-1;j>0;j--)anchors.push(body[j].map((x,i)=>(x+body[j-1][i])/2));
      let best=Infinity, box;
      for(const [j,[u,vv]] of anchors.slice(0,12).entries())for(const dy of [-25,26,-47,48])for(const dx of [0,-w/2,w/2]){
        const x=Math.max(w/2+5,Math.min(955-w/2,u+dx)),y=vv+dy;
        if(y<13||y>310)continue;
        const score=boxes.filter(([p,q,z])=>Math.abs(x-p)<(w+z)/2+4&&Math.abs(y-q)<23).length*500
          +dots.filter(([p,q])=>Math.abs(x-p)<w/2+4&&Math.abs(y-q)<17).length*25+j*3+Math.abs(dx)/6+Math.abs(dy);
        if(score<best){best=score;box=[x,y,w];}
      }
      if(!box)continue;
      boxes.push(box);
      labels.push(tag(id,`<text x="${box[0]}" y="${box[1]+6}" text-anchor="middle" class="${id===active?'dl-active':''}">${esc(title)}</text>`));
    }
    if(!sample){
      const v=data.trains[active];
      const terminal=v.end&&aheadOf(v).at(-1)===v.ahead.at(-1)&&v.ahead.at(-1);
      if(terminal){
        const [x,y]=xy(terminal), side=y>234?-1:1;
        const tx=Math.max(44,Math.min(916,x)), ty=y+side*48;
        if(!boxes.some(([u,w,width])=>Math.abs(u-tx)<width/2+39&&Math.abs(w-ty)<23)){
          labels.push(`<path d="M${x} ${y+side*13}v${side*16}" stroke="#172b3e" stroke-width="2"/>
            ${ring([x,y+side*29],4,'#172b3e',2)}
            <text x="${tx}" y="${ty+6}" text-anchor="middle">#${v.end.slot}</text>`);
        }
      }
    }else{
      const x=shifted?377:439;
      labels.push(`<path d="M${x} 153v17" stroke="#172b3e" stroke-width="2"/>${ring([x,170],4,'#172b3e',2)}
        <text x="${x-15}" y="195">756</text><text x="213" y="212">716</text>`);
    }
    return `<div class="dl-plot"><svg viewBox="0 0 960 325" role="img" aria-label="车身、待走进路及受阻点">
      <g stroke="#c7d1d9" stroke-width="2" fill="none">${rails.join('')}</g>
      ${paths.join('')}${bodies.join('')}${rings.join('')}${labels.join('')}</svg>
      <div class="dl-key"><span>车身与方向</span><span>待走进路</span><span>受阻点</span>
      <small>${sample?'简化示例':'按轨道方向旋转，间距已放大'}</small></div></div>`;
  }

  function inspect(id) {
    const v=data.trains[id], hits=v.hits, first=hits[0];
    const heading=first?`${name(id)} → ${name(first.target)}`:name(id);
    const hitText=hits.map(h=>`<li><button data-train="${esc(h.target)}">${name(h.target)} ↗</button>
      ${h.meters==null?'占用交叉区':`同轨重叠约 ${h.meters} m`}
      ${sample?'':` · 前方约 ${h.distance} m · ${h.point.join(', ')}`}
      ${data.trains[h.target].moving?' · 行驶中':''}</li>`).join('');
    const notes=[];
    if(sample&&shifted&&id==='033')notes.push('把进路终点移到前车车尾之前，蓝车可以先行。示例只演示解除一条等待关系。');
    else if(!v.wait)notes.push('这列车占用了其他列车的前方进路。未确认它正在等信号，先查看它能否正常驶离。');
    else if(!first)notes.push(v.ahead.length?'未找到重叠车身。请核对进路预留、信号条件和站台占用。':'进路资料不足，请在游戏内核对下一段线路与信号方向。');
    else if(first.meters==null)notes.push('检查受阻点的道岔和交叉区。确认前车停车后，车尾能完全离开交叉区。');
    else if(first.meters<1)notes.push('重叠不足一米，可能来自曲线长度估算偏差。请在游戏内放大复核。');
    else if((sample&&id==='033')||(!sample&&v.end?.kind===8&&v.end.track===first.track&&first.meters<40))
      notes.push(`检查进路终点 ${post(v.end)}。在副本里试着把它移到前车车尾之前，确保整列车停下时不压道岔。`);
    else notes.push('查看前车能否出清这段轨道。若反复拥堵，检查信号间距能否容纳整列车，再核对站台分配。');
    if(!sample&&v.wait&&!v.end&&v.ahead.length)notes.push('未确认下一处进路边界，虚线仅表示推测路径。');
    if(v.wait?.special||v.end?.special)notes.push('信号有附加设置，请在游戏中核对通行条件。');
    if(!sample&&!v.body.length)notes.push('无法还原这列车的完整车身。');
    return `<div class="dl-info" aria-live="polite"><div>
      <h3>${heading}</h3>
      <p>${v.wait?`等待信号 ${post(v.wait)} · 进路终点 ${post(v.end)}`:v.moving?'行驶中':'停车中'}
      ${v.length?` · 车长 ${v.length} m`:''}</p>
      ${v.near?`<p>最近车站 ${esc(v.near.name)} · ${v.near.meters} m</p>`:''}
      ${hits.length?`<ul>${hitText}</ul>`:''}
      </div><div><h3>建议检查</h3>${notes.map(t=>`<p>${t}</p>`).join('')}
      ${v.daily?.length?`<p>全车每日等信号合计（分钟，含未结束的当日）<br>${v.daily.map(([date,m])=>`${date} <b>${m}</b>`).join(' · ')}</p>`:''}</div></div>
      ${sample?'':`<details class="dl-more"><summary>定位信息与轨道编号</summary>
        <p>${name(id)} · ${esc(id)} · ${(v.point||[]).join(', ')}</p>
        <p>${[v.wait,v.end].filter(Boolean).map(s=>`${post(s)} · ${esc(s.id)} · ${esc(s.track)}`).join('<br>')}</p>
        ${hits.map(h=>`<p>${esc(h.track)} → ${esc(h.target_track)} · ${name(h.target)} · ${esc(h.target)}</p>`).join('')}
        </details>`}`;
  }

  function show(id) {
    active=id;
    const ids=[...new Set([...item.ids,...item.ids.flatMap(k=>data.trains[k].hits.map(h=>h.target)),id,
      ...data.trains[id].hits.map(h=>h.target)])];
    // Limit dense diagrams to the selected train and its immediate neighbors.
    const shown=ids.length>12?[...new Set([id,...data.trains[id].hits.map(h=>h.target),...ids])].slice(0,12):ids;
    const buttons=shown.map((k,i)=>`<button data-train="${esc(k)}" style="--train:${color(i)}" aria-pressed="${k===active}">${name(k)}</button>`);
    const panel=$('#dl-report');
    const loop=item.kind==='cycle';
    const next=data.trains[active].hits.find(h=>item.ids.includes(h.target))||data.trains[active].hits[0];
    const clue=loop?'沿箭头查看谁在等谁。绕回原车时，优先核对进路末端和车尾。':
      shifted?'蓝车前方已无重叠，等待链断开。':item.kind==='queue'?'前方有车占用，可能是正常排队。':'未找到明确阻车，仍需在游戏里确认。';
    panel.innerHTML=`<div class="dl-heading"><strong>${sample?'示例 · Toronto Union Station':titles[item.kind]}</strong>
      <span>${clue}</span>
      ${sample?`<button id="dl-shift">${shifted?'还原示例':'试移信号 756'}</button>`:
        shown.some(k=>data.trains[k].hits.length&&data.trains[k].hits.every(h=>h.leg+2<data.trains[k].ahead.length))?
        `<button id="dl-full">${full?'聚焦受阻区':'显示完整进路'}</button>`:''}</div>
      <div class="dl-trains">${buttons.join('')}${next?`<button class="dl-follow" data-train="${esc(next.target)}">跟到 ${name(next.target)} →</button>`:''}</div>
      ${ids.length>shown.length?'<p>仅绘制所选列车附近的部分关系。</p>':''}
      ${diagram(shown)}${inspect(active)}`;
    if(sample)$('#dl-shift').onclick=()=>{shifted=!shifted;load(example());$('#dl-shift').focus({preventScroll:true});};
    if($('#dl-full'))$('#dl-full').onclick=()=>{full=!full;show(active);$('#dl-full').focus({preventScroll:true});};
  }

  function filter() {
    const query=$('#dl-search').value.trim().toLowerCase();
    const kind=$('#dl-kind').value, options=[];
    data.cases.forEach((c,i)=>{
      if(kind&&kind!==c.kind)return;
      const rows=c.ids.map(k=>data.trains[k]);
      if(query&&!rows.some(v=>[v.name,v.near?.name,v.wait?.slot,v.end?.slot,v.wait?.name,v.end?.name,
        ...v.hits.map(h=>data.trains[h.target].name)].some(n=>String(n??'').toLowerCase().includes(query))))return;
      const near=[...new Set(rows.map(v=>v.near?.name).filter(Boolean))];
      options.push(new Option([titles[c.kind],rows.map(v=>v.name).join(' / '),near.join(' / ')].filter(Boolean).join(' · '),i));
    });
    $('#dl-case').replaceChildren(...options);
    $('#dl-case').disabled=!options.length;
    if(options.length)pick();
    else $('#dl-report').innerHTML='<p>没有符合条件的记录。</p>';
  }

  function pick(){
    full=false;
    item=data.cases[Number($('#dl-case').value)];
    show(item.ids[0]);
  }

  function load(value){
    data=value;full=false;
    $('#dl-demo').textContent=sample&&report?'返回存档结果':'查看四车示例';
    $('#dl-demo').hidden=sample&&!report;
    const counts=Object.keys(titles).map(k=>[k,data.cases.filter(c=>c.kind===k).length]);
    const summary=sample?'':`<div class="dl-summary">${counts.map(([k,n])=>`<span>${titles[k]} <b>${n}</b></span>`).join('')}
      <span>信号前停车 ${data.waiting}</span><span>已定位 ${data.located} / ${data.total}</span>
      <span>未解析记录 ${data.skipped} · 车身缺失 ${data.incomplete}</span></div>`;
    out.innerHTML=`${summary}
      ${sample||!data.waiting?'':`<div class="dl-filters">
        <input id="dl-search" type="search" placeholder="搜索车名、附近车站或信号编号" aria-label="筛选等待记录">
        <select id="dl-kind" aria-label="问题类型"><option value="">全部类型</option>
        ${counts.map(([k,n])=>`<option value="${k}">${titles[k]} (${n})</option>`).join('')}</select>
        <select id="dl-case" aria-label="选择等待记录"></select></div>`}
      <div id="dl-report"></div>
      <p class="dl-note">只读检查 1.20.4 / 1.20.5 存档。单次快照只能提示疑似循环。请让游戏运行几分钟后另存，再比对同一组列车是否仍相互等待。信号编号取自存档内部。</p>`;
    if(sample){item=data.cases[0];show('033');}
    else if(data.waiting){
      $('#dl-search').oninput=filter;$('#dl-kind').onchange=filter;$('#dl-case').onchange=pick;
      filter();
    }else $('#dl-report').innerHTML='<p>没有识别到停在路径信号前的列车。若仍有拥堵，请在堵车时另存后重查。</p>';
  }

  out.addEventListener('click',e=>{
    const button=e.target.closest('[data-train]');
    if(!button||!item)return;
    const k=button.dataset.train;
    const owner=data.cases.find(c=>c.ids.includes(k));
    if(owner&&owner!==item&&!sample){
      full=false;item=owner;
      if(![...$('#dl-case').options].some(o=>+o.value===data.cases.indexOf(item))){
        $('#dl-kind').value=$('#dl-search').value='';filter();
      }
      $('#dl-case').value=data.cases.indexOf(owner);
      item=owner;
    }
    show(k);
    const selected=out.querySelector('.dl-trains [aria-pressed=true]');
    if(selected&&e.detail===0)selected.focus({preventScroll:true});
  });
  function source(){
    $('#dl-source').textContent=$('#save-select').value.split(/[\\/]/).pop()||'请先选择存档。';
  }
  function demo(){
    sample=true;shifted=false;load(example());
  }
  $('#dl-demo').onclick=()=>sample&&report?window.deadlockResult(report):demo();
  window.deadlockOpen=source;
  window.deadlockResult=r=>{report=r;sample=false;shifted=false;source();load(r);};
  window.deadlockReset=()=>{
    report=null;source();sample=false;shifted=false;item=null;data=null;
    $('#dl-demo').hidden=false;$('#dl-demo').textContent='查看四车示例';
    out.innerHTML='<p>点击排查所选存档，查看列车在等谁。也可以先打开四车示例。</p>';
  };
  $('#save-select').addEventListener('change',window.deadlockReset);
  source();demo();
})();
