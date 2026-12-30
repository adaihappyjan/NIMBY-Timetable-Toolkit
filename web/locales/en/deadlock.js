/* Read-only signal diagnostics. Positions and conflicts come from the snapshot.
   The sample is deliberately separate and uses simplified drawing coordinates. */
(() => {
  'use strict';
  const esc = escapeHtml, out = $('#dl-content');
  const colors = ['#286bd4','#db468e','#159457','#dd7316','#8b51c4','#00868e','#bd452c'];
  const titles = {cycle:"Possible loop", queue:"Occupied ahead", unknown:"Unconfirmed"};
  let report = null, data, item, active, sample = true, shifted = false;
  let full = false;
  const post = s => s ? `#${s.slot}${s.name?' · '+esc(s.name):''}` : "Unconfirmed";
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
      labels.push(`<text x="900" y="52">10 track</text><text x="900" y="145">9 track</text><text x="900" y="238">8 track</text>
        <text x="742" y="218">UP inbound</text><text x="64" y="300">Exhibition GO</text>`);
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
    return `<div class="dl-plot"><svg viewBox="0 0 960 325" role="img" aria-label="Train positions, routes and conflicts">
      <g stroke="#c7d1d9" stroke-width="2" fill="none">${rails.join('')}</g>
      ${paths.join('')}${bodies.join('')}${rings.join('')}${labels.join('')}</svg>
      <div class="dl-key"><span>Train and direction</span><span>Route ahead</span><span>Conflict</span>
      <small>${sample?"Simplified example":"Rotated along the track, spacing exaggerated"}</small></div></div>`;
  }

  function inspect(id) {
    const v=data.trains[id], hits=v.hits, first=hits[0];
    const heading=first?`${name(id)} → ${name(first.target)}`:name(id);
    const hitText=hits.map(h=>`<li><button data-train="${esc(h.target)}">${name(h.target)} ↗</button>
      ${h.meters==null?"Occupies the crossing":`Estimated overlap ${h.meters} m`}
      ${sample?'':` · Approx. distance ahead ${h.distance} m · ${h.point.join(', ')}`}
      ${data.trains[h.target].moving?" · Moving":''}</li>`).join('');
    const notes=[];
    if(sample&&shifted&&id==='033')notes.push("Ending the route before the other train’s tail lets the blue train move first. This illustrates removing one dependency.");
    else if(!v.wait)notes.push("This train occupies the route ahead. Check whether it can move away. No signal wait was confirmed.");
    else if(!first)notes.push(v.ahead.length?"No overlapping train found. Check route reservations, signal rules and platform occupancy.":"Insufficient route data. Check the next section and signal direction in the game.");
    else if(first.meters==null)notes.push("Check the switches and crossing. The tail must clear the entire crossing when the train stops.");
    else if(first.meters<1)notes.push("Less than one metre of overlap. Curve length estimates may be imprecise. Zoom in to verify in the game.");
    else if((sample&&id==='033')||(!sample&&v.end?.kind===8&&v.end.track===first.track&&first.meters<40))
      notes.push(`Check the end of the route ${post(v.end)}. In a copy, try moving it short of the other train’s tail and check that a full train can stop clear of the switches.`);
    else notes.push("Check whether the leading train can leave. If queues recur, check signal spacing against the train length and review the platform assignment.");
    if(!sample&&v.wait&&!v.end&&v.ahead.length)notes.push("No confirmed route boundary. Dashes show a possible route.");
    if(v.wait?.special||v.end?.special)notes.push("This signal has extra settings. Check its conditions in the game.");
    if(!sample&&!v.body.length)notes.push("Could not reconstruct the complete train body.");
    return `<div class="dl-info" aria-live="polite"><div>
      <h3>${heading}</h3>
      <p>${v.wait?`Waiting at signals ${post(v.wait)} · Route end ${post(v.end)}`:v.moving?"Moving":"Stationary"}
      ${v.length?` · Length ${v.length} m`:''}</p>
      ${v.near?`<p>Nearest station ${esc(v.near.name)} · ${v.near.meters} m</p>`:''}
      ${hits.length?`<ul>${hitText}</ul>`:''}
      </div><div><h3>What to check</h3>${notes.map(t=>`<p>${t}</p>`).join('')}
      ${v.daily?.length?`<p>Daily signal stops for this train (minutes, including today so far)<br>${v.daily.map(([date,m])=>`${date} <b>${m}</b>`).join(' · ')}</p>`:''}</div></div>
      ${sample?'':`<details class="dl-more"><summary>Locations and track IDs</summary>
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
    const clue=loop?"Follow the arrows to trace the wait. If you return to the same train, inspect route ends and train tails first.":
      shifted?"The blue train’s route is clear. The loop is broken.":item.kind==='queue'?"Another train is ahead. This may be normal queuing.":"No clear blocker found. Check in the game.";
    panel.innerHTML=`<div class="dl-heading"><strong>${sample?"Example · Toronto Union Station":titles[item.kind]}</strong>
      <span>${clue}</span>
      ${sample?`<button id="dl-shift">${shifted?"Reset example":"Try moving signal 756"}</button>`:
        shown.some(k=>data.trains[k].hits.length&&data.trains[k].hits.every(h=>h.leg+2<data.trains[k].ahead.length))?
        `<button id="dl-full">${full?"Focus on conflicts":"Show full routes"}</button>`:''}</div>
      <div class="dl-trains">${buttons.join('')}${next?`<button class="dl-follow" data-train="${esc(next.target)}">Follow ${name(next.target)} →</button>`:''}</div>
      ${ids.length>shown.length?"<p>Showing only part of the selected train's surroundings.</p>":''}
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
    else $('#dl-report').innerHTML="<p>No matching records.</p>";
  }

  function pick(){
    full=false;
    item=data.cases[Number($('#dl-case').value)];
    show(item.ids[0]);
  }

  function load(value){
    data=value;full=false;
    $('#dl-demo').textContent=sample&&report?"Back to results":"View four-train example";
    $('#dl-demo').hidden=sample&&!report;
    const counts=Object.keys(titles).map(k=>[k,data.cases.filter(c=>c.kind===k).length]);
    const summary=sample?'':`<div class="dl-summary">${counts.map(([k,n])=>`<span>${titles[k]} <b>${n}</b></span>`).join('')}
      <span>Stopped at signals ${data.waiting}</span><span>Located ${data.located} / ${data.total}</span>
      <span>Unread records ${data.skipped} · Missing bodies ${data.incomplete}</span></div>`;
    out.innerHTML=`${summary}
      ${sample||!data.waiting?'':`<div class="dl-filters">
        <input id="dl-search" type="search" placeholder="Find train, nearby station or signal number" aria-label="Filter waits">
        <select id="dl-kind" aria-label="Issue type"><option value="">All types</option>
        ${counts.map(([k,n])=>`<option value="${k}">${titles[k]} (${n})</option>`).join('')}</select>
        <select id="dl-case" aria-label="Choose wait record"></select></div>`}
      <div id="dl-report"></div>
      <p class="dl-note">Inspect 1.20.4 / 1.20.5 saves in read-only mode. One snapshot can only suggest a cycle. Run the game for a few minutes, save again and check whether the same trains are still waiting for one another. Signal IDs come from the save.</p>`;
    if(sample){item=data.cases[0];show('033');}
    else if(data.waiting){
      $('#dl-search').oninput=filter;$('#dl-kind').onchange=filter;$('#dl-case').onchange=pick;
      filter();
    }else $('#dl-report').innerHTML="<p>No train identified at a path signal. If congestion persists, save again during the jam and recheck.</p>";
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
    $('#dl-source').textContent=$('#save-select').value.split(/[\\/]/).pop()||"Select a save first.";
  }
  function demo(){
    sample=true;shifted=false;load(example());
  }
  $('#dl-demo').onclick=()=>sample&&report?window.deadlockResult(report):demo();
  window.deadlockOpen=source;
  window.deadlockResult=r=>{report=r;sample=false;shifted=false;source();load(r);};
  window.deadlockReset=()=>{
    report=null;source();sample=false;shifted=false;item=null;data=null;
    $('#dl-demo').hidden=false;$('#dl-demo').textContent="View four-train example";
    out.innerHTML="<p>Check the selected save to see who is waiting for whom, or open the four-train example.</p>";
  };
  $('#save-select').addEventListener('change',window.deadlockReset);
  source();demo();
})();
