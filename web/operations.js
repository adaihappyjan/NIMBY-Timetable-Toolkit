/* Read-only export statistics and reversible, preview-first extensions. */
(() => {
  'use strict';
  const esc=escapeHtml;
  const dep=$('[data-ws-panel="departures"]'), ext=$('[data-ws-panel="extendLine"]');
  dep.innerHTML=`<h3>车站客运发车 · 一周</h3>
    <p>使用总览选中的游戏时刻表 JSON，按下一停站区分方向。仅统计已配车班次，排除单站回库和单站片段。</p>
    <button id="dp-load" data-icon="read">读取时刻表导出</button>
    <span id="dp-file"></span>
    <div hidden id="dp-controls">
      <div class="ws-fields"><label>车站<select id="dp-station"></select></label>
      <label>排班<select id="dp-schedule"></select></label>
      <label>方向 · 下一站<select id="dp-direction"></select></label>
      <label>时区<select id="dp-zone"><option value="local">按各排班时区</option><option>UTC</option></select></label>
      <label>运营日开始小时<input id="dp-start" type="number" min="0" max="23" value="4"></label></div>
      <button class="primary-button" data-icon="preview" id="dp-go">统计发车</button>
    </div><div id="dp-output"></div>`;
  ext.innerHTML=`<h3>延伸往返线路</h3>
    <p>适用于独立、站序对称、按线路周期连续重复的排班。仅列出可逐字节验证的模板和已建站台。股道按存档序号显示，括号内为轨道 ID。</p>
    <button id="ex-load" data-icon="read">读取可延伸线路</button>
    <div hidden id="ex-controls">
      <div class="ws-fields"><label>原线路<select id="ex-line"></select></label>
      <label>原终点 · 返程站台<select id="ex-back"></select></label>
      <label>新中途站最低停时（秒）<input type="number" id="ex-dwell" min="1" max="86400" value="120"></label>
      <label>新终点最低停时（秒）<input type="number" id="ex-turn" min="1" max="86400" value="600"></label></div>
      <p>从原终点起按去程顺序添加车站。最后一站原股折返，其余站自动镜像返程。原终点的去程站台保留。</p>
      <div id="ex-stops"></div>
      <div class="ws-tools"><button id="ex-add" data-icon="add">追加一站</button>
      <button id="ex-preview" class="primary-button" data-icon="preview">检查延伸方案</button></div>
    </div><div id="ex-output"></div>`;
  const fill=(id,items,prior='')=>{
    const el=$(id);
    el.replaceChildren(...items.map(([key,name])=>new Option(name,key)));
    if(items.some(([k])=>k===prior))el.value=prior;
  };
  const table=(titles,rows)=>`<div class="ws-scroll"><table><thead><tr>${titles.map(t=>`<th>${esc(t)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row=>`<tr>${row.map(x=>`<td>${esc(String(x))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const clock=(n,day=false)=>n==null?'—':(day&&n>=86400?'+1 ':'')+
    [(day?Math.floor(n/3600)%24:Math.floor(n/3600)),Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,'0')).join(':');
  const all=[['','全部']];
  let mark='',catalog=null,revision=0,dpRev=0;
  function clearDep(){
    dpRev++;mark='';$('#dp-controls').hidden=true;$('#dp-file').textContent='';$('#dp-output').replaceChildren();
  }
  $('#export-select').addEventListener('change',clearDep);
  $('#dp-load').onclick=()=>{
    const file=$('#export-select').value;
    if(!file)return toast('请先选择时刻表导出。',true);
    clearDep();
    window.runNetworkTool('departures',{export:file,version:dpRev});
  };
  $('#dp-controls').onchange=e=>{
    dpRev++;$('#dp-output').replaceChildren();
    if(e.target.id==='dp-station')fill('#dp-schedule',all);
    if(['dp-station','dp-schedule'].includes(e.target.id))fill('#dp-direction',all);
    if(e.target.id!=='dp-start')$('#dp-go').click();
  };
  $('#dp-go').onclick=()=>window.runNetworkTool('departures',{
    version:dpRev,export:$('#export-select').value,export_fingerprint:mark,station:$('#dp-station').value,
    schedule:$('#dp-schedule').value,direction:$('#dp-direction').value,utc:$('#dp-zone').value==='UTC',
    day_start:Number($('#dp-start').value)});
  function counts(r,p){
    if(p.version!==dpRev||p.export!==$('#export-select').value)return;
    if(r.stations){
      mark=r.export_fingerprint;
      $('#dp-file').textContent=p.export.split(/[\\/]/).pop();
      $('#dp-controls').hidden=false;
      fill('#dp-station',r.stations.map(([k,v])=>[k,`${v} · ${k}`]));
      fill('#dp-schedule',all);fill('#dp-direction',all);return;
    }
    fill('#dp-schedule',[...all,...Object.entries(r.schedules).map(([k,v])=>[k,`${v.name} (UTC${v.offset>=0?'+':''}${v.offset/3600})`])],p.schedule);
    fill('#dp-direction',[...all,...Object.entries(r.directions).map(([k,v])=>[k,`${v.name} · ${v.count}`])],p.direction);
    const days=['周一','周二','周三','周四','周五','周六','周日'];
    $('#dp-output').innerHTML=`<h3>${r.total} 班 / 7 天</h3>
      <p>${p.utc?'UTC':r.offsets.map(s=>'UTC'+(s>=0?'+':'')+(s/3600)).join(' / ')} · +1 表示次日。班距计入后一班所在小时，首班不计算。</p>
      ${r.excluded.invalid?`<p>已排除记录不完整的运行片段 · ${r.excluded.invalid}</p>`:''}
      ${table(['运营日','班次','首班','末班'],r.days.map((d,i)=>[days[i],d.count,clock(d.first,true),clock(d.last,true)]))}
      ${r.days.map((d,i)=>d.count?`<details ${i===0?'open':''}><summary>${days[i]} · 分时班距</summary>
      ${table(['小时','班次','最短','平均','最长'],d.hours.map(h=>[clock(h.hour*3600,true),h.count,clock(h.minimum),clock(h.average),clock(h.maximum)]))}</details>`:'').join('')}`;
  }
  const line=()=>catalog.lines.find(l=>l.id===$('#ex-line').value);
  const tracks=(sid,exclude)=>catalog.stations[sid]?.tracks.filter(x=>x.id!==exclude).map(t=>
    [t.id,`#${t.number} · ${t.length} m (${t.id})`])||[];
  const stale=()=>{revision++;$('#ex-output').replaceChildren();};
  const rows=()=>Array.from($('#ex-stops').children);
  function mirror(){
    const stops=rows();
    stops.forEach((row,i)=>{
      const [station,out,back]=row.querySelectorAll('select');
      const options=tracks(station.value);
      const reset=(el,list)=>{const prior=el.value;el.replaceChildren(...list.map(([k,v])=>new Option(v,k)));if(list.some(([k])=>k===prior))el.value=prior;};
      reset(out,options);reset(back,tracks(station.value,out.value));
      back.disabled=i===stops.length-1;
      if(back.disabled)back.replaceChildren(new Option('原股折返',out.value));
      row.querySelector('strong').textContent=String(i+1);
    });
    stale();
  }
  function add(){
    if(rows().length>=40)return;
    const row=document.createElement('div');row.className='ws-fields';
    row.innerHTML=`<label><span>延伸站 <strong></strong></span><select></select></label><label>去程股道<select></select></label>
      <label>返程股道<select></select></label><button data-icon="delete">移除</button>`;
    const station=row.querySelector('select');
    station.add(new Option('选择车站',''));
    Object.entries(catalog.stations).filter(([id])=>!line().stations.includes(id))
      .sort((a,b)=>a[1].name.localeCompare(b[1].name)).forEach(([k,v])=>station.add(new Option(v.name+' · '+k,k)));
    row.querySelector('button').onclick=()=>{row.remove();mirror();};
    row.onchange=mirror;$('#ex-stops').append(row);mirror();
  }
  function reset(){
    catalog=null;stale();$('#ex-controls').hidden=true;$('#ex-stops').replaceChildren();
  }
  window.resetOperations=()=>{reset();clearDep();};
  $('#save-select').addEventListener('change',reset);
  $('#ex-load').onclick=()=>{
    if(!$('#save-select').value)return toast('请先选择存档。',true);
    reset();window.runNetworkTool('extendLine',{version:revision});
  };
  $('#ex-add').onclick=add;
  $('#ex-line').onchange=()=>{
    const l=line();
    fill('#ex-back',tracks(l.terminal,l.front));
    $('#ex-stops').replaceChildren();add();
  };
  $('#ex-controls').addEventListener('input',stale);
  $('#ex-preview').onclick=()=>{
    const stops=rows().map(row=>{
      const [station,out,back]=Array.from(row.querySelectorAll('select'),e=>e.value);
      return {station,out,back};
    });
    if(!$('#ex-back').value||!stops.length||stops.some(s=>!s.station||!s.out||!s.back))return toast('请补全去返程股道。',true);
    stale();
    window.runNetworkTool('extendLine',{version:revision,source_fingerprint:catalog.source_fingerprint,
      line:line().id,extension_stops:stops,old_return:$('#ex-back').value,dwell:Number($('#ex-dwell').value),turn:Number($('#ex-turn').value)});
  };
  window.networkResult=(r,p)=>{
    if(r.operation==='departures')return counts(r,p);
    if(p.version!==revision)return;
    const root=$('#ex-output');
    if(r.lines){
      catalog=r;
      if(!r.lines.length){root.textContent='当前存档没有通过结构校验的独立往返模板。';return;}
      $('#ex-controls').hidden=false;
      fill('#ex-line',r.lines.map(l=>[l.id,l.name+' → '+r.stations[l.terminal].name]));
      $('#ex-line').onchange();return;
    }
    if(r.output_save){root.textContent=r.output_save;return;}
    root.innerHTML=`<h3>${esc(r.line)} · ${r.before} → ${r.after} 站次</h3>
      <p>闭环周期 ${clock(r.old_cycle)} → ${clock(r.cycle)} · 配车 ${r.fleet} · 预计每周发车 ${r.old_trips} → ${r.trips}</p>
      <p>估算最低周期 ${clock(r.minimum)} · 余量 ${clock(r.cycle-r.minimum)} · 每车每周 ${r.loops} 圈 · 每站分摊约 ${r.padding} 秒</p>
      <p>末站发车 ${clock(r.last_departure)} · 回首站 ${clock(r.closing)} · 已回读 ${r.selectors} 个停站选择器</p>
      ${r.reversals.length?`<p>原终点仍需换向 · ${r.reversals.join(' / ')}</p>`:''}
      <p class="ws-notice">运行时间按距离和原线限速估算。游戏重算可能跨过周循环阈值，请在副本核对班次和停时。</p>
      ${r.risk?'<strong>周期余量不足或只剩每周一圈，请优先复核。</strong>':''}
      ${table(['到站','站台序号','长度','区间','估算运行','道岔连接'],r.legs.map(x=>[x.name,'#'+x.platform.number,x.platform.length+' m',(x.distance/1000).toFixed(2)+' km',clock(x.seconds),x.switches]))}
      ${r.short.length?`<p>停靠范围 ${r.train_length} m，超出以下站台长度</p><p>${r.short.map(esc).join(' · ')}</p>
        <label><input type="checkbox" id="ex-short">已了解车尾可能占用站外轨道，将在游戏内检查。</label>`:''}
      <button class="primary-button" id="ex-write" data-icon="save">生成新的测试存档</button>`;
    $('#ex-write').onclick=()=>{
      if(r.short.length&&!$('#ex-short').checked)return toast('请先核对停靠长度。',true);
      if(p.version===revision)window.runNetworkTool('extendLine',{...p,apply:true,allow_short:!!$('#ex-short')?.checked,preview_hash:r.preview_hash,output:outputPath('Extension')});
    };
  };
})();
