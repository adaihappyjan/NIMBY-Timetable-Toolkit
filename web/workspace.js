/* Line-centric workspace. All heavy work remains in the background process. */
(() => {
  'use strict';
  const esc = escapeHtml;
  const W = {catalog:null, selected:new Set(), preview:null, revision:0, results:{}, draft:null, undo:[], redo:[], restoring:false};
  const send = (path, value) => api(path, {method:'POST', body:JSON.stringify(value)});
  const clone = value => JSON.parse(JSON.stringify(value));
  const clock = value => {
    if(value == null) return '未知';
    const n=Math.floor(value), day=Math.floor(n/86400), sec=((n%86400)+86400)%86400;
    return `${day?`第${day+1}天 `:''}${String(Math.floor(sec/3600)).padStart(2,'0')}:${String(Math.floor(sec%3600/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}${value%1===.5?'.5':''}`;
  };
  const parseTime = id => {
    const text=$(id).value.trim(); if(!text)return null;
    if(!/^\d{1,2}:\d{2}(:\d{2})?$/.test(text))throw new Error('时间请填 HH:MM 或 HH:MM:SS');
    const [h,m,s=0]=text.split(':').map(Number); if(h*3600+m*60+s>172800||m>59||s>59)throw new Error('时间范围无效'); return h*3600+m*60+s;
  };
  const table = (headers,rows) => `<div class="ws-scroll"><table><thead><tr>${headers.map(x=>`<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(x=>`<td>${esc(x??'未知')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const section=document.createElement('section'); section.id='view-workspace'; section.className='view';
  section.innerHTML=`
    <div class="ws-intro"><div><h2>先选线路，再处理问题</h2><p>读取已保存文件，不控制游戏。不覆盖原存档。</p></div><button class="primary-button" id="ws-load" data-icon="read">读取所选存档</button></div>
    <p id="ws-source">在“总览与体检”选择存档，再点击“读取所选存档”。此步骤不需要游戏时刻表导出。</p>
    <div id="ws-status" class="ws-notice" role="status" aria-live="polite">等待读取</div>
    <div class="ws-tools"><input id="ws-search" type="search" placeholder="搜索线路、时刻表、车辆名称或 ID…" aria-label="搜索运营对象"><label><input type="checkbox" id="ws-templates">显示线路模板</label><button id="ws-select-visible" data-icon="select">勾选筛选结果</button><button id="ws-select-none" data-icon="none">清空勾选</button><span id="ws-count">已选 0 张表</span></div>
    <div id="ws-catalog" class="ws-catalog"><p>尚未读取。</p></div>
    <div class="ws-tabs" role="tablist">${[['batch','批量配置'],['audit','接续与车库'],['corridor','共线协调'],['demand','乘客与需求管理'],['accounting','运营排行'],['departures','车站发车'],['extendLine','延伸线路'],['deadlock','死锁排查'],['serviceCheck','运营核对'],['stationOwners','车站归属'],['fleetNames','车队命名'],['diagnostic','诊断助手'],['tasks','任务与验收']].map(([id,name],i)=>`<button role="tab" aria-selected="${i===0}" data-ws-tab="${id}">${name}</button>`).join('')}</div>
    <article class="ws-panel" data-ws-panel="batch">
      <h3>批量预设 · 先预览，再写入</h3><p>只改勾选表中的指定字段。留空即保留原值；车库循环可固定为一次。</p>
      <div class="ws-fields"><label>运营日<select id="ws-days"><option value="">保持原样</option><option value="127">每天</option><option value="31">周一至周五</option><option value="15">周一至周四</option><option value="96">周六、周日</option><option value="custom">自行勾选</option></select></label>
      <label>首条客运指令时间<input id="ws-start" placeholder="05:30"></label><label>回库指令时间<input id="ws-depot-time" placeholder="00:30"></label><label>客运逐车偏移（秒）<input id="ws-interval" type="number" min="0.5" step="0.5" placeholder="保留原值"></label></div>
      <div id="ws-weekdays" hidden>${['一','二','三','四','五','六','日'].map((d,i)=>`<label><input type="checkbox" data-ws-day="${1<<i}">周${d}</label>`).join('')}</div>
      <p class="ws-notice">运营日决定指令何时开始，不会自动结束已有无限循环。若要周末停运，还需安排最后一个运营日之后的回库 / 结束接续，并检查游戏七天图。</p>
      <details id="ws-depot-list"><summary>确认车库线路 <span id="ws-depot-count"></span></summary>
        <input type="search" id="ws-depot-filter" placeholder="搜索单站线路或 ID" aria-label="筛选车库候选">
        <div id="ws-depots" class="ws-depots"></div></details>
      <p class="ws-muted">逐车偏移并非整段线路最终班距。下方选项只适用于当前存档和本次预览。</p>
      <details><summary>高峰 / 平峰分段预设（可选）</summary><p>每个边界创建一条 Max 客运指令，分配独立偏移组，保留已有回库指令。只支持当前恰好一条客运指令的表。不会自动验证列车能否维持目标班距。</p><label><input id="ws-periods-enabled" type="checkbox">使用分时段，替代上方首班与逐车偏移输入</label><div class="ws-fields">${[['05:30','900'],['07:00','420'],['09:30','900'],['15:30','420'],['18:00','900']].map(([t,n],i)=>`<label>第 ${i+1} 段开始<input id="ws-period-time-${i}" value="${t}" aria-label="第 ${i+1} 段开始"><input id="ws-period-offset-${i}" type="number" min="0.5" step="0.5" value="${n}" aria-label="第 ${i+1} 段逐车偏移秒数"><small>第二框为逐车偏移秒数；清空开始时间则跳过</small></label>`).join('')}</div></details>
      <div class="ws-tools">
        <label><input id="ws-once" type="checkbox">所选车库指令只执行一次</label>
        <label><input id="ws-stacked" type="checkbox">同步子指令运营日</label>
        <label><input id="ws-whole" type="checkbox">按整表调整共享偏移</label>
        <label><input id="ws-split" type="checkbox">客运与车库共组时，将客运移到空闲组</label>
        <label><input id="ws-skip" type="checkbox">跳过不适用的列表并显示原因</label>
      </div>
      <p class="ws-muted">整表模式要求勾选该表所有非空列表。单站及未知线路的偏移始终保留。</p>
      <div id="ws-eligible" role="status"></div>
      <div class="ws-tools"><button id="ws-autoselect" data-icon="check">只选可修改项</button><button id="ws-family" data-icon="select">补选同表列表</button><button id="ws-preview" data-icon="preview" class="primary-button">预览勾选修改</button><button id="ws-apply" data-icon="write" disabled>写入一个新存档</button><button id="ws-open-editor" data-icon="orders">打开所选表完整编排器</button></div><div id="ws-batch-result"></div>
    </article>
    <article class="ws-panel" data-ws-panel="audit" hidden><h3>七天接续与车库计划</h3><p>核对当前所选导出后检查一周，包括周日至周一。需要检查容量时，勾选下方单站车库并填写车位数。留空可只查接续。</p>
      <div id="ws-capacities" class="ws-fields"></div><div class="ws-tools"><button id="ws-pair" data-icon="search">寻找兼容导出</button><button id="ws-audit" data-icon="audit" class="primary-button">检查全车队七天计划</button></div><div id="ws-pairs"></div>
      <section id="ws-week" hidden><div class="ws-tools"><label>列车<select id="ws-train"></select></label>
      <button id="ws-load-week" data-icon="history">查看七天时间轴</button></div>
      <div id="ws-week-body"></div></section>
      <div id="ws-audit-result"></div></article>
    <article class="ws-panel" data-ws-panel="corridor" hidden><h3>共线入口协调器</h3><p>选择两条线路，再确认同方向相邻两站。相位基于共线入口；支线运行时间以秒填写。</p>
      <div class="ws-fields"><label>支线 A<select id="ws-line-a"></select></label><label>支线 B<select id="ws-line-b"></select></label><label>共同入口区间<select id="ws-segment"></select></label><label>A 始发至入口秒数<input id="ws-travel-a" type="number" value="0" min="0"></label><label>B 始发至入口秒数<input id="ws-travel-b" type="number" value="0" min="0"></label></div>
      <div class="ws-fields"><label>时段开始<input id="ws-window-start" value="07:00"></label><label>时段结束<input id="ws-window-end" value="09:30"></label><label>A 班距秒数<input id="ws-headway-a" type="number" value="420" min="10"></label><label>B 班距秒数<input id="ws-headway-b" type="number" value="840" min="10"></label><label>B 错开秒数<input id="ws-phase-b" type="number" value="210" min="0"></label></div>
      <div class="ws-tools"><button id="ws-add-window" data-icon="add">加入时段</button><button id="ws-clear-windows" data-icon="cleanup">清空时段</button><button id="ws-corridor" data-icon="corridor" class="primary-button">计算合流序列</button><button id="ws-download-corridor" data-icon="import" disabled>导出序列 CSV</button></div><div id="ws-windows"></div><div id="ws-corridor-result"></div></article>
    <article class="ws-panel" data-ws-panel="demand" hidden>
      <h3>乘客与需求管理</h3>
      <p>读取存档后可调整乘客分类、寻路偏好和需求曲线，核对后另存副本。也可单独编辑游戏导出的曲线 TSV。</p>
      <div class="ws-tools"><button class="secondary-button" id="dc-save" data-icon="read">读取乘客与需求</button><button class="secondary-button" id="dc-load" data-icon="read">读取需求曲线 TSV</button><input id="dc-file" type="file" accept=".tsv" hidden><span id="dc-name"></span></div>
      <div id="dc-source" class="ws-fields" hidden><label>存档需求曲线<select id="dc-curve"></select></label></div>
      <div id="dc-controls" hidden>
        <div id="dc-pax" hidden></div>
        <h3>需求曲线</h3>
        <div id="dc-examples" class="ws-tools"><button id="dc-morning" data-icon="up">试算工作日 07–09 时增加 20%</button><button id="dc-midday" data-icon="down">试算工作日 10–16 时减少 20%</button><small>仅预览出发需求权重，最高 100%，不直接设置客流人数。</small></div>
        <div class="ws-fields">
          <label>调整对象<select id="dc-field"><option value="origin">出发需求</option><option value="destination">目的地吸引力</option><option value="distance">距离权重</option></select></label>
          <label id="dc-days">星期<select id="dc-day"><option value="all">每天</option><option value="work">周一至周五</option><option value="weekend">周末</option></select></label>
          <label><span id="dc-from-label"></span><select id="dc-from"></select></label>
          <label><span id="dc-to-label"></span><select id="dc-to"></select></label>
          <label>计算方式<select id="dc-mode"><option value="scale">乘以倍率</option><option value="set">设为固定值</option></select></label>
          <label><span id="dc-label"></span><input id="dc-value" type="number" min="0" max="10" step="any" value="1.2"></label>
        </div>
        <p>时段不含结束时间。通勤比例决定有多少乘客返程，返程间隔按分钟设置。实际乘车人次还受票价、路径和运力影响。</p>
        <div class="ws-tools"><button id="dc-apply" data-icon="add" class="secondary-button">加入本次调整</button><button id="dc-undo" data-icon="undo">撤销一步</button><button id="dc-reset" data-icon="restore">还原曲线</button><button id="dc-export" data-icon="export" class="primary-button">导出已应用的曲线 TSV</button></div>
        <p id="dc-state" role="status"></p><div id="dc-chart"></div>
        <details><summary>逐项对照</summary><div class="ws-scroll" id="dc-table"></div></details>
        <p id="dc-guide"></p>
        <div class="ws-tools" id="dc-copy" hidden><button id="dc-preview" data-icon="preview">核对存档改动</button><button class="primary-button" id="dc-write" data-icon="write" disabled>写入新副本</button></div>
        <div class="ws-scroll" id="dc-changes" hidden></div>
      </div>
      <p id="dc-status" role="alert"></p>
    </article>
    <article class="ws-panel" data-ws-panel="departures" hidden></article>
    <article class="ws-panel mg" data-ws-panel="stationOwners" hidden></article>
    <article class="ws-panel mg" data-ws-panel="fleetNames" hidden></article>
    <article class="ws-panel mg" data-ws-panel="serviceCheck" hidden></article>
    <article class="ws-panel" data-ws-panel="extendLine" hidden></article>
    <article class="ws-panel" data-ws-panel="deadlock" hidden>
      <div class="dl-toolbar">
        <button id="dl-read" data-icon="read" class="primary-button">排查所选存档</button>
        <button id="dl-demo">查看四车示例</button>
        <span id="dl-source"></span>
      </div>
      <div id="dl-content"></div>
    </article>
    <article class="ws-panel" data-ws-panel="accounting" hidden><h3>实际运营问题排行</h3><p>建议按公司全网或车站查看新增乘客。换乘会重复计算上车人次。最新周期可能尚未结束。</p><p>使用游戏导出的会计统计表（Accounting TSV），不是时刻表 JSON。先在游戏会计/统计界面执行统计数据导出，将 TSV 放入当前存档目录，再刷新列表。若游戏未提供该导出或没有统计数据，可跳过此项，不影响其他工具；这里显示历史统计，不是实时监控。</p>
      <div class="ws-fields"><label>会计导出<select id="ws-account-file"></select></label><label>对象<select id="ws-kind"><option value="line">线路</option><option value="company">公司全网</option><option value="station">车站</option><option value="train">列车</option></select></label><label>周期<select id="ws-period"><option value="daily">每日</option><option value="weekly">每周</option><option value="monthly">每月</option></select></label><label>日期 / 时间戳<select id="ws-account-stamp"><option value="">最新周期</option></select></label><label>指标<select id="ws-metric"><option value="trains_signal_stop_time">信号等待累计</option><option value="trains_late_arrival_time">到达晚点累计</option><option value="pax_new">新增乘客</option><option value="pax_spawned">生成乘客</option><option value="pax_boarded">上车人次</option><option value="pax_reached_transfer">到达换乘站人次</option><option value="pax_reached_destination">到达目的地人次</option><option value="pax_waited_too_long">候车超时人数</option><option value="pax_lost">流失乘客</option><option value="train_departed_full">满载发车次数</option><option value="full_departure_ratio">满载发车比例</option></select></label></div>
      <button id="ws-account-refresh" data-icon="refresh">刷新统计文件列表</button><button id="ws-accounting" data-icon="accounting" class="primary-button">读取并排行</button><div id="ws-accounting-result"></div></article>
    <article class="ws-panel" data-ws-panel="diagnostic" hidden><h3>只读诊断模组 · 预览版</h3><p>不改变调度、占用检查或列车位置。仅对游戏内勾选扩展的列车采集状态，最多每 60 模拟秒输出一次，稳定状态每 5 分钟一次。1.19.10 已有零编译错误及部分状态运行记录；你的具体路网仍需单独验收。</p>
      <ol><li>点击安装，将模组放入当前存档目录的 mods 子目录。</li><li>游戏内启用 private mod，并在需检查的列车上启用 Toolkit read-only diagnostic。</li><li>本次会话手动开启脚本日志。短时运行后关闭日志，将文本粘贴到下方。</li></ol>
      <div class="ws-tools"><button id="ws-diag-status" data-icon="diagnostic">检查文件安装状态</button><button id="ws-diag-install" data-icon="import">安装只读诊断模组</button></div><p id="ws-diag-state">安装状态未读取；游戏内启用状态无法从文件存在与否推断。</p>
      <details><summary>安装工具箱生成的规则 / 车辆包</summary><p>先在“脚本规则”或“车辆工坊”生成包，再刷新列表。仅允许安装带本工具生成凭证且未被改动的包，不覆盖同名模组。</p><select id="ws-mod-package" aria-label="生成的模组包"></select><button id="ws-mod-refresh" data-icon="refresh">刷新生成包</button><button id="ws-mod-install" data-icon="import">安装选中包</button></details>
      <label>日志内容<textarea id="ws-log" rows="6" placeholder="粘贴包含 NIMBY_DIAG| 的日志，最多 500 KB"></textarea></label><button id="ws-log-parse" data-icon="diagnostic">解读日志</button><div id="ws-log-result"></div></article>
    <article class="ws-panel" data-ws-panel="tasks" hidden><h3>任务中心与分步验收</h3>
      ${feedbackControls()}
      <p>存档写入串行保护；兼容导出检查最多使用两个进程，并对大存档降低并行数。写入期间不能强制取消。</p><button id="ws-tasks-refresh" data-icon="refresh">刷新任务历史</button><div id="ws-tasks"></div><div id="ws-acceptance"></div></article>`;
  $('main').append(section);
  const filters=$('#ws-search').parentElement;
  const stage=document.createElement('article');stage.id='ws-stage';stage.className='ws-notice';stage.hidden=true;filters.before(stage);
  section.querySelector('.ws-intro').before(section.querySelector('.ws-tabs'));
  Object.assign(W,{accountingRevision:0,corridorRevision:0,auditRevision:0});
  function resetRanking(){W.accountingRevision++;delete W.results.accounting;$('#ws-accounting-result').textContent=$('#ws-account-file').value?'请按当前条件重新计算。':'请先导出会计统计 TSV 并刷新列表。';}
  function resetCorridor(){W.corridorRevision++;delete W.results.corridor;$('#ws-download-corridor').disabled=true;$('#ws-corridor-result').replaceChildren();}
  const exportHelp='<p>需要对应存档的游戏时刻表导出 JSON。<button data-jump="exports">查看导出步骤</button></p>';
  const status = (message,error=false) => {$('#ws-status').textContent=message; $('#ws-status').classList.toggle('error',error);};
  let readinessTimer, checkRevision=0;
  window.queueReadiness=()=>{
    const panel=$('#ready-panel'), save=$('#save-select').value, version=++checkRevision;
    clearTimeout(readinessTimer);
    state.readiness=null;
    panel.hidden=!save;
    if(!save)return;
    panel.textContent='正在只读检查存档格式、轨道和排班…';
    readinessTimer=setTimeout(async()=>{
      try{
        const r=await api('/api/readiness',{method:'POST',body:JSON.stringify({save}),timeoutMs:120000});
        if(version!==checkRevision||state.sourceChanged||save!==$('#save-select').value)return;
        state.readiness=r;
        $('#ls-version').textContent=r.game_version.save_release||'—';
        const t=r.timetable, v=r.game_version;
        const ok=v.safe_to_write;
        panel.innerHTML=`<strong>${esc(v.save_release||'未知')} · ${ok?'格式支持副本写入':'仅限只读'}</strong>
          <div class="ws-tools">
          <button data-go="workspace" ${!t.count?'disabled':''}>线路工作台 · ${t.count||0} 个列表</button>
          <button data-go="autotrack" ${!ok||r.track.error?'disabled':''}>自动铺轨 · ${r.track.count||0} 节点</button>
          <button data-go="linestyle">${v.save_release==='1.19.10'?'游戏标签库':'给线路换图标'}</button>
          <button data-go="refresh">重新检查</button></div>
          <p>图标 · ${r.icons?`${r.icons.paired} / ${r.icons.count} 条通过配对`:esc(r.icon_check?.error || '未确认')}　标签库 · ${r.tags?`${r.tags.count} 个 · ${r.tags.writable?'可新增':'只读'}`:'未确认'}</p>
          <p>时刻表 · ${t.error?'未读出':ok&&!t.issues.length?'可预览修改':'需逐项检查'}　轨道 · ${r.track.error?'未读出':ok?'可预览蓝图':'只读'}　写入前仍会校验所选对象。</p>
          <small>${t.error?esc(t.error):`堆积 ${t.stacked} · 共享 ${t.shared} · 异常 ${t.issues.length} ${esc(t.issues.slice(0,8).join(' / '))}`}
            ${r.track.error?esc(r.track.error):` · 蓝图节点 ${r.track.planned}${r.track.mod_types?` · ${r.track.mod_types} 种模组轨道`:''}${r.track.free_slots?` · 已保留轨道空槽 ${r.track.free_slots}`:''}`}</small>
          <p>${esc(v.note)}</p>`;
      }catch(e){if(version===checkRevision)panel.textContent=e.message;}
    },450);
  };
  $('#ready-panel').onclick=e=>{
    const view=e.target.closest('[data-go]')?.dataset.go;if(!view)return;
    if(view==='refresh')return window.queueReadiness();
    document.querySelector(`[data-view="${view}"]`)?.click();
  };
  $('#save-select').addEventListener('change',window.queueReadiness);
  if(state.bootstrapReady)window.queueReadiness();
  function run(operation,payload={}) {
    if(state.taskActive) {toast('已有后台任务，请等它完成。',true);return;}
    status('正在后台处理，界面可以继续查看…');
    const save = $('#save-select').value;
    return startTask('workspace',{operation,save,...payload},{revision:W.revision,save,payload:clone(payload),accountingRevision:W.accountingRevision,corridorRevision:W.corridorRevision,auditRevision:W.auditRevision});
  }
  function requireCatalog(){if(!W.catalog||W.catalog.save!==$('#save-select').value)throw new Error('存档已切换或尚未读取，请先读取所选存档。');}
  const guard = fn => async () => {try{await fn();}catch(e){status(e.message,true);toast(e.message,true);}};
  function orderRows(group){
    return group.entries.flatMap((entry,i)=>[{entry,location:String(i+1)},...(entry.stacked_entries||[]).map((child,j)=>({entry:child,location:`${i+1} ↳ ${j+1}`}))]);
  }
  const describeOrder=({entry:e,location})=>`${location} · ${clock(e.time_seconds)} ${e.line_name||e.line_id}`;
  function filtered(){const term=$('#ws-search').value.trim().toLowerCase();return (W.catalog?.groups||[]).filter(g=>($('#ws-templates').checked||g.kind==='timetable')&&JSON.stringify([g.schedule_name,g.group_name,opruleKey(g),orderRows(g).map(({entry:e})=>[e.line_name,e.line_id,e.order_id]),g.trains]).toLowerCase().includes(term));}
  function renderCatalog(){
    eligibility();
    $('#ws-count').textContent=`已选 ${W.selected.size} / 100 个指令列表`;
    $('#ws-catalog').innerHTML=filtered().map(g=>`<label class="ws-card"><input type="checkbox" data-ws-group="${esc(opruleKey(g))}" ${W.selected.has(opruleKey(g))?'checked':''} ${g.kind==='template'||!g.editable?'disabled':''}><div><strong>${esc(g.schedule_name+(g.order_list_count>1?' · '+g.group_name+' #'+g.order_list_id_raw:''))}</strong><small>${g.kind==='template'?'线路模板':!g.editable?esc(g.readonly_reason||'空列表只读'):g.order_list_count>1?'独立运营表 · 全表共享车辆':'独立运营表'} · ${g.trains.length} 列车 · ${orderRows(g).length} 条指令</small><span>${esc(orderRows(g).map(describeOrder).join(' → '))}</span><details><summary>车辆与对象 ID</summary>${esc(g.schedule_id)}<p>${esc(g.trains.map(t=>t.name).join('、')||'没有分配车辆')}</p></details></div></label>`).join('')||'<p>没有匹配结果。试试线路名的一部分，或显示线路模板。</p>';
  }
  let projectTimer;
  function saveProject(){clearTimeout(projectTimer); const key=W.catalog?.save;if(!key)return;projectTimer=setTimeout(()=>{
    if(W.catalog?.save!==key)return;
    const fields={};$$('#view-workspace input[id],#view-workspace select[id]').forEach(e=>{if(e.closest('[data-ws-panel="batch"],[data-ws-panel="corridor"]')||e=== $('#ws-search')||e=== $('#ws-templates'))fields[e.id]=e.type==='checkbox'?e.checked:e.value;});
    send('/api/workspace/state',{key:`workspace:${key}`,patch:{fields,selected:[...W.selected],windows:W.windows||[],depots:depotValues(),weekdays:$$('[data-ws-day]:checked').map(e=>e.dataset.wsDay)}}).catch(e=>status(`草稿保存失败：${e.message}`,true));
  },400);}
  async function restoreProject(){const source=W.catalog,key=source.save;const {value}=await send('/api/workspace/state',{key:`workspace:${key}`});if(source!==W.catalog)return;
    W.selected=new Set((value.selected||[]).slice(0,100).filter(id=>W.catalog.groups.some(g=>opruleKey(g)===id&&g.editable&&g.kind==='timetable')));W.windows=value.windows||[];
    for(const [id,val] of Object.entries(value.fields||{})){const e=document.getElementById(id);if(['ws-once','ws-whole','ws-split','ws-stacked','ws-skip'].includes(id))continue;if(e&&(e.closest('[data-ws-panel="batch"],[data-ws-panel="corridor"]')||e=== $('#ws-search')||e=== $('#ws-templates'))){if(e.type==='checkbox')e.checked=!!val;else e.value=val;}}
    for(const [id,cap] of Object.entries(value.depots||{})){const check=$$('[data-ws-depot]').find(e=>e.dataset.wsDepot===id);if(check)check.checked=true;const field=$$('[data-ws-capacity]').find(e=>e.dataset.wsCapacity===id);if(field)field.value=cap;}
    $$('[data-ws-day]').forEach(e=>e.checked=(value.weekdays||[]).includes(e.dataset.wsDay));
    showCapacities();updateSegments();renderWindows();renderCatalog();$('#ws-weekdays').hidden=$('#ws-days').value!=='custom';if(value.last_output)acceptance(value.last_output);
  }
  window.discardServicePlan=()=>{W.pending=null;stage.hidden=true;stage.replaceChildren();};
  function offerPlan(){
    const p=W.pending;
    if(!p||p!==TTD.plan||!W.catalog)return;
    const catalog=W.catalog;
    if(catalog.fingerprint!==state.lineTimetable?.fingerprint){
      window.discardServicePlan();return status('存档内容已变化，请重新读取线路并试算。',true);
    }
    const owners=new Set(catalog.groups.filter(g=>g.kind==='template'&&g.schedule_id===p.template).map(g=>g.owner_line_id).filter(Boolean));
    const line=[...owners][0];
    const stops=new Map(catalog.lines.map(l=>[l.id,l.stop_count]));
    const matches=catalog.groups.filter(g=>owners.size===1&&g.kind==='timetable'&&g.editable&&g.order_list_count<=1&&
      g.entries.filter(e=>e.line_id===line).length===1&&stops.get(line)>1&&
      g.entries.some(e=>stops.get(e.line_id)===1)&&
      g.entries.every(e=>!e.stacked_entries?.length&&(e.line_id===line||stops.get(e.line_id)===1)));
    const periods=[];
    for(const d of p.deps){
      const interval=d.peak?p.peakH:p.offH;
      if(interval!==periods.at(-1)?.interval)periods.push({start:d.t,interval});
    }
    let reason='';
    if(!matches.length)reason='未找到对应的独立表。需要一条客运指令、已有单站回库候选且无堆积。可在运营指令编辑器里手动配置。';
    else if(periods.length>5||periods.some(v=>v.start>172800||!Number.isInteger(v.start)||!Number.isInteger(v.interval*2)))reason='当前预设最多五段，起点须为整秒且不超过 48 小时，偏移须为半秒的整数倍。请调整试算参数。';
    stage.hidden=$('[data-ws-panel="batch"]').hidden;
    stage.innerHTML='<strong>'+esc(p.line)+' · '+periods.length+' 段 · 理论用车 '+p.fleet+'</strong>'+
      (reason?'<p>'+esc(reason)+'</p><button data-jump="orders">编辑运营指令</button>':
      '<p>按每段实际首班带入开始时间，将目标间隔作为逐车偏移。保留原运营日、回库时间和车辆，末班、停站与返程不自动写入。请在游戏中复核实际间隔。</p>'+
      '<select id="ws-stage-target"><option value="">选择对应运营表</option>'+matches.map((g,i)=>`<option value="${i}">${esc(g.schedule_name)} · ${g.trains.length} 辆 · 缺 ${Math.max(0,p.fleet-g.trains.length)} 辆</option>`).join('')+'</select> <button id="ws-stage-use" data-icon="check">填入预设并复核</button>')+
      ' <button id="ws-stage-cancel" data-icon="close">取消带入</button>';
    $('#ws-stage-cancel').onclick=window.discardServicePlan;
    if(reason)return;
    $('#ws-stage-use').onclick=guard(()=>{
      requireCatalog();
      if(W.catalog!==catalog||W.pending!==TTD.plan||TTD.plan!==p)throw Error('请重新读取并试算。');
      const g=matches[$('#ws-stage-target').value];
      if(!g)throw Error('请选择目标运营表。');
      if(!confirm('将替换当前批量配置草稿，确认后还需要核对车库并预览。'))return;
      W.selected=new Set([opruleKey(g)]);
      for(const id of ['days','start','interval','depot-time','search'])$('#ws-'+id).value='';
      for(const id of ['once','whole','split','stacked','skip'])$('#ws-'+id).checked=false;
      $('#ws-weekdays').hidden=true;
      $('#ws-periods-enabled').checked=true;$('#ws-periods-enabled').closest('details').open=true;
      for(let i=0;i<5;i++){
        const item=periods[i];$('#ws-period-time-'+i).value=item?opruleFormatTime(item.start):'';
        $('#ws-period-offset-'+i).value=item?.interval||'';
      }
      const candidates=g.entries.filter(e=>stops.get(e.line_id)===1);
      $$('[data-ws-depot]').forEach(e=>e.checked=false);
      $('#ws-depot-filter').value=candidates.length===1?candidates[0].line_id:'';
      $('#ws-depot-list').open=true;
      resetWeek();invalidate();showCapacities();renderCatalog();saveProject();
      window.discardServicePlan();
      status('已带入 '+g.schedule_name+' · 请确认回库候选 '+candidates.map(e=>e.line_name||e.line_id).join('、')+'，再预览修改。');
      $('#ws-depot-list').scrollIntoView({block:'center'});
    });
  }
  $('#ttd-transfer').onclick=()=>{
    if(!TTD.plan||state.taskActive)return toast('请在任务完成后重新试算。',true);
    W.pending=TTD.plan;switchView('workspace','batch');
    if(W.catalog)offerPlan();
    window.scrollTo(0,0);
  };
  function depotValues(){
    const fields=new Map($$('[data-ws-capacity]').map(f=>[f.dataset.wsCapacity,Number(f.value||0)]));
    return Object.fromEntries($$('[data-ws-depot]:checked').map(e=>[e.dataset.wsDepot,fields.get(e.dataset.wsDepot)||0]));
  }
  function filterDepots(){
    const search=$('#ws-depot-filter').value.trim().toLowerCase();
    for(const el of $$('[data-ws-depot]')){
      el.parentNode.hidden=!`${el.parentNode.textContent} ${el.dataset.wsDepot}`.toLowerCase().includes(search);
    }
  }
  function showCapacities(){
    const selected=new Set(Object.keys(depotValues()));
    for(const field of $$('[data-ws-capacity]'))field.parentNode.hidden=!selected.has(field.dataset.wsCapacity);
    for(const check of $$('[data-confirm-depot]'))check.checked=selected.has(check.dataset.confirmDepot);
    $('#ws-capacities').hidden=!$$('[data-ws-depot]').length;
    $('#ws-depot-count').textContent=`(${selected.size} / ${$$('[data-ws-depot]').length})`;
    filterDepots();
  }
  function batchRequest(){
    requireCatalog();
    const day=$('#ws-days').value;
    const periods=$('#ws-periods-enabled').checked?[0,1,2,3,4]
      .filter(i=>$(`#ws-period-time-${i}`).value.trim())
      .map(i=>({start:parseTime(`#ws-period-time-${i}`),interval:+$(`#ws-period-offset-${i}`).value})):null;
    if(periods){
      if(!periods.length)throw new Error('请至少填写一个时段的开始时间');
      if(periods.some((p,i)=>i&&p.start<=periods[i-1].start))throw new Error('时段边界必须递增且不能重复（次日时间使用 24:00–48:00）');
    }
    const interval=periods||!$('#ws-interval').value?null:+$('#ws-interval').value;
    if([interval,...(periods||[]).map(p=>p.interval)].some(v=>v!=null&&!(v>=.5&&v<=86400&&Number.isInteger(v*2))))
      throw new Error('逐车偏移须在 0.5–86400 秒之间，精确到 0.5 秒');
    return {fingerprint:W.catalog.fingerprint,selected:[...W.selected],skip_ineligible:$('#ws-skip').checked,preset:{
      depot_once:$('#ws-once').checked,include_stacked:$('#ws-stacked').checked,
      whole_schedule:$('#ws-whole').checked,split_offsets:$('#ws-split').checked,
      days_mask:day==='custom'?$$('[data-ws-day]:checked').reduce((n,e)=>n+Number(e.dataset.wsDay),0):day?+day:null,
      service_start:periods?null:parseTime('#ws-start'),depot_time:parseTime('#ws-depot-time'),
      interval,depot_ids:Object.keys(depotValues()),periods}};
  }
  function eligibility(){
    const box=$('#ws-eligible');
    if(!W.catalog){box.textContent='';return [];}
    try{
      const opt=batchRequest().preset, depots=new Set(opt.depot_ids);
      const stops=new Map(W.catalog.lines.map(l=>[l.id,l.stop_count]));
      const families=new Map(), reasons=new Map();
      const eligible=W.catalog.groups.filter(g=>g.editable&&g.kind==='timetable');
      for(const g of eligible){
        if(!families.has(g.schedule_id))families.set(g.schedule_id,[]);
        families.get(g.schedule_id).push(g);
      }
      const service=e=>!depots.has(e.line_id)&&stops.get(e.line_id)>1;
      const allowed=[];
      for(const family of families.values()){
        const rows=family.flatMap(g=>orderRows(g).map(r=>r.entry));
        const used=new Set(rows.map(e=>e.offset_group_index));
        const protectedGroups=new Set(rows.filter(e=>!service(e)).map(e=>e.offset_group_index));
        const conflicts=new Set(rows.filter(e=>service(e)&&protectedGroups.has(e.offset_group_index)).map(e=>e.offset_group_index));
        const familyReasons=new Map();
        for(const g of family){
          const entries=orderRows(g).map(r=>r.entry);
          const n=entries.filter(service).length, d=entries.filter(e=>depots.has(e.line_id)).length;
          const stacked=entries.length>g.entries.length;
          let reason='';
          if(opt.periods&&(g.order_list_count>1||stacked||n!==1||!d||opt.periods.length>10-protectedGroups.size||entries.length+opt.periods.length-1>128))reason='不符合分时段条件';
          else if(opt.days_mask===0)reason='请勾选至少一个运营日';
          else if(opt.days_mask&&stacked&&!opt.include_stacked)reason='未确认子指令';
          else if(!opt.periods&&opt.service_start!=null&&n!==1)reason='客运指令不唯一';
          else if(opt.depot_time!=null&&d!==1)reason='回库指令不唯一';
          else if(!opt.periods&&opt.interval!=null){
            if(!n)reason='没有可识别的客运指令';
            else if(g.order_list_count>1&&!opt.whole_schedule)reason='未确认整表';
            else if(conflicts.size&&!opt.split_offsets)reason='客运与车库共组';
            else if(conflicts.size>10-used.size)reason='没有足够的空闲偏移组';
          }else if(!opt.periods&&!(d&&opt.depot_once)&&!opt.days_mask&&opt.service_start==null&&opt.depot_time==null)reason='未指定修改项';
          if(reason)familyReasons.set(g,reason);
        }
        for(const g of family){
          const reason=familyReasons.get(g)||(opt.interval!=null&&familyReasons.size?'同表其他列表受限':'');
          if(reason)reasons.set(g,reason);else allowed.push(g);
        }
      }
      const visible=new Set(filtered()), list=allowed.filter(g=>visible.has(g));
      const blocked=[...reasons].filter(([g])=>visible.has(g)||W.selected.has(opruleKey(g)));
      const incomplete=opt.interval!=null&&[...families.values()].filter(f=>f.some(g=>W.selected.has(opruleKey(g)))&&f.some(g=>!W.selected.has(opruleKey(g)))).length;
      box.innerHTML=`<details><summary>已选 ${W.selected.size} / 100 · 筛选范围内可改 ${list.length} · 受限 ${blocked.length}${incomplete?` · 需补选 ${incomplete} 张表`:''}</summary>${blocked.length?table(['列表','原因'],blocked.map(([g,r])=>[opruleLabel(g),r])):''}</details>`;
      return list;
    }catch(e){box.textContent=e.message;return [];}
  }
  function selectGroups(groups,replace=false){
    const next=new Set(replace?[]:W.selected);
    let overflow=0;
    for(const g of groups){
      if(!g.editable||g.kind!=='timetable'||next.has(opruleKey(g)))continue;
      if(next.size>=100){overflow++;continue;}
      next.add(opruleKey(g));
    }
    W.selected=next;
    invalidate();renderCatalog();saveProject();
    if(overflow)status(`本批最多选择 100 项，另有 ${overflow} 项未选，请分批处理`,true);
  }
  $('#ws-family').onclick=guard(()=>{
    requireCatalog();
    const ids=new Set(W.catalog.groups.filter(g=>W.selected.has(opruleKey(g))).map(g=>g.schedule_id));
    selectGroups(W.catalog.groups.filter(g=>ids.has(g.schedule_id)));
  });
  $('#ws-autoselect').onclick=guard(()=>{
    requireCatalog();
    const list=eligibility(), opt=batchRequest().preset;
    if(opt.interval==null||opt.periods)return selectGroups(list,true);
    const ids=new Set(list.map(g=>g.schedule_id)), selected=[];
    for(const id of ids){
      const family=W.catalog.groups.filter(g=>g.schedule_id===id&&g.kind==='timetable'&&g.editable);
      if(selected.length+family.length<=100)selected.push(...family);
    }
    if(selected.some(g=>!list.includes(g))&&!confirm('共享偏移需要同时勾选筛选范围外的同表列表，继续吗？'))return;
    selectGroups(selected,true);
    if(selected.length<list.length)status('本批仅选择能完整容纳的表，请分批处理',true);
  });
  function invalidate(){W.revision++;W.preview=null;W.batchPayload=null;$('#ws-apply').disabled=true;}
  function previewIsCurrent(context) {
    return !!context && context.revision===W.revision && context.save===$('#save-select').value;
  }
  section.addEventListener('change',e=>{
    if(e.target.id==='ws-depot-filter'||e.target.id.startsWith('dc-'))return;
    if(e.target.matches('[data-confirm-depot]')){
      $$('[data-ws-depot]').find(d=>d.dataset.wsDepot===e.target.dataset.confirmDepot).checked=e.target.checked;
      resetWeek();showCapacities();
    }
    if(e.target.matches('[data-ws-depot]')){resetWeek();showCapacities();}
    if(e.target.matches('[data-ws-capacity]'))resetWeek();
    if(e.target.matches('[data-ws-group]')){
      if(e.target.checked&&W.selected.size>=100){e.target.checked=false;return status('本批最多选择 100 项',true);}
      e.target.checked?W.selected.add(e.target.dataset.wsGroup):W.selected.delete(e.target.dataset.wsGroup);
      $('#ws-count').textContent=`已选 ${W.selected.size} / 100 个指令列表`;
    }
    eligibility();invalidate();saveProject();
  });
  section.addEventListener('input',e=>{if(e.target.id.startsWith('dc-'))return;
    if(e.target.closest('[data-ws-panel="corridor"]'))resetCorridor();
    if(e.target.matches('[data-ws-capacity]'))resetWeek();
    if(e.target.id==='ws-depot-filter')return filterDepots();if(e.target.id==='ws-search')renderCatalog();else if(e.target.closest('[data-ws-panel="batch"]'))eligibility(); if(e.target.id!=='ws-log'){invalidate();saveProject();}});
  $('#ws-load').onclick=()=>run('catalog');$('#ws-templates').onchange=renderCatalog;
  $('#ws-select-visible').onclick=()=>selectGroups(filtered());
  $('#ws-select-none').onclick=()=>{W.selected.clear();invalidate();renderCatalog();saveProject();};
  $('#ws-days').onchange=()=>{$('#ws-weekdays').hidden=$('#ws-days').value!=='custom';};
  window.openWorkspaceTool=(tab='batch')=>{
    window.ToolkitIcons?.mark('workspace',tab);
    $$('[data-ws-panel]').forEach(p=>p.hidden=p.dataset.wsPanel!==tab);
    $$('[data-ws-tab]').forEach(t=>t.setAttribute('aria-selected',t.dataset.wsTab===tab));
    filters.hidden=$('#ws-catalog').hidden=tab!=='batch';stage.hidden=tab!=='batch'||!W.pending;
    const needs=['batch','audit','corridor'].includes(tab);
    $('#ws-source').hidden=$('#ws-load').hidden=!needs;
    $('.ws-intro h2').textContent=$$('[data-ws-tab]').find(b=>b.dataset.wsTab===tab).textContent;
    if(['tasks','accounting','diagnostic'].includes(tab))files();
    if(tab==='deadlock')window.deadlockOpen?.();
    if(tab==='serviceCheck')window.serviceOpen?.();
    if(needs&&!W.catalog&&window.canAutoRead('workspace/catalog'))$('#ws-load').click();
    if(tab==='demand'&&$('#dc-controls').hidden&&window.canAutoRead('workspace/demand'))$('#dc-save').click();
    if(tab==='audit'&&!$('#export-select').value)$('#ws-pairs').innerHTML=exportHelp;
  };
  $$('[data-ws-tab]').forEach(b=>b.onclick=()=>window.openWorkspaceTool(b.dataset.wsTab));
  $('#ws-preview').onclick=guard(()=>{if(state.taskActive){toast('已有后台任务，请等它完成。',true);return;}const payload=batchRequest();invalidate();run('batch',payload);});
  $('#ws-apply').onclick=guard(()=>{if(!W.preview||!previewIsCurrent(W.previewContext)||JSON.stringify(batchRequest())!==JSON.stringify(W.batchPayload)){invalidate();throw new Error('参数或存档已改变，请重新预览。');}if(confirm(`将修改 ${W.preview.changes.length} 个指令列表，并生成一个新存档。继续？`))run('batch',{...W.batchPayload,apply:true,preview_hash:W.preview.preview_hash,output:outputPath('Workspace')});});
  $('#ws-open-editor').onclick=guard(()=>{requireCatalog();if(W.selected.size!==1)throw new Error('请只勾选一张表打开编排器。');renderOperatingRules({save:W.catalog.save,groups:W.catalog.groups,lines:W.catalog.lines,fingerprint:W.catalog.fingerprint});const id=[...W.selected][0];$('#oprule-schedule').value=id;opruleLoadGroup(W.catalog.groups.find(g=>opruleKey(g)===id));switchView('timetable');$('#oprule-editor').scrollIntoView({behavior:'smooth'});});
  $('#ws-pair').onclick=()=>run('pair');
  $('#ws-audit').onclick=guard(()=>{
    requireCatalog();
    if(!$('#export-select').value){$('#ws-pairs').innerHTML=exportHelp;throw Error('请先寻找兼容导出，或从游戏导出时刻表 JSON。');}
    const depots=depotValues();
    if(Object.values(depots).some(n=>!Number.isInteger(n)||n<1||n>10000))throw Error('车库容量需为 1–10000');
    run('audit',{export:$('#export-select').value,depots,summarize_issues:true});
  });
  function resetWeek(){
    W.auditRevision++;
    $('#ws-week').hidden=true;
    $('#ws-week-body').replaceChildren();$('#ws-audit-result').replaceChildren();W.auditSource=null;
  }
  $('#export-select').addEventListener('change',resetWeek);
  window.invalidateExportAudit=resetWeek;
  $('#save-select').addEventListener('change',resetWeek);
  $('#ws-train').onchange=()=>$('#ws-week-body').replaceChildren();
  $('#ws-load-week').onclick=guard(()=>{
    const source=W.auditSource;
    if(!source||source.export!==$('#export-select').value)throw new Error('文件已改变，请重新检查');
    run('timeline',{...source,train:$('#ws-train').value});
  });
  function renderWeek(r){
    if(!W.auditSource||r.train!==$('#ws-train').value)return;
    const labels={service:'运营',depot:'回库',turn:'同站接续 / 可能折返',idle:'库内待机',unknown:'异站或未知',overlap:'重叠'};
    const bars=Array.from({length:7},()=>[]),rows=[];
    for(const event of r.events){
      const {start,end,kind,name}=event, title=`${labels[kind]} · ${name} · ${clock(start)} – ${clock(end)}`;
      rows.push([labels[kind],name,clock(start),clock(end)]);
      for(let pos=start;pos<Math.min(end,start+604800);){
        const day=Math.floor(pos/86400), stop=Math.min(end,(day+1)*86400);
        bars[(day%7+7)%7].push(`<span class="run-${kind}" title="${esc(title)}" style="left:${(pos-day*86400)/864}%;width:${(stop-pos)/864}%"></span>`);
        pos=stop;
      }
    }
    $('#ws-week-body').innerHTML=`<p>按导出计划显示。同站间隙可能包含折返或等待，库内待机按已确认车库推算。</p>
      <div class="run-key">${Object.entries(labels).map(([k,label])=>`<span><i class="run-${k}"></i>${label}</span>`).join('')}</div>
      <div class="run-axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
      ${bars.map((b,i)=>`<div class="run-day"><b>${OPR_DAYS[i][0]}</b><div>${b.join('')}</div></div>`).join('')}
      <details><summary>区间明细 · ${rows.length}</summary>${table(['状态','线路','开始','结束'],rows)}</details>`;
    $('#ws-week').scrollIntoView({block:'center'});
  }
  function updateSegments(){
    const a=W.catalog?.lines.find(l=>l.id===$('#ws-line-a').value),b=W.catalog?.lines.find(l=>l.id===$('#ws-line-b').value);const saved=$('#ws-segment').value;
    const edges=l=>(l?.selectors||[]).filter(s=>s.station_id).sort((a,b)=>a.route_index-b.route_index).flatMap((s,i,arr)=>i<arr.length-1?[{ids:[s.station_id,arr[i+1].station_id],name:`${s.station_name} → ${arr[i+1].station_name}`}]:[]);
    const ae=edges(a),be=edges(b),unique=(list,key)=>list.filter(e=>e.ids.join('|')===key).length===1;
    const bs=new Set(be.map(e=>e.ids.join('|')));const options=ae.filter(e=>bs.has(e.ids.join('|'))&&unique(ae,e.ids.join('|'))&&unique(be,e.ids.join('|')));
    $('#ws-segment').innerHTML=options.map(e=>`<option value="${esc(e.ids.join('|'))}">${esc(e.name)}</option>`).join('')||'<option value="">未找到同方向共同区间</option>';
    if(options.some(e=>e.ids.join('|')===saved))$('#ws-segment').value=saved;
  }
  ['#ws-line-a','#ws-line-b'].forEach(id=>$(id).onchange=()=>{W.windows=[];updateSegments();renderWindows();});
  function newWindow(){const a=$('#ws-line-a').value,b=$('#ws-line-b').value;if(a===b)throw new Error('请选择两条不同线路。');return {start:parseTime('#ws-window-start'),end:parseTime('#ws-window-end'),intervals:{[a]:+$('#ws-headway-a').value,[b]:+$('#ws-headway-b').value},phases:{[a]:0,[b]:+$('#ws-phase-b').value}};}
  function renderWindows(){resetCorridor();$('#ws-windows').innerHTML=table(['已加入时段','两线班距 / 秒'],(W.windows||[]).map(w=>[`${clock(w.start)} – ${clock(w.end)}`,Object.values(w.intervals).join(' / ')]));}
  $('#ws-add-window').onclick=guard(()=>{(W.windows ||= []).push(newWindow());renderWindows();saveProject();});
  $('#ws-clear-windows').onclick=()=>{W.windows=[];renderWindows();saveProject();};
  $('#ws-corridor').onclick=guard(()=>{requireCatalog();const stations=$('#ws-segment').value.split('|');if(stations.length!==2)throw new Error('请选择同方向共同入口区间。');run('corridor',{branches:[{id:$('#ws-line-a').value,stations,entry_travel:+$('#ws-travel-a').value},{id:$('#ws-line-b').value,stations,entry_travel:+$('#ws-travel-b').value}],windows:W.windows?.length?W.windows:[newWindow()]});});
  function download(name,text,type='text/plain'){const url=URL.createObjectURL(new Blob(['\ufeff',text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  $('#ws-download-corridor').onclick=()=>download('共线发车序列.csv','线路ID,共线入口秒数,始发秒数,与前班间隔秒数\r\n'+(W.results.corridor?.events||[]).map(e=>[e.line,e.entry_time,e.origin_departure,e.gap].join(',')).join('\r\n'),'text/csv');
  $('#ws-accounting').onclick=()=>!$('#ws-account-file').value?resetRanking():run('accounting',{accounting:$('#ws-account-file').value,kind:$('#ws-kind').value,period:$('#ws-period').value,metric:$('#ws-metric').value,timestamp:$('#ws-account-stamp').value||null});
  ['#ws-account-file','#ws-kind','#ws-period'].forEach(id=>$(id).onchange=()=>$('#ws-account-stamp').innerHTML='<option value="">最新周期</option>');
  for(const id of ['ws-account-file','ws-kind','ws-period','ws-account-stamp','ws-metric'])document.getElementById(id).addEventListener('change',resetRanking);
  let filesRevision=0;
  async function files(){
    const revision=++filesRevision;
    const picker=$('#ws-mod-package');
    if(state.requestedMod)picker.value='';
    try{const res=await api('/api/workspace/files');
    if(revision!==filesRevision)return;
    const v=$('#ws-account-file').value;setOptions($('#ws-account-file'),res.accounting);if(res.accounting.some(f=>f.path===v))$('#ws-account-file').value=v;
    const account=res.accounting.find(f=>f.path===$('#ws-account-file').value);
    const fileMark=account&&[account.path,account.modified_ns,account.size].join('|');
    if(!account||fileMark!==W.accountFileMark||v!==$('#ws-account-file').value){
      W.accountFileMark=fileMark;$('#ws-account-stamp').innerHTML='<option value="">最新周期</option>';resetRanking();}
    const prior=state.requestedMod||picker.value, packs=res.mod_packages||[];
    picker.innerHTML='<option value="">'+(packs.length?'请选择生成包':'尚无本工具生成包，请先生成')+'</option>'+
      packs.map(p=>`<option value="${esc(p)}">${esc(p)}</option>`).join('');
    picker.value=packs.includes(prior)?prior:'';
    if(state.requestedMod&&!picker.value)status('未找到刚生成的包，请重新生成或手动选择。',true);
    state.requestedMod='';
    $('#ws-tasks').innerHTML=table(['开始时间','任务','结果','新存档 / 错误'],res.history.slice().reverse().map(t=>[new Date(t.started*1000).toLocaleString(),t.operation||t.action,t.ok?'已完成':'未完成',t.output||t.error||'只读任务']));
  }catch(e){status(e.message,true);}}
  $('#ws-tasks-refresh').onclick=files;
  $('#ws-mod-refresh').onclick=files;
  $('#ws-account-refresh').onclick=files;
  $('#ws-mod-install').onclick=guard(async()=>{const packageName=$('#ws-mod-package').value;if(!packageName)throw new Error('请先生成并选择模组包');if(!confirm(`安装 ${packageName} 到游戏 private mods？不会自动启用。`))return;const r=await send('/api/workspace/install-mod',{package:packageName});$('#ws-diag-state').textContent=`${r.path} · ${r.note}`;});
  async function diag(install){const r=await send('/api/workspace/diagnostic',{install});$('#ws-diag-state').textContent=`${r.path||''} ${r.installed||r.path?'模组文件已安装':'未安装'}；游戏内启用状态未知。请按上方步骤操作。`;}
  $('#ws-diag-status').onclick=guard(()=>diag(false));$('#ws-diag-install').onclick=guard(()=>{if(confirm('安装只读诊断预览模组？不会自动启用或覆盖已有不同文件。'))return diag(true);});
  $('#ws-log-parse').onclick=guard(async()=>{if($('#ws-log').value.length>500000)throw new Error('日志过长，请粘贴最近 500 KB 以内内容。');const r=await send('/api/workspace/log',{text:$('#ws-log').value});const labels={UNASSIGNED:'未分配班次',ASSIGNED:'已分配班次',TIMED_STOP:'计时停站',SIGNAL_WAIT:'等待信号'};$('#ws-log-result').innerHTML=`<p>${esc(r.scope)} 共 ${r.total} 条。</p>`+table(['状态','列车 / 信号'],r.records.map(e=>[labels[e.event]||e.event,e.detail]));});
  function orderDiff(before,after){
    const lines=new Map((OPR.lines||[]).map(l=>[l.id,l.name]));
    const original=new Map(orderRows(before).map(row=>[row.entry.order_id,row]));
    const changes=[];
    const describe=e=>[
      e.line_name||lines.get(e.line_id)||e.line_id, e.line_id, clock(e.time_seconds), opruleDayText(e.days_mask),
      e.offset_group_index+1,e.repeat_is_max?'∞':e.repeat_count,e.continue_into_next?'✓':'–',
      e.timing_event,e.enter_selector,e.exit_selector,e.timing_selector,e.timing_loop_bias
    ];
    const fields=['线路','Line ID','时间','运营日','偏移组','重复','接续','校时','Enter','Exit','Timing','Loop'];
    for(const {location,entry:e} of orderRows(after)){
      const old=original.get(e.order_id), values=describe(e), prior=old?describe(old.entry):[];
      const name=`${location} · ${values[0]} · #${e.order_id??'+'}`;
      if(old&&old.location!==location)changes.push([name,'位置',old.location,location]);
      values.forEach((v,i)=>{if(!old||prior[i]!==v)changes.push([name,fields[i],prior[i]??'–',v]);});
    }
    const keys=['mode','fixed_interval_seconds','manual_duration_seconds','duration_line_id'];
    const labels=['分布方式','固定间隔（秒）','手动总时长（秒）','来源线路'];
    after.offset_distributions.forEach((g,i)=>{
      const old=before.offset_distributions[i];
      const affected=orderRows(after).filter(({entry})=>entry.offset_group_index===i).map(describeOrder).join(' / ');
      keys.forEach((key,k)=>{if(g[key]!==old[key])changes.push([`组 ${i+1} · ${affected}`,labels[k],old[key]??'–',g[key]??'–']);});
    });
    return changes.length?table(['指令','字段','原值','新值'],changes):'未修改';
  }
  window.renderOrderDiff=()=>{
    if(!OPR.draft||!OPR.original)return;
    $('#oprule-diff-body').innerHTML=orderDiff(OPR.original,OPR.draft);
  };
  window.runNetworkTool=run;
  window.workspaceFailure=message=>status(message,true);
  $('#dl-read').onclick=()=>{
    if(!$('#save-select').value)return toast('请先选择存档。',true);
    if(!state.taskActive&&!state.sourceChanged)window.deadlockReset?.();
    run('deadlock');
  };
  window.workspaceResult=async (r,context)=>{
    if(['departures','extendLine','fleetNames','stationOwners','serviceCheck'].includes(r.operation)){
      if(context?.save!==$('#save-select').value||state.sourceChanged)return status('输入已变化，请重新计算。');
      status('已完成。');
      if(['departures','extendLine'].includes(r.operation))window.networkResult(r,context.payload);
      else window.managementResult(r,context.payload);
      if(r.output_save){acceptance(r);await refreshFileLists();await files();}
      return;
    }
    if(r.operation==='deadlock'){
      if(context?.save!==$('#save-select').value||state.sourceChanged)return status('输入已变化，请重新计算。');
      status('已完成。');
      return window.deadlockResult(r);
    }
    if((r.operation==='accounting'&&context?.accountingRevision!==W.accountingRevision)||
       (r.operation==='corridor'&&context?.corridorRevision!==W.corridorRevision)||
       (['audit','timeline'].includes(r.operation)&&context?.auditRevision!==W.auditRevision))return status('输入已变化，请重新计算。');
    W.results[r.operation]=r;status('已完成。'+(r.scope||''));
    if(r.operation==='catalog'){
      W.catalog=r;resetWeek();invalidate();const c=r.counts;$('#ws-source').textContent=`${r.save} · ${r.game_version?.save_release||'未知版本'} · ${c.timetables} 张独立运营表 / ${c.templates} 个线路模板 / ${c.trains} 列车（内部对象 ${c.objects}）`;
      const depots=r.lines.filter(l=>l.stop_count===1);$('#ws-depots').innerHTML=depots.map(l=>`<label><input type="checkbox" data-ws-depot="${esc(l.id)}">${esc(l.name)} <small>单站候选，请确认</small></label>`).join('')||'没有单站车库候选。';
      $('#ws-capacities').innerHTML=depots.map(l=>`<div><label><input type="checkbox" data-confirm-depot="${esc(l.id)}">${esc(l.name)}</label><label>容量<input type="number" min="1" max="10000" data-ws-capacity="${esc(l.id)}" placeholder="1–10000"></label></div>`).join('');
      const opts=r.lines.filter(l=>l.stop_count>1).map(l=>`<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('');$('#ws-line-a').innerHTML=opts;$('#ws-line-b').innerHTML=opts;$('#ws-line-b').selectedIndex=Math.min(1,$('#ws-line-b').options.length-1);await restoreProject();if(W.catalog===r)offerPlan();await files();
    }else if(r.operation==='pair'){
      $('#ws-pairs').innerHTML=`<p>${esc(r.note)} · ${r.workers_used} 个工作进程</p>`+r.pairs.map((p,i)=>`<div class="ws-notice">${esc(p.path.split(/[\\/]/).pop())} · ${p.modified?new Date(p.modified*1000).toLocaleString():''} · ${p.matched?'时刻表与列车结构兼容':esc(p.reason)} ${p.matched?`<button data-icon="check" data-ws-use-export="${i}">选用</button>`:''}</div>`).join('');
      if(!W.catalog&&!state.taskActive&&!$('[data-ws-panel="audit"]').hidden)run('catalog');
      if(!r.pairs.some(p=>p.matched))$('#ws-pairs').insertAdjacentHTML('beforeend',exportHelp);
      $$('[data-ws-use-export]').forEach(b=>b.onclick=()=>{const p=r.pairs[+b.dataset.wsUseExport].path;const el=$('#export-select');if(![...el.options].some(o=>o.value===p))el.add(new Option(p.split(/[\\/]/).pop(),p));el.value=p;el.dispatchEvent(new Event('change'));status('已选择兼容导出；执行前仍将再次核对。');});
    }else if(r.operation==='batch'){
      if(r.preview&&!previewIsCurrent(context)){
        invalidate();status('预览期间参数或存档已改变，旧结果已作废；请重新预览。',true);
        $('#ws-batch-result').textContent='旧预览已作废，未写入存档。';return;
      }
      W.previewContext=context;W.batchPayload=r.preview?context.payload:null;
      W.preview=r.preview&&!r.no_changes?r:null;$('#ws-apply').disabled=!W.preview;
      const excluded=r.skipped?.length?table(['跳过的列表','原因'],r.skipped.map(g=>[g.name,g.reason])):'';
      const skipped=r.unchanged?.length?'<p>已符合预设，跳过 '+r.unchanged.length+' 个指令列表 · '+r.unchanged.map(g=>esc(g.name)).join(' / ')+'</p>':'';
      $('#ws-batch-result').innerHTML=`<h4>${r.preview?'修改预览 · 尚未写入':'新存档已写入并反读校验'}</h4>${r.output_save?`<p>${esc(r.output_save)}</p>`:''}`+excluded+skipped+r.changes.map(c=>`<details ${r.changes.length<5?'open':''}><summary>${esc(c.name)} · ${c.empty_sibling?'空列表共享设置 · ':''}${c.fields}</summary>${orderDiff(c.before,c.after)}</details>`).join('');
      if(!r.preview){acceptance(r);await send('/api/workspace/state',{key:`workspace:${r.input_save}`,patch:{last_output:{output_save:r.output_save,output_file_sha256:r.output_file_sha256}}});await refreshFileLists();await files();}
    }else if(r.operation==='timeline'){
      if(context.payload.export===$('#export-select').value&&context.payload.fingerprint===W.auditSource?.fingerprint&&context.payload.export_fingerprint===W.auditSource?.export_fingerprint)renderWeek(r);
    }else if(r.operation==='audit'){
      resetWeek();
      if(context.payload.export!==$('#export-select').value||JSON.stringify(context.payload.depots)!==JSON.stringify(depotValues()))
        return status('文件已改变，请重新检查',true);
      W.auditSource={export:context.payload.export,depots:context.payload.depots,fingerprint:r.fingerprint,export_fingerprint:r.export_fingerprint};
      const names=new Map(W.catalog?.groups.flatMap(g=>g.trains.map(t=>[t.id,t.name]))||[]);
      $('#ws-train').replaceChildren(...r.coverage.map(t=>new Option(`${names.get(t.train)||''} · ${t.train}`,t.train)));
      $('#ws-week').hidden=!r.coverage.length;
      $('#ws-audit-result').innerHTML=`<p>${esc(r.scope)}</p><h4>${r.coverage.length} 列车 · ${r.issue_counts?.error??r.issues.filter(i=>i.status==='error').length} 个时间错误 · ${r.issue_counts?.unknown??r.issues.filter(i=>i.status==='unknown').length} 项待确认</h4><p>没有可读计划：${r.without_plan?.length||0} 列车；未访问所选车库：${r.without_depot?.length||0} 列车（不等于一定没有其他车库）。</p>`+table(['列车','问题','时间','时间差（秒）'],r.issues.slice(0,500).map(i=>[i.train,i.problem,clock(i.time),i.seconds]))+`<p>最多展示 500 个问题。</p><details><summary>七天覆盖明细</summary>${table(['列车','出现计划的星期','计划段数'],r.coverage.map(c=>[c.train,c.days.map(d=>['一','二','三','四','五','六','日'][d]).join('、'),c.runs]))}</details>`+r.depots.map(d=>`<h4>${esc(W.catalog?.lines.find(l=>l.id===d.line)?.name||d.line)} · 计划峰值 ${d.planned_peak??'未知'} / 容量 ${d.capacity} · ${d.over_capacity==null?'缺少车库记录':d.over_capacity?'超容量':'未发现计划超容量'}</h4><p>一周占用区间（周一 → 周日，前 60 段）：</p><div class="ws-occupancy">${d.intervals.slice(0,60).map(([s,e,tid])=>`<div><small>${esc(tid)}</small><span><i style="left:${s/6048}%;width:${Math.max(.1,(e-s)/6048)}%" title="${esc(clock(s)+' → '+clock(e))}"></i></span></div>`).join('')}</div>${table(['时间','计划占用'],d.timeline.slice(0,200).map(t=>[clock(t.time),t.occupied]))}`).join('');
    }else if(r.operation==='corridor'){
      $('#ws-corridor-result').innerHTML=`<p>${esc(r.scope)} 共 ${r.events.length} 班，前 300 班如下。</p>`+table(['线路','入口时间','始发时间','与前班间隔 / 秒'],r.events.slice(0,300).map(e=>[W.catalog?.lines.find(l=>l.id===e.line)?.name||e.line,clock(e.entry_time),clock(e.origin_departure),e.gap]));$('#ws-download-corridor').disabled=false;
    }else if(r.operation==='accounting'){
      $('#ws-account-stamp').innerHTML='<option value="">最新周期</option>'+r.timestamps.map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join('');$('#ws-account-stamp').value=r.timestamp;
      $('#ws-accounting-result').innerHTML=`<p>${esc(r.scope)} 文件 ${esc(r.source.split(/[\\/]/).pop())} · 统计日期 ${esc(r.timestamp)}；共 ${r.rankings.length} 项。</p>`+table(['排名','对象',$('#ws-metric').selectedOptions[0].textContent+' / '+(r.metric==='full_departure_ratio'?'%':r.metric.startsWith('pax_')?'人次':r.metric==='train_departed_full'?'次':'游戏时间单位')],r.rankings.map((x,i)=>[i+1,x.name,x.value==null?'未知':r.metric==='full_departure_ratio'?`${(x.value*100).toFixed(2)}%`:Number(x.value.toFixed(2))]));
    }
  };
  async function acceptance(r){
    const revision=state.saveRevision;
    const key=`acceptance:${r.output_file_sha256}`,saved=(await send('/api/workspace/state',{key})).value;
    if(revision!==state.saveRevision)return;
    $('#ws-acceptance').innerHTML=`<h4>当前输出验收</h4><p>${esc(r.output_save)}</p><p>✓ 压缩反读校验完成 · 原存档保留</p><label><input id="ws-accept-load" type="checkbox" ${saved.loaded?'checked':''}>我已在游戏加载此输出存档</label><label><input id="ws-accept-run" type="checkbox" ${saved.running?'checked':''}>我已检查出库、班距与回库</label><p>这两项是用户确认，不是工具自动判定。</p><button id="ws-accept-export" data-icon="exports">选择此输出并核对新导出</button>`;
    ['#ws-accept-load','#ws-accept-run'].forEach(id=>$(id).onchange=()=>send('/api/workspace/state',{key,patch:{loaded:$('#ws-accept-load').checked,running:$('#ws-accept-run').checked}}).catch(e=>status(e.message,true)));
    $('#ws-accept-export').onclick=()=>{const s=$('#save-select');if(![...s.options].some(o=>o.value===r.output_save))s.add(new Option(r.output_save,r.output_save));s.value=r.output_save;s.dispatchEvent(new Event('change'));run('pair');switchView('workspace','audit');};
  }
  // Draft journal is independent from browser origin; reloads on the same save fingerprint only.
  const draftBar=document.createElement('div');draftBar.className='ws-tools';draftBar.innerHTML='<button id="ws-undo" data-icon="undo">撤销一步</button><button id="ws-redo" data-icon="redo">重做</button><span id="ws-draft-state">草稿保存在本机，不写入存档</span>';$('#oprule-editor')?.prepend(draftBar);
  let journal=Promise.resolve();
  function draftSelection(g){return g?.selection_key||g?.schedule_id;}
  function draftKey(){return OPR.fingerprint&&OPR.selected&&draftSelection(OPR.draft)===OPR.selected?`draft:${OPR.fingerprint}:${OPR.selected}`:null;}
  function persistDraft(){
    const key=draftKey();
    if(!key)return;
    const revision=OPR.revision;
    const patch={draft:clone(OPR.draft),undo:clone(W.undo.slice(-20)),redo:clone(W.redo.slice(-20))};
    // A 128-order draft fits on its own. Trim oldest undo history before
    // sending, allowing for the backend's escaped Unicode JSON size check.
    const size=item=>JSON.stringify(item).replace(/[^\x00-\x7f]/g,'xxxxxx').length;
    let bytes=size(patch);
    while((patch.undo.length||patch.redo.length)&&bytes>720000){
      const oldest=(patch.undo.length>=patch.redo.length?patch.undo:patch.redo).shift();
      bytes-=size(oldest);
    }
    const report=message=>{
      if(key===draftKey()&&revision===OPR.revision)$('#ws-draft-state').textContent=message;
    };
    journal=journal.catch(()=>{}).then(()=>send('/api/workspace/state',{key,patch}))
      .then(()=>report('草稿已自动保存（未写入游戏）'))
      .catch(e=>report('草稿保存失败：'+e.message));
  }
  window.workspaceDraftChanged=()=>{if(W.restoring||!OPR.draft)return;const next=clone(OPR.draft);if(W.draft&&JSON.stringify(next)!==JSON.stringify(W.draft)){W.undo.push(clone(W.draft));W.undo=W.undo.slice(-20);W.redo=[];}W.draft=next;persistDraft();};
  window.workspaceDraftLoad=async()=>{
    const key=draftKey(), revision=OPR.revision;
    W.undo=[];W.redo=[];W.draft=clone(OPR.draft);
    $('#ws-draft-state').textContent='草稿保存在本机，不写入存档';
    if(!key)return;
    try{
      await journal;
      const {value}=await send('/api/workspace/state',{key});
      if(key!==draftKey()||revision!==OPR.revision||OPR.dirty)return;
      if(draftSelection(value.draft)!==OPR.selected)return;
      OPR.draft=value.draft;W.draft=clone(value.draft);
      W.undo=(value.undo||[]).filter(d=>draftSelection(d)===OPR.selected);
      W.redo=(value.redo||[]).filter(d=>draftSelection(d)===OPR.selected);
      W.restoring=true;
      try{opruleSetDirty(JSON.stringify(OPR.draft)!==JSON.stringify(OPR.original));opruleRenderAll();}
      finally{W.restoring=false;}
      $('#ws-draft-state').textContent='已恢复此存档、此表的草稿';
    }catch(e){status('草稿恢复失败：'+e.message,true);}
  };
  function undo(redo){const source=redo?W.redo:W.undo,target=redo?W.undo:W.redo;if(!source.length)return;target.push(clone(OPR.draft));OPR.draft=source.pop();W.draft=clone(OPR.draft);W.restoring=true;try{opruleSetDirty(JSON.stringify(OPR.draft)!==JSON.stringify(OPR.original));opruleRenderAll();}finally{W.restoring=false;}persistDraft();}
  $('#ws-undo').onclick=()=>undo(false);$('#ws-redo').onclick=()=>undo(true);
  $('#save-select').addEventListener('change',()=>{
    for(const el of $$('#ws-search,#ws-templates,[data-ws-panel="batch"] input,[data-ws-panel="corridor"] input')){
      if(el.type==='checkbox')el.checked=el.defaultChecked;
      else el.value=el.defaultValue;
    }
    $('#ws-days').value='';$('#ws-weekdays').hidden=true;
    $('#ws-account-stamp').innerHTML='<option value="">最新周期</option>';
    clearTimeout(projectTimer);invalidate();W.catalog=null;W.selected.clear();W.results={};W.windows=[];renderWindows();resetRanking();$('#ws-segment').replaceChildren();W.undo=[];W.redo=[];W.draft=null;
    $('#ws-download-corridor').disabled=true;
    for(const id of ['#ws-source','#ws-batch-result','#ws-pairs','#ws-depots','#ws-capacities','#ws-line-a','#ws-line-b','#ws-corridor-result','#ws-acceptance','#ws-audit-result'])$(id).textContent='';
    $('#ws-depot-count').textContent='';$('#ws-depot-filter').value='';$('#ws-depot-list').open=false;
    renderCatalog();status('存档已切换，请重新读取线路工作台。');});
  window.restoreWorkspaceSelection=async()=>{try{const {value}=await send('/api/workspace/state',{key:'last-selection'});if(W.selectionTouched)return;for(const [id,key] of [['save-select','save'],['export-select','export']]){const el=document.getElementById(id);if(value[key]&&[...el.options].some(o=>o.value===value[key]))el.value=value[key];}refreshOutputNames();}catch(e){status(`选择状态恢复失败：${e.message}`,true);}};
  ['#save-select','#export-select'].forEach(id=>$(id).addEventListener('change',()=>{W.selectionTouched=true;send('/api/workspace/state',{key:'last-selection',patch:{save:$('#save-select').value,export:$('#export-select').value}}).catch(e=>status(e.message,true));}));
  // Persistent map pins survive random server ports; legacy browser data is imported once.
  const oldLoad=loadJson,oldSave=saveJson;const persisted={};
  loadJson=function(key,fallback){return Object.hasOwn(persisted,key)?persisted[key]:oldLoad(key,fallback);};
  saveJson=function(key,val){persisted[key]=val;oldSave(key,val);send('/api/workspace/state',{key:'map-preferences',patch:{[key]:val}}).catch(e=>toast(`地图规划保存失败：${e.message}`,true));};
  window.workspaceMapReady=send('/api/workspace/state',{key:'map-preferences'}).then(({value})=>{Object.assign(persisted,value);for(const key of ['nimby_realnet_pins','nimby_realnet_view'])if(!(key in persisted)){const prior=oldLoad(key,null);if(prior!=null)saveJson(key,prior);}}).catch(e=>status(e.message,true));
})();
