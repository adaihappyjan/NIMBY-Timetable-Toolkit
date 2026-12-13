/* Independent drafts survive switching tools, never switching saves. */
(() => {
  'use strict';
  const esc = escapeHtml, run = window.runNetworkTool;
  const panel = id => $('[data-ws-panel="'+id+'"]');
  const file = () => $('#save-select').value.split(/[\\/]/).pop();
  const options = (items, selected) => items.map(([k,v]) =>
    `<option value="${esc(k)}" ${k===selected?'selected':''}>${esc(v)}</option>`).join('');
  function table(head, rows, markup=false) {
    return `<div class="ws-scroll"><table><thead><tr>${head.map(h=>'<th>'+esc(h)+'</th>').join('')}</tr></thead>
      <tbody>${rows.map(row=>'<tr>'+row.map(v=>'<td>'+(markup?v:esc(v))+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
  }
  function duplicates(groups) {
    const names=Object.entries(groups.name), codes=Object.entries(groups.code);
    return `<details><summary>重复全名 ${names.length} · 重复短代码 ${codes.length}</summary>`+
      table(['字段','重复值','列车 ID'],[...names.map(([n,k])=>['全名',n,k.join(' / ')]),
        ...codes.map(([n,k])=>['短代码',n,k.join(' / ')])])+'</details>';
  }
  const editors = {};
  function editor(op, fleet) {
    const el=panel(op), get=id=>el.querySelector('[data-m="'+id+'"]');
    let rev=0, data=null, root='', page=0, edits=new Map(), chosen=new Set();
    el.innerHTML=`<p>${fleet?'按列车对象 ID 匹配。车型显示资源编号，无整车编号时显示首节车辆资源编号。线路取自配车表。':
      '按已配车线路的停靠范围和车辆段关联推荐主管。修改仅替换当前分类树内的标签，保留其他标签。'}</p>
      <button data-m="load" data-icon="read">读取所选存档</button> <span data-m="info"></span>
      <div data-m="form" hidden>
        <div class="ws-fields">
          ${fleet?'':'<label>主分类树<select data-m="root"></select></label>'}
          <label>搜索<input data-m="search" type="search" placeholder="名称、系统、线路或 ID"></label>
          <label>显示<select data-m="filter"><option value="all">全部</option><option value="changed">已修改</option>
          ${fleet?'<option value="dupe">原有重名或重号</option>':
            '<option value="pending">尚无主管</option><option value="manual">多个候选或无推荐</option><option value="yard">车辆段</option>'}
          </select></label>
        </div>
        <div class="ws-tools"><button data-m="all">勾选全部筛选结果</button><button data-m="clear">清空勾选</button>
        <strong data-m="count"></strong></div>
        <div class="mg-batch">
        ${fleet?`<p>按列表顺序编号。 {n} 代表流水号，{name} 和 {code} 代表原值。留空保留原值。</p>
        <div class="ws-fields"><label>全名模板<input data-m="name" placeholder="SkyTrain {n}"></label>
        <label>短代码模板<input data-m="code" placeholder="EX {n}"></label>
        <label>起始编号<input type="number" min="0" data-m="first" value="1"></label>
        <label>补零位数<input type="number" min="1" max="10" data-m="digits" value="3"></label></div>`:
          '<label>指定主管<select data-m="target"></select></label>'}
        <div class="ws-tools"><button data-m="set">应用到勾选项</button>
        ${fleet?'':'<button data-m="auto">仅为无主管且推荐唯一的车站填入建议</button>'}
        <button data-m="undo">还原勾选项</button></div></div>
        <div data-m="list"></div>
        <div class="ws-tools"><button data-m="prev">上一页</button><span data-m="page"></span><button data-m="next">下一页</button>
          <button data-icon="preview" class="primary-button" data-m="preview">预览全部改动</button></div>
        <div data-m="previewBox" aria-live="polite"></div>
      </div>`;
    const invalidate=()=>{rev++; get('previewBox').replaceChildren();};
    const reset=()=>{
      invalidate();data=null;root='';page=0;edits.clear();chosen.clear();
      get('info').replaceChildren();get('form').hidden=true;get('list').replaceChildren();
      get('filter').value='all';get('search').value='';
    };
    const tag=k=>data.tags[k]?.path.join(' / ')||k;
    const within=ids=>ids.filter(k=>data.tags[k]?.root===root);
    const owners=r=>within(r.tags), suggestions=r=>within(r.candidates);
    const unique=r=>suggestions(r).length===1&&r.by_line.every(ids=>within(ids).length===1);
    const targets=()=>Object.entries(data.tags).filter(([,t])=>t.root===root&&t.leaf)
      .map(([k])=>[k,tag(k)]).sort((a,b)=>a[1].localeCompare(b[1]));
    function filtered(){
      const q=get('search').value.trim().toLowerCase(), filter=get('filter').value;
      return data.rows.filter(r=>{
        if(filter==='changed'&&!edits.has(r.id))return false;
        if(filter==='dupe'&&!data.dupes.has(r.id))return false;
        if(filter==='yard'&&!r.depot)return false;
        if(filter==='pending'&&(owners(r).length||edits.has(r.id)))return false;
        if(filter==='manual'&&unique(r))return false;
        return !q||[r.id,r.name,r.code,r.model,...r.lines,...(fleet?r.systems:[...r.candidates,...r.tags].map(tag))]
          .join(' ').toLowerCase().includes(q);
      });
    }
    function count(){
      get('count').textContent=`已选 ${chosen.size} · 已修改 ${edits.size}`;
      get('preview').disabled=!edits.size;
      get('set').disabled=get('undo').disabled=!chosen.size;
    }
    function render(){
      const rows=filtered(),pages=Math.max(1,Math.ceil(rows.length/30));
      page=Math.max(0,Math.min(page,pages-1));
      const labels=fleet?['列车 / 车型','系统 / 线路','新全名','新短代码']:['车站','服务线路','现有主管','推荐主管','新主管'];
      const choices=fleet?[]:targets();
      get('list').innerHTML=table(labels,rows.slice(page*30,page*30+30).map(r=>{
        const k=r.id, change=edits.get(k);
        const title=`<label class="mg-item"><input data-choose="${k}" type="checkbox" ${chosen.has(k)?'checked':''}>
          <b>${esc(r.name)}${change?' *':''}</b></label><small>${esc(k)}</small>`;
        if(fleet)return [title+`<small>${esc(r.code)} · ${r.cars} 节编组 · ${esc(r.model)}</small>`,
          esc(r.systems.join(' · '))+'<small>'+esc(r.lines.join(' / '))+'</small>',
          ...['name','code'].map(field=>`<input data-id="${k}" data-field="${field}" aria-label="${field} ${k}" value="${esc((change||r)[field])}">`)];
        return [title+(r.depot?'<small>车辆段</small>':''),esc(r.lines.join(' / ')||'—'),
          esc(owners(r).map(tag).join(' · ')||'—'),esc(suggestions(r).map(tag).join(' · ')||'—'),
          `<select data-id="${k}" aria-label="${k}">${options([['','保留原值'],...choices],change)}</select>`];
      }),true);
      get('page').textContent=`${page+1} / ${pages} · ${rows.length} 项`;
      get('prev').disabled=!page;get('next').disabled=page>=pages-1;count();
    }
    function set(r,value){
      if(fleet ? value.name===r.name&&value.code===r.code :
          !value||owners(r).length===1&&owners(r)[0]===value) edits.delete(r.id);
      else edits.set(r.id,value);
    }
    function changeRoot(){
      root=get('root').value;
      get('target').innerHTML=options([['','请选择'],...targets()]);
      chosen.clear();edits.clear();invalidate();page=0;render();
    }
    get('load').onclick=()=>{
      if(!file())return toast('请先选择存档。',true);
      if(edits.size&&!confirm('重新读取会清除改动，继续吗？'))return;
      reset();run(op,{revision:rev});
    };
    if(!fleet){
      get('root').onchange=()=>{
        if(edits.size&&!confirm('切换分类树会清除改动，继续吗？')){get('root').value=root;return;}
        changeRoot();
      };
      get('auto').onclick=()=>{
        invalidate();
        for(const r of filtered()){
          const ids=suggestions(r);
          if(!owners(r).length&&unique(r)&&!edits.has(r.id))set(r,ids[0]);
        }
        render();
      };
    }
    get('list').oninput=e=>{
      const t=e.target,k=t.dataset.id;
      if(t.dataset.choose){
        if(t.checked)chosen.add(t.dataset.choose);else chosen.delete(t.dataset.choose);
        count();return;
      }
      if(!k)return;
      invalidate();
      const r=data.index.get(k);
      if(fleet){
        const prior=edits.get(k)||r;
        set(r,{name:prior.name,code:prior.code,[t.dataset.field]:t.value});
      }else set(r,t.value);
      t.closest('tr').classList.toggle('mg-dirty',edits.has(k));count();
    };
    get('search').oninput=get('filter').onchange=()=>{page=0;render();};
    get('all').onclick=()=>{filtered().forEach(r=>chosen.add(r.id));render();};
    get('clear').onclick=()=>{chosen.clear();render();};
    get('prev').onclick=()=>{page--;render();};
    get('next').onclick=()=>{page++;render();};
    get('undo').onclick=()=>{invalidate();chosen.forEach(k=>edits.delete(k));render();};
    get('set').onclick=()=>{
      if(!fleet&&!get('target').value)return toast('请选择主管。',true);
      if(fleet&&['first','digits'].some(k=>!get(k).value||!get(k).checkValidity()||!Number.isSafeInteger(+get(k).value+chosen.size)))return toast('请核对编号。',true);
      invalidate();
      let i=0;
      for(const r of data.rows){
        if(!chosen.has(r.id))continue;
        if(!fleet){set(r,get('target').value);continue;}
        const n=String(+get('first').value+i++).padStart(+get('digits').value,'0');
        const make=k=>get(k).value.replace(/\{(n|name|code)\}/g,(_,v)=>v==='n'?n:r[v])||r[k];
        set(r,{name:make('name'),code:make('code')});
      }
      render();
    };
    get('preview').onclick=()=>{
      invalidate();run(op,{root,edits:Object.fromEntries(edits),source_fingerprint:data.source_fingerprint,revision:rev});
    };
    function result(r,p){
      if(p.revision!==rev)return;
      if(r.output_save){
        reset();get('info').textContent='已另存并回读 · '+r.output_save;return;
      }
      if(r.rows){
        data=r;
        data.index=new Map(r.rows.map(x=>[x.id,x]));
        get('info').textContent=file()+' · '+r.rows.length;
        if(fleet){
          data.dupes=new Set([...Object.values(r.duplicates.name),...Object.values(r.duplicates.code)].flat());
          get('info').insertAdjacentHTML('beforeend',duplicates(r.duplicates));render();
        }else{
          const roots=Object.keys(r.tags).filter(k=>r.tags[k].root===k);
          if(!roots.length){get('info').textContent='请先在标签树中建立分类。';return;}
          get('root').innerHTML=options(roots.map(k=>[k,tag(k)]));changeRoot();
        }
        get('form').hidden=false;return;
      }
      const box=get('previewBox');
      box.innerHTML=`<h3>改动预览 · ${r.changes.length}</h3>`+(fleet?duplicates(r.duplicates):'')+
        (r.blocked?'<p class="mg-alert">新增重名或重号，请调整后再预览。</p>':'')+
        (fleet?table(['ID','系统 / 线路','车型资源','原全名','原短代码','新全名','新短代码'],r.changes.map(x=>{
          const row=data.index.get(x.id);
          return [x.id,[row.systems.join(' · '),row.lines.join(' / ')].filter(Boolean).join(' — ')||'—',
            row.model,...x.before,...x.after];
        })):
          table(['ID','车站','原主管','新主管'],r.changes.map(x=>[x.id,x.name,within(x.before).map(tag).join(' / ')||'—',within(x.after).map(tag).join(' / ')])))+
        (r.blocked?'':'<button class="primary-button" data-icon="save">另存副本并回读</button>');
      window.ToolkitIcons?.mount(box);
      if(!r.blocked)box.querySelector('button').onclick=()=>{
        if(rev!==p.revision||!confirm(`将另存副本，共修改 ${r.changes.length} 项。继续吗？`))return;
        run(op,{...p,apply:true,preview_hash:r.preview_hash,output:outputPath(fleet?'Fleet':'StationTags')});
      };
      box.scrollIntoView({block:'nearest'});
    }
    editors[op]={result,reset};
  }
  editor('fleetNames',true);
  editor('stationOwners',false);
  const service=panel('serviceCheck');
  service.innerHTML=`<div class="ws-fields">
    <label>核对项目<select id="mg-mode"><option value="yards">车辆段进路</option>
    <option value="wait">回库前占台</option><option value="compare">游戏另存前后</option></select></label>
    <label>总览选中的原档<strong id="mg-file"></strong></label>
  </div>
  <div id="mg-yards"><p>按配车表找共用车辆段的线路，检查对称往返线路的客运区间与各库位双向通路。</p>
    <button data-icon="read" id="mg-load">列出车辆段</button>
    <div id="mg-yard-form" hidden><div class="ws-fields"><label>车辆段线路<select id="mg-yard"></select></label></div>
    <button id="mg-paths" data-icon="preview">核对进出库路径</button></div>
  </div>
  <div id="mg-wait" hidden><p>仅估算已配车、单次运行且能核对客运终点的准点回库指令。按指令列表的基础时间计算，不含配车偏移和实际延误。</p>
    <div class="ws-fields"><label>等待预警阈值（分钟）<input type="number" min="1" max="1440" value="60" id="mg-threshold"></label>
    <label>预计回库用时（分钟）<input type="number" min="1" max="240" value="15" id="mg-allowance"></label></div>
    <button id="mg-wait-run" data-icon="preview">预览回库调整</button>
  </div>
  <div id="mg-compare" hidden><p>请选择同一进度在游戏中重新保存的副本。按完整对象 ID 和停站顺序对照两份存档。</p>
    <div class="ws-fields"><label>游戏另存档<select id="mg-second"></select></label></div>
    <button id="mg-diff" data-icon="preview">比较逐站时间</button>
  </div>
  <div id="mg-report" aria-live="polite"></div>`;
  const out=$('#mg-report');
  let revision=0, yardMark='';
  function clearReport(){revision++;out.replaceChildren();}
  function otherSaves(){
    const save=$('#save-select'), second=$('#mg-second'), prior=second.value;
    second.innerHTML=options([['','请选择'],...[...save.options].filter(o=>o.value&&o.value!==save.value)
      .map(o=>[o.value,o.value.split(/[\\/]/).pop()])],prior);
    $('#mg-file').textContent=file()||'—';
    if(prior&&prior!==second.value)clearReport();
  }
  window.serviceOpen=otherSaves;
  $('#mg-mode').onchange=()=>{
    clearReport();otherSaves();
    for(const k of ['wait','compare','yards'])$('#mg-'+k).hidden=$('#mg-mode').value!==k;
  };
  service.oninput=clearReport;
  function check(mode,params={}){
    if(!file())return toast('请先选择存档。',true);
    clearReport();run('serviceCheck',{mode,revision,...params});
  }
  $('#mg-load').onclick=()=>check('yards');
  $('#mg-paths').onclick=()=>check('paths',{source_fingerprint:yardMark,yard:$('#mg-yard').value});
  $('#mg-wait-run').onclick=()=>check('wait',{threshold:+$('#mg-threshold').value,allowance:+$('#mg-allowance').value});
  $('#mg-diff').onclick=()=>$('#mg-second').value?check('compare',{second_save:$('#mg-second').value}):toast('请选择另一份游戏另存档。',true);
  const pad=n=>String(n).padStart(2,'0');
  const clock=n=>n==null?'—':(n<0?'−':'')+[Math.floor(Math.abs(n)/3600),Math.floor(Math.abs(n)/60)%60,Math.floor(Math.abs(n)%60)].map(pad).join(':')+(n%1?'.5':'');
  const days=['周一','周二','周三','周四','周五','周六','周日'];
  const week=n=>n==null?'—':days[Math.floor(n/86400)]+' '+clock(n%86400);
  const delta=n=>(n>0?'+':'')+n;
  function waitResult(r) {
    out.innerHTML=`<h3>长等待候选 ${r.warnings.length} / ${r.checked}</h3>
      <p>另有 ${r.deadlines} 次按到达期限执行，${r.skipped} 次条件不足。候选按一周内每次执行列出。</p>
      <p>建议时刻按预计到站加 ${r.allowance/60} 分钟，采用单次执行、不晚于到达。请结合实际进库时间在运营指令中核对。此处只预览。</p>`+
      (r.warnings.length?'<p>按所填用时送车回库，预计在客运到站后立即出发。实际占台还受进路和延误影响。横线表示建议期限无法提前。</p>'+
        table(['排班 / 指令','线路 / 终点','预计到站','原回库发车','预计等待变化','建议到达期限','车辆段'],
        r.warnings.map(w=>[w.schedule+' · '+w.group+' #'+w.order,w.line+' · '+w.station,week(w.arrival),week(w.current),
          clock(w.gap)+' → '+(w.suggested==null?'—':clock(0)),week(w.suggested),w.depot])):'');
  }
  function comparison(r) {
    const lines=[...r.lines].map(l=>({...l,different:l.changed||l.minimum_changed}))
      .sort((a,b)=>Number(!a.different)-Number(!b.different)||Math.abs(b.cycle[1]-b.cycle[0])-Math.abs(a.cycle[1]-a.cycle[0]));
    out.innerHTML=`<h3>时间变化 ${lines.filter(l=>l.different).length} / ${lines.length}</h3>
      <p>${esc(r.source_name)} → ${esc(r.second_name)}</p>
      <div class="ws-fields"><label>线路<select id="mg-line">${options(lines.map(l=>[l.id,(l.different?'Δ ':'')+l.name+' · '+l.id]))}</select></label></div>
      <div id="mg-times"></div>`;
    const reason={missing:'对象不匹配',sequence:'站序不同',timing:'闭环不完整'};
    if(r.skipped.length)out.insertAdjacentHTML('beforeend',`<details><summary>跳过 ${r.skipped.length} 条线路</summary>`+
      table(['ID','线路','原因'],r.skipped.map(([k,name,why])=>[k,name,reason[why]]))+'</details>');
    const select=$('#mg-line');
    select.oninput=e=>e.stopPropagation();
    select.onchange=()=>{
      const l=lines.find(x=>x.id===select.value);
      const format=pair=>clock(pair[0])+' → '+clock(pair[1])+' ('+delta(pair[1]-pair[0])+' s)';
      $('#mg-times').innerHTML=`<p>完整周期 <strong>${format(l.cycle)}</strong> · 最低周期 ${format(l.minimum)}<br>
        全圈余量 ${format(l.margin)} · ${l.changed} 处变化</p>
        <p>原档 → 另存档。首站区间含末站回首站。对称往返线路的折返站标注 ↩，其停时包含折返时间。</p>`+
        table(['站次','车站','到站','发车','停时（秒）','停时差','驶入区间（秒）','区间差','停时余量（秒）'],l.stops.map(s=>{
          const a=s.before,b=s.after;
          return [s.index,(s.terminal?'↩ ':'')+s.name,clock(a[0])+' → '+clock(b[0]),clock(a[1])+' → '+clock(b[1]),
            a[2]+' → '+b[2],delta(b[2]-a[2]),a[3]+' → '+b[3],delta(b[3]-a[3]),
            (a[4]??'—')+' → '+(b[4]??'—')];
        }));
    };
    select.onchange();
  }
  function pathResult(r){
    const total=r.positions*r.endpoints.length, connected=r.endpoints.reduce((n,e)=>n+e.reached,0);
    const refs=ids=>ids.map(i=>'#'+(i+1)).join(' ');
    const signal=id=>'#'+Number((BigInt(id)>>16n)&0xffffffffn)+' · '+id;
    const hazards=rows=>table(['信号','类型','轨道 ID','进库路径','出库路径'],rows.map(c=>[
      c.signals.map(signal).join(' / ')||'—',c.opposing?'双向共用':'交叉占用',c.opposing?c.track:c.track+' / '+c.other,refs(c.inbound),refs(c.outbound)]));
    const major=r.conflicts.filter(c=>c.signals.length), other=r.conflicts.filter(c=>!c.signals.length);
    out.innerHTML=`<h3>${esc(r.yard)} · ${r.positions} 个库位 · 配车 ${r.fleet}</h3>
      <h4>路径可达性</h4>
      <p>客运区间 ${r.legs-r.missing.length} / ${r.legs} · 库位与端点连接 ${connected} / ${total}</p>
      ${r.limited?'<p class="mg-alert">部分搜索达到上限，未找到的路径仍待确认。</p>':''}
      ${r.skipped.length?'<p>未核对 · '+r.skipped.map(esc).join(' / ')+'</p>':''}
      ${r.missing.length?table(['待确认线路','起点','终点'],r.missing.map(x=>[x.line,x.start,x.end])):''}
      <h4>进出库冲突候选 · 区内可停车信号 ${r.posts}</h4>
      <p>按已建轨道、道岔及已识别单向限制选取候选路径，检查库位附近 ${r.radius} 米内的对向共用和交叉范围。未模拟实时预约或同时到车，仍需游戏内试车。</p>
      ${major.length?'<p class="mg-alert">优先检查下列信号前的等待列车会不会挡住反向进路。可考虑分离进出口，把等待点移至冲突范围外。</p>'+hazards(major):''}
      <details open><summary>路径编号 · 终点与股道</summary>
      ${table(['路径','线路','客运端点','端点轨道','方向','可达库位','未确认库位'],r.endpoints.map((e,i)=>[
        '#'+(i+1),e.line,e.terminal,e.front,e.outbound?'出库':'进库',e.reached,e.missing.join(', ')||'—']))}</details>
      ${other.length?`<details><summary>其余共用或交叉区段 · ${other.length}</summary>${hazards(other)}</details>`:''}
      <button id="mg-dl" data-icon="deadlock">检查存档中的列车等待</button>`;
    $('#mg-dl').onclick=()=>window.openWorkspaceTool('deadlock');
    window.ToolkitIcons?.mount(out);
  }
  window.managementResult=(r,p)=>{
    if(editors[r.operation])return editors[r.operation].result(r,p);
    if(revision!==p.revision)return;
    if(r.mode==='yards'){
      yardMark=r.source_fingerprint;
      $('#mg-yard-form').hidden=!r.yards.length;
      $('#mg-yard').innerHTML=options(r.yards);
      if(!r.yards.length)out.textContent='未找到车辆段线路。';
    }
    if(r.mode==='paths')pathResult(r);
    if(r.mode==='wait')waitResult(r);
    if(r.mode==='compare')comparison(r);
  };
  window.resetManagement=()=>{
    Object.values(editors).forEach(e=>e.reset());
    clearReport();otherSaves();yardMark='';$('#mg-yard-form').hidden=true;
  };
  $('#save-select').addEventListener('change',window.resetManagement);
})();
