const APP_BUILD = '2.7.0';
console.log('[NIMBY toolkit] app.js build', APP_BUILD, document.querySelector('script[src*="app.js"]')?.src || '');
const state = { bootstrap: null, analysis: null, cleanup: null, cleanMode: 'automatic', taskAction: null, plan: null, vehicleCatalog: null, vehicleMod: null, binderBinding: null, update: null };
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const viewMeta = {
  dashboard: ['CONTROL CENTER', '铁路运营总览'], analytics: ['OPERATIONS ANALYTICS', '运营分析'], map: ['TRANSIT MAP', '线路图'], realnet: ['REAL-WORLD REFERENCE', '现实路网参考图'], timetable: ['TIMETABLE STUDIO', '时刻表配置'],
  extensions: ['DEPOT CONTROL', '车库接班管理'], binder: ['BATCH BINDER', '批量扩展绑定器'], vehicle: ['ROLLING STOCK WORKSHOP', '车辆工坊'], scripts: ['SCRIPT WORKSHOP', 'NimbyScript 规则生成器'], history: ['FLEET HISTORY', '历史数据对比'], cleanup: ['STORAGE CARE', '副本清理中心'], roadmap: ['CAPABILITY LADDER', '功能一览'], author: ['MEET THE MAKER', '关于作者'],
  linestyle: ['LINE IDENTITY', '线路图标与标签'], workspace: ['LINE WORKSPACE', '线路工作台'], learn: ['GETTING STARTED', '教程中心']
};
const SVG_NS = 'http://www.w3.org/2000/svg';
function lineColor(raw) {
  if (!raw) return '#8a9ba4';
  let hex = String(raw).trim().replace(/^0x/i, '').replace(/^#/, '');
  if (hex.length === 8) hex = hex.slice(2); // drop alpha: AABBGGRR -> BBGGRR
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return '#8a9ba4';
  // NIMBY Rails stores line colors as ABGR (0xAABBGGRR), so swap the red and
  // blue bytes back to standard RGB (e.g. STM Yellow 0xff00cdff -> #ffcd00).
  return `#${hex.slice(4, 6)}${hex.slice(2, 4)}${hex.slice(0, 2)}`.toLowerCase();
}
function secToClock(seconds) {
  if (seconds === null || seconds === undefined) return '—';
  const total = Math.round(seconds) % 86400; const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
function minutesText(seconds) { return (seconds === null || seconds === undefined) ? '—' : `${(seconds / 60).toFixed(1)} 分`; }
const RISK_LABELS = { critical: '严重', warning: '提醒', info: '注意', good: '健康' };

function formatBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(2)} GB`;
}
function toast(message, error = false, task = null) {
  const el = $('#toast'); el.textContent = message; el.className = `toast${error ? ' error' : ''}`; el.hidden = false;
  if (error) showErrorHelp(message, task);
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { el.hidden = true; }, 5500);
}
function feedbackControls() {
  return `<div class="feedback-panel">
    <div class="feedback-actions">
      <button type="button" data-feedback="copy" data-icon="copy">复制反馈日志</button>
      <button type="button" data-feedback="download" data-icon="save">下载日志</button>
      <button type="button" data-feedback="view" data-icon="preview" aria-expanded="false">查看日志</button>
    </div>
    <small>仅在本机保留最近 100 条记录。日志不含文件路径、站名或存档内容，不会自动上传。</small>
    <div role="status"></div>
    <textarea readonly hidden rows="7" aria-label="反馈日志"></textarea>
  </div>`;
}
document.addEventListener('click', async event => {
  const button = event.target.closest?.('[data-feedback]');
  if (!button) return;
  const panel = button.closest('.feedback-panel'), action = button.dataset.feedback;
  const status = panel.querySelector('[role="status"]'), output = panel.querySelector('textarea');
  function display(text) {
    output.value = text;
    output.hidden = false;
    output.scrollTop = output.scrollHeight;
    panel.querySelector('[data-feedback="view"]').setAttribute('aria-expanded','true');
  }
  if (action === 'view' && !output.hidden) {
    output.hidden = true;
    button.setAttribute('aria-expanded','false');
    return;
  }
  button.disabled = true;
  status.textContent = '';
  try {
    const {log} = await api('/api/feedback');
    if (action === 'view') display(log);
    if (action === 'copy') {
      try {
        await navigator.clipboard.writeText(log);
        status.textContent = '反馈日志已复制，可以粘贴给作者。';
      } catch {
        display(log);
        output.focus();
        output.select();
        status.textContent = '请按 Ctrl+C 复制选中的日志。';
      }
    }
    if (action === 'download') {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob(['\ufeff', log], {type:'text/plain;charset=utf-8'}));
      link.download = `NIMBY-Toolkit-feedback-${timestamp()}.txt`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
  } catch {
    status.textContent = '无法读取反馈日志，请检查工具箱是否仍在运行。';
  } finally {
    button.disabled = false;
  }
});
function showErrorHelp(message, task = null) {
  let box = $('#error-help');
  if (!box) {
    box = document.createElement('aside'); box.id = 'error-help'; box.className = 'error-help';
    box.setAttribute('role', 'alert'); document.body.appendChild(box);
  }
  const detail = String(message);
  let next = '请保留下面的诊断信息。若已有新副本，只在游戏中加载检查后再决定使用；不要覆盖原档。';
  if (/更新|回滚|恢复不完整|update|rollback|restor/i.test(detail)) next = '先查看下方安装/恢复状态。若旧程序恢复不完整，请不要继续使用，保留日志和备份，再重新完整解压安装包。这是程序更新问题，不需要重新导出游戏时刻表。';
  else if (/^\[(STATION|REGISTRY|LINE|SCHEDULE|RECORD|OBJECT|TRACK)[A-Z-]*\]/.test(detail)) next = '未通过存档结构检查，已停止操作。请保留原存档，把下方反馈日志发给作者。';
  else if (/JSON|export|不匹配|missing from export/i.test(detail)) next = '先确认文件类型。需要游戏时刻表数据时，在游戏中暂停并保存，再保持暂停导出 Timetable Export JSON；回总览刷新并核对这对文件。';
  else if (/Permission|权限|拒绝访问/i.test(detail)) next = '选择你有写入权限的文件夹，检查磁盘空间和文件占用后重试。不要关闭系统安全功能。';
  else if (/Node|组件缺失/i.test(detail)) next = '零基础包请重新完整解压（保留 runtime 目录）；源码版再检查 Node.js 22+。不需要重新导出时刻表。';
  else if (/指纹|预览.*变化|存档.*变化|fingerprint|(?:preview|save|file).*changed/i.test(detail)) next = '输入文件在预览后发生变化。刷新并重新读取、预览后再写入，不要绕过检查。';
  else if (/轨道表|索引|结构|版本|track table|index|structure|version/i.test(detail)) next = '当前结构无法可靠识别，不能强行写入。保留原存档与诊断信息用于排查；重新导出 JSON 不一定能解决。';
  else if (/Order ID|Timing|Enter|Exit/.test(detail)) next = '检查对应指令字段。新指令的编号请留空自动分配；线路、进入站、退出站和校时点必须来自同一线路的站序。';
  const id = task?.task_id?.slice(0,8);
  box.innerHTML = `<button type="button" data-icon="close" aria-label="关闭错误说明">关闭提示</button>
    <strong>操作未完成</strong>${id ? ` · #${escapeHtml(id)}` : ''}
    <p>${escapeHtml(detail.slice(0,300))}${detail.length>300?'…':''}</p>
    ${detail.length>300 ? `<details><summary>查看完整报错</summary><pre>${escapeHtml(detail)}</pre></details>` : ''}
    <p>${escapeHtml(next)}</p>
    ${task?.feedback_saved === false ? '<p>本次日志未能保存，请保留报错截图。</p>' : ''}
    ${feedbackControls()}`;
  window.ToolkitIcons?.mount(box);
  box.querySelector('button').onclick = () => box.remove();
}
function updateFailureMessage(result) {
  const reason = result.error || '未知原因';
  if (result.rollback_complete === true) return `更新失败，旧程序文件已恢复：${reason}`;
  if (result.rollback_complete === false) return `更新失败，旧程序文件恢复不完整。请勿继续使用；保留备份 ${result.backup_dir || result.backup || '（见更新日志）'}，重新解压完整安装包。原因：${reason}`;
  return `更新未完成，无法确认安装或恢复状态。请查看更新日志，必要时重新解压完整安装包：${reason}`;
}
async function api(path, options = {}) {
  const { timeoutMs = 20000, ...rest } = options;
  let controller, timer;
  if (timeoutMs>0 && typeof AbortController !== 'undefined') { controller = new AbortController(); timer = setTimeout(() => controller.abort(), timeoutMs); }
  try {
    const response = await fetch(path, { headers: { 'Content-Type': 'application/json', 'X-NIMBY-Language': document.documentElement?.lang || 'zh-CN' }, cache: 'no-store', signal: controller && controller.signal, ...rest });
    const data = await response.json(); if (!response.ok || !data.ok) throw new Error(data.error || '操作失败'); return data;
  } finally { if (timer) clearTimeout(timer); }
}
// Auto-load at most once per reader and save revision. A failed, empty or
// cancelled read must not run again just because the user switched tabs.
window.canAutoRead=key=>!!$('#save-select').value && !state.sourceChanged && !state.taskActive &&
  !state.updating && !state.cleanupBusy && !state.readAttempts?.has(key);
function switchView(name, tab) {
  window.ToolkitIcons.mark(name,tab);
  $$('.view').forEach(el => el.classList.toggle('active', el.id === `view-${name}`));
  $('#view-eyebrow').textContent = viewMeta[name][0]; $('#view-title').textContent = viewMeta[name][1];
  if (name === 'linestyle'&&tab!=='maker') window.openLineStyle?.();
  if (name === 'workspace') window.openWorkspaceTool?.(tab);
  if(name==='cleanup'&&!state.cleanupBusy&&!state.taskActive)updateCleanupPreview();
  if (name === 'autotrack') window.openAutotrack?.();
  if(name==='analytics'){
    analyticsSource();
    if(!state.saveHealth&&!state.analysis&&window.canAutoRead('save-health'))$('#scan-button').click();
  }
  if(name==='timetable'&&!state.lineTimetable&&window.canAutoRead('line-timetable')&&(!tab||['theory','stops'].includes(tab)))$('#ttd-read').click();
  if (name === 'realnet') initRealnet();
  else if (typeof REALNET !== 'undefined' && REALNET.ormLayer) {
    REALNET.map.removeLayer(REALNET.ormLayer);
    REALNET.ormLayer = null;
  }
  if (name === 'tilecache') window.refreshTileCache?.();
  if (name === 'map') {
    if(state.pendingMap){renderMapData(state.pendingMap);state.pendingMap=null;}
    else if(!state.network&&window.canAutoRead('network-read'))$('#load-map-save').click();
    applyMapZoom();
  }
}
function setOptions(select, files) {
  select.innerHTML = files.map((file, index) => `<option value="${escapeHtml(file.path)}" ${index === 0 ? 'selected' : ''}>${escapeHtml(file.name)} · ${formatBytes(file.size)}</option>`).join('');
}
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function escapeHtml(value = '') { return String(value).replace(/[&<>"']/g, ch => HTML_ESCAPES[ch]); }
function timestamp() { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}_${String(d.getHours()).padStart(2,'0')}${String(d.getMinutes()).padStart(2,'0')}${String(d.getSeconds()).padStart(2,'0')}`; }
function outputPath(kind) {
  const save = $('#save-select').value; const slash = Math.max(save.lastIndexOf('\\'), save.lastIndexOf('/'));
  const dir = save.slice(0, slash + 1); const base = save.slice(slash + 1).replace(/\.nimbyrails5$/i, '');
  return `${dir}${base}_${kind}_${timestamp()}.nimbyrails5`;
}
function showSource(){
  const selected=$('#save-select').value;
  const f=state.bootstrap?.files.saves.find(x=>x.path===selected);
  $('#ls-version').textContent=state.readiness?.save===selected?state.readiness.game_version.save_release||'—':f?.save_release||'—';
  $('#active-source').textContent=selected?selected.split(/[\\/]/).pop()+(f?.modified_utc?' · '+new Date(f.modified_utc).toLocaleString():''):'请先选择存档';
  $('#active-source').title=selected;
}
window.showWrittenCopy=path=>{
  const bar=$('#written-copy');
  bar.hidden=false;
  $('#written-name').textContent='已另存 · '+path.split(/[\\/]/).pop();
  $('#written-name').title=path;
  $('#use-written').onclick=async()=>{
    if(state.taskActive)return toast('请等待当前任务完成',true);
    try{
      await refreshFileLists();
      const select=$('#save-select');
      if(![...select.options].some(o=>o.value===path))return toast('找不到该副本，请刷新文件列表',true);
      if(select.value!==path&&!confirm('切换到这个副本并清空当前预览和未保存的编辑？'))return;
      select.value=path;select.dispatchEvent(new Event('change'));bar.hidden=true;
      switchView('dashboard');
    }catch(e){toast(e.message,true);}
  };
};
function refreshOutputNames() { showSource(); $('#migration-output').value = outputPath('Toolkit'); $('#extension-output').value = outputPath('Extension'); $('#fix-output').value = outputPath('Repair'); const rec = $('#recover-output'); if (rec) rec.value = outputPath('Recovery'); const bnd = $('#binder-output'); if (bnd) bnd.value = outputPath('GarageJoin'); syncStationNameExport(); }

function setCompareOptions(exports) {
  const signature=JSON.stringify(exports.map(f=>[f.path,f.modified_ns,f.size]));
  if(state.historySignature===signature)return;
  state.historySignature=signature;
  for(const type of ['compare','netdiff']){
    for(const side of ['after','before']){
      const el=$('#'+type+'-'+side), old=el.value;
      el.innerHTML=exports.map(f=>`<option value="${escapeHtml(f.path)}">${escapeHtml(f.name)}</option>`).join('');
      if(exports.some(f=>f.path===old)) el.value=old;
      else if(side==='before'&&exports.length>1) el.selectedIndex=1;
    }
    const a=$('#'+type+'-after'), b=$('#'+type+'-before');
    if(exports.length>1&&a.value===b.value)b.selectedIndex=a.selectedIndex===0?1:0;
    invalidateComparison(type);
  }
}
function invalidateComparison(type){
  state[type+'Revision']=(state[type+'Revision']||0)+1;
  $('#'+type+'-result').textContent='选择两份不同的游戏导出文件后再对比';
}
async function loadBootstrap() {
  const data = await api('/api/bootstrap'); state.bootstrap = data;
  $('#map-export-dir').value = data.map_export_dir || '';
  setOptions($('#save-select'), data.files.saves); setOptions($('#export-select'), data.files.exports); setCompareOptions(data.files.exports); refreshOutputNames();
  $('#cleanup-enabled').checked = data.settings.enabled; $('#cleanup-days').value = data.settings.days; $('#cleanup-keep').value = data.settings.keep;
  state.cleanup = data.cleanup; renderCleanup(); renderRoadmap(data.capabilities);
  renderSaveDir(data.save_status);
  for (const el of $$('[data-auto-update]')) el.checked=data.settings.auto_check_updates!==false;
  const updateLabel = $('#update-label'); if (updateLabel) updateLabel.textContent = `v${data.app_version || '—'} · 检查更新`;
  if (data.update_result?.ok) toast(`工具箱已从 v${data.update_result.from_version} 更新到 v${data.update_result.to_version}`);
  else if (data.update_result && !data.update_result.ok) toast(updateFailureMessage(data.update_result), true);
  if (data.startup_cleanup?.error) toast(`启动清理未完成：${data.startup_cleanup.error}`, true);
  else if (data.startup_cleanup?.result?.moved_file_count) toast(`启动清理已将 ${data.startup_cleanup.result.moved_group_count} 组过期副本移入回收站`);
  if (data.settings.auto_check_updates !== false) setTimeout(() => {
    if ($('#update-auto-check')?.checked) checkToolkitUpdate(false);
  }, 900);
  await window.restoreWorkspaceSelection?.();
  state.bootstrapReady=true;
  window.queueReadiness?.();
  window.startLiveFiles?.(data);
  if (location.hash.split('?')[0] === '#linestyle') switchView('linestyle');
  window.toolkitStartup?.ready();
}

function renderToolkitUpdate(update) {
  state.update = update;
  const button = $('#update-check'), label = $('#update-label'), banner = $('#update-banner');
  button?.classList.toggle('available', !!update.available);
  if (label) label.textContent = update.available ? `v${update.latest_version} 可更新` : `v${update.current_version} · 已是最新`;
  if (!update.available) { if (banner) banner.hidden = true; return; }
  $('#update-title').textContent = `发现工具箱 v${update.latest_version}`;
  $('#update-detail').textContent = `当前 v${update.current_version} · ${formatBytes(update.asset_size)} · 下载后校验、替换并自动重启`;
  const notes = String(update.notes || '').trim();
  const notesBox = $('#update-notes-box'); notesBox.hidden = !notes;
  if (notes) $('#update-notes').textContent = notes;
  const install = $('#update-install');
  install.disabled = !update.install_supported;
  install.textContent = update.install_supported ? '下载并重启更新' : '源码目录请用 Git 更新';
  banner.hidden = false;
}

async function checkToolkitUpdate(force = false) {
  const button = $('#update-check');
  if (state.updating || button?.classList.contains('checking')) return;
  button?.classList.add('checking'); if (button) button.disabled = true;
  try {
    const result = await api(`/api/update/check${force ? '?force=1' : ''}`, { timeoutMs: 25000 });
    renderToolkitUpdate(result.update);
    if (force && !result.update.available) toast(`当前 v${result.update.current_version} 已是最新版本`);
  } catch (error) {
    if (force) toast(`检查更新失败：${error.message}`, true);
  } finally {
    button?.classList.remove('checking'); if (button) button.disabled = false;
  }
}

async function installToolkitUpdate() {
  const update = state.update;
  if (state.updating || !update?.available || !update.install_supported) return;
  if (state.taskActive || state.cleanupBusy) return toast('有存档任务正在运行，请等待任务完成后再更新', true);
  if (!confirm(`将从 v${update.current_version} 更新到 v${update.latest_version}。\n\n软件会下载官方便携包，校验 SHA-256 与逐文件清单，然后关闭、替换并自动重新打开。存档和个人设置不会被修改。是否继续？`)) return;
  const install = $('#update-install'), dismiss = $('#update-dismiss'), check = $('#update-check');
  state.updating=true;
  install.disabled = true; dismiss.disabled = true; check.disabled = true;
  install.textContent = '正在下载并校验…';
  $('#update-detail').textContent = '正在从官方 Release 下载；校验完成后软件会自动重启，请勿重复打开。';
  try {
    const result = await api('/api/update/install', {
      method: 'POST',
      body: JSON.stringify({ version: update.latest_version }),
      timeoutMs: 0, // The server owns the download timeout and shutdown reservation.
    });
    install.textContent = '校验通过，正在重启…';
    $('#update-detail').textContent = `已验证 ${result.update.file_count} 个文件与 SHA-256，正在安全替换并重启。`;
  } catch (error) {
    state.updating=false;
    install.disabled = false; dismiss.disabled = false; check.disabled = false;
    install.textContent = '重试下载并更新';
    $('#update-detail').textContent = `更新没有开始：${error.message}`;
    toast(`更新失败：${error.message}`, true);
  }
}
function renderSaveDir(info) {
  if (!info) return;
  state.saveStatus = info;
  const box = $('#save-dir-box'); const current = $('#save-dir-current'); const hint = $('#save-dir-hint');
  current.textContent = info.save_dir || '(未设置)';
  const found = info.exists && info.has_saves;
  current.className = 'sd-path ' + (found ? 'ok' : (info.exists ? 'warn' : 'bad'));
  const input = $('#save-dir-input'); if (input) input.value = info.save_dir || '';
  const applyBtn = $('#save-dir-apply'); const detectBtn = $('#save-dir-detect');
  if (info.env_locked) {
    hint.innerHTML = '当前存档目录由环境变量 <code>NIMBY_SAVE_DIR</code> 指定，界面内不可修改。';
    if (applyBtn) applyBtn.disabled = true; if (input) input.disabled = true;
  } else {
    if (applyBtn) applyBtn.disabled = false; if (input) input.disabled = false;
    if (found) hint.innerHTML = `已找到 <b>${info.save_count}</b> 份存档、<b>${info.export_count}</b> 份时刻表导出。若你在别的位置存档，可在下方切换目录。`;
    else if (info.exists) hint.innerHTML = '该目录存在，但没有发现 <code>.nimbyrails5</code> 存档或时刻表导出。请确认这是 NIMBY Rails 的存档文件夹，或从下方候选中选择。';
    else hint.innerHTML = '没有自动找到 NIMBY Rails 存档目录。请从下方候选中选择，或手动粘贴路径。<br>默认存档目录通常为 <code>Saved Games/Weird and Wry/NIMBY Rails</code>；游戏时刻表数据需先在游戏内导出，工具箱不会自动生成。';
  }
  const cands = (info.candidates || []).filter(c => c.exists || c.has_saves);
  const wrap = $('#save-dir-cands');
  if (!cands.length) { wrap.innerHTML = ''; }
  else {
    wrap.innerHTML = '<p class="cands-title">检测到的候选目录：</p>' + cands.map(c =>
      `<button class="cand-row${c.has_saves ? ' has' : ''}" data-path="${escapeHtml(c.path)}" ${info.env_locked ? 'disabled' : ''}>
        <span class="cand-dot"></span><span class="cand-path">${escapeHtml(c.path)}</span>
        <span class="cand-tag">${c.has_saves ? '有存档' : '空目录'}</span></button>`).join('');
    wrap.querySelectorAll('.cand-row').forEach(btn => btn.addEventListener('click', () => applySaveDir(btn.dataset.path)));
  }
  // Auto-open the config when nothing usable was found so new users notice it.
  if (!found && !box.dataset.userToggled) box.open = true;
  if (!found) { const sel = $('#save-select'); if (sel && !sel.options.length) sel.innerHTML = '<option value="">未找到存档，请先设置存档目录</option>'; }
}
async function applySaveDir(path) {
  if (!path || !path.trim()) { toast('请填写存档目录路径', true); return; }
  try {
    const res = await api('/api/config/save-dir', { method: 'POST', body: JSON.stringify({ path: path.trim() }) });
    state.bootstrap.files=res.files;
    setOptions($('#save-select'), res.files.saves); setOptions($('#export-select'), res.files.exports); setCompareOptions(res.files.exports); refreshOutputNames();
    $('#save-select').dispatchEvent(new Event('change'));
    renderSaveDir(res.save_status);
    window.resetLiveFiles?.(res.files);
    toast(res.save_status.has_saves ? `已切换存档目录，找到 ${res.save_status.save_count} 份存档` : '已切换目录，但该目录暂无存档', !res.save_status.has_saves);
  } catch (e) { toast(e.message, true); }
}
function renderAnalysis(a) {
  clearExportResults(true);
  state.analysis = a;
  const matched = a.compatible_schedule_count === a.expected_schedule_count && a.located_train_count === a.train_count;
  for(const id of ['add-extension','remove-extension','migrate-button','binder-write-garage']) $('#'+id).disabled=!matched||!a.game_version?.safe_to_write;
  refreshHeadways();
  const gv = a.game_version || {};
  const gvClass = { supported: 'ok', compatible: 'ok', newer: 'warn', unknown: 'warn', outdated: 'bad' }[gv.status] || 'ok';
  const gvChip = `<span class="ver-chip ${gvClass}" title="${escapeHtml(gv.note || '')}">${escapeHtml(gv.save_release ? `存档 ${gv.save_release} · ` : '')}model ${gv.model_version ?? '未知'} · ${gv.safe_to_write ? '格式已验证' : '仅只读检查'}</span>`;
  $('#health-summary').innerHTML = `<div class="health-wrap"><div class="health-ring" style="--score:${a.health_score}"><div><b>${a.health_score}</b><small>/ 100</small></div></div><div class="health-copy"><strong>${matched ? '时刻表与列车结构匹配' : '文件不匹配'}</strong><p>${a.compatible_schedule_count}/${a.expected_schedule_count} 张时刻表<br>${a.located_train_count}/${a.train_count} 列车已核对</p>${gvChip}</div></div>`;
  state.gameVersion = gv;
  if (gv.status === 'newer' || gv.status === 'unknown' || gv.status === 'outdated') toast(gv.note, gv.status !== 'newer');
  const metrics = [
    ['时刻表', a.schedule_count, '张'], ['列车', a.train_count, '列'], ['严重问题', a.severity_counts.critical, '项'], ['车库扩展', a.garage_enabled_total, '列车']
  ];
  $('#metric-grid').innerHTML = metrics.map(x => `<div class="metric-card"><small>${x[0]}</small><b>${x[1]}</b><em>${x[2]}</em></div>`).join(''); $('#metric-grid').hidden = false;
  $('#finding-count').textContent = a.findings.length; $('#findings-panel').hidden = false;
  $('#finding-list').innerHTML = renderFindingGroups(a.findings);
  renderPairs(a.suggested_pairs || []); renderSchedules(a.health_schedules || []); renderRepairTasks(a);
  renderAnalytics(a); renderRecoverTargets(a);
  toast(matched ? `体检完成：${a.expected_schedule_count} 张表与 ${a.train_count} 列车全部匹配` : '体检发现文件不匹配，请重新选择同一存档导出的 JSON', !matched);
}
function renderAnalytics(a) {
  const an = a.analytics; if (!an) return;
  const kpi = [
    ['时刻表', a.schedule_count, '张'], ['班次', an.total_shifts, '个'], ['列车', an.unique_train_count, '列'],
    ['总运行段', an.total_runs.toLocaleString(), '段'], ['载客时刻表', an.service_schedule_count, '张'], ['车库时刻表', an.depot_schedule_count, '张'],
    ['最早发车', secToClock(an.earliest_service_seconds), ''], ['最晚发车', secToClock(an.latest_service_seconds), ''],
  ];
  $('#analytics-kpi').innerHTML = kpi.map(x => `<div class="metric-card"><small>${x[0]}</small><b>${x[1]}</b><em>${x[2]}</em></div>`).join('');
  $('#analytics-panel').hidden = false;
  drawAnalyticsList();
}
function analyticsRows() {
  const a = state.analysis; if (!a) return [];
  return (a.health_schedules || []).map(s => {
    const o = s.operations || {};
    return { name: s.name, risk: s.risk_level || 'good', shifts: s.shift_count || 0, trains: s.train_count || 0,
      service_line: o.service_line || '', start: o.service_start_seconds, end: o.service_end_seconds,
      headway_median: o.headway_median_seconds, headway_min: o.headway_min_seconds, phase: o.phase_status,
      days: o.service_day_count || 0, day_names: o.service_day_names || [], runs: o.run_total || 0,
      depot_lines: o.depot_line_count || 0, findings: s.findings || [] };
  });
}
function headwayText(sec) {
  if (sec == null) return '—';
  const m = sec / 60;
  return m >= 1 ? `${(Math.round(m * 10) / 10)} 分` : `${Math.round(sec)} 秒`;
}
function durText(sec) {
  sec = Math.round(sec || 0);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const mm = String(m).padStart(2, '0'), ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}
function renderLineTimetable(r) {
  state.lineTimetable = r;
  ttdPopulateLines(r.routes || []);
  const wrap = $('#timetable-lines');
  const routes = r.routes || [];
  if (!routes.length) { wrap.innerHTML = '<div class="placeholder">未从存档读到任何带计时的线路模板。</div>'; return; }
  wrap.innerHTML = routes.map((t, i) => {
    const rows = t.stops.map(s => `<tr><td>${escapeHtml(s.station)}</td><td>${durText(s.arrival)}</td><td>${durText(s.departure)}</td><td>${s.dwell}s</td></tr>`).join('');
    return `<details class="tt-line"${i === 0 ? ' open' : ''}><summary><i class="ov-swatch" style="background:${lineColor(t.color)}"></i><strong>${escapeHtml(t.name)}</strong><span>${t.stop_count} 站</span><span>运行 ${durText(t.cycle_seconds)}</span></summary>`
      + `<div class="tt-scroll"><table class="tt-table"><thead><tr><th>车站</th><th>到达</th><th>发车</th><th>停站</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
  }).join('');
  toast(`逐站时刻直读完成：${routes.length} 条线路模板`);
}
function renderOpsAnalyze(r) {
  state.opsAnalyze = r;
  const sum = $('#ops-summary'), wrap = $('#ops-lines');
  const routes = r.routes || [];
  const s = r.summary || {};
  const rec = r.reconciliation;
  const hasPlan = routes.some(x => x.plan);
  const recCard = rec
    ? `<div class="metric-card"><small>对账中位误差</small><b>${rec.headway_error_median_pct ?? '—'}%</b><em>10%内 ${rec.within_10pct}/${rec.matched_routes}</em></div>`
    : '';
  sum.innerHTML = `<div class="metric-grid">`
    + `<div class="metric-card"><small>可估算线路</small><b>${s.route_count || 0}</b><em>条</em></div>`
    + `<div class="metric-card"><small>班距中位(估算)</small><b>${headwayText(s.headway_estimate_median_seconds || 0)}</b><em>h≈T/N</em></div>`
    + `<div class="metric-card"><small>分配列车合计</small><b>${s.total_assigned_trains || 0}</b><em>列</em></div>`
    + recCard + `</div>`;
  if (!routes.length) { wrap.innerHTML = '<div class="placeholder">未从存档读到可估算的载客线路（需同时读到模板时长与分配车数）。</div>'; return; }
  const head = `<tr><th>线路</th><th>车数N</th><th>模板/推算时长T</th><th>班距(估算)</th>`
    + (rec ? `<th>班距(游戏导出)</th><th>误差</th>` : '')
    + (hasPlan ? `<th>目标→所需车</th>` : '') + `</tr>`;
  const body = routes.map(t => {
    const errCls = t.headway_error_pct == null ? '' : (t.headway_error_pct <= 10 ? 'ok' : (t.headway_error_pct <= 20 ? 'warn' : 'bad'));
    let row = `<tr><td><i class="ov-swatch" style="background:${lineColor(t.color)}"></i>${escapeHtml(t.name)}</td>`
      + `<td>${t.train_count}</td><td>${headwayText(t.cycle_seconds)}</td>`
      + `<td><strong>${headwayText(t.headway_estimate_seconds)}</strong></td>`;
    if (rec) row += `<td>${t.headway_real_seconds != null ? headwayText(t.headway_real_seconds) : '—'}</td>`
      + `<td>${t.headway_error_pct != null ? `<span class="hw-delta ${errCls}">${t.headway_error_pct}%</span>` : '—'}</td>`;
    if (hasPlan) {
      const p = t.plan;
      const d = p && p.delta_trains;
      const dTxt = d == null ? '—' : (d > 0 ? `加 ${d}` : (d < 0 ? `减 ${-d}` : '不变'));
      const dCls = d > 0 ? 'bad' : (d < 0 ? 'warn' : 'ok');
      row += `<td>${p ? `<strong>${p.required_train_count}</strong> <span class="hw-delta ${dCls}">${dTxt}</span>` : '—'}</td>`;
    }
    return row + '</tr>';
  }).join('');
  wrap.innerHTML = `<div class="tt-scroll"><table class="tt-table"><thead>${head}</thead><tbody>${body}</tbody></table></div>`;
  toast(`存档直读运营估算完成：${routes.length} 条线路` + (rec ? `，中位误差 ${rec.headway_error_median_pct}%` : ''));
}
function drawAnalyticsList() {
  const q = ($('#analytics-search').value || '').trim().toLowerCase();
  const filter = $('#analytics-filter').value;
  let rows = analyticsRows();
  if (q) rows = rows.filter(r => r.name.toLowerCase().includes(q) || (r.service_line || '').toLowerCase().includes(q));
  if (filter === 'critical') rows = rows.filter(r => r.risk === 'critical');
  else if (filter === 'warning') rows = rows.filter(r => r.risk === 'warning');
  else if (filter === 'good') rows = rows.filter(r => r.risk === 'good');
  else if (filter === 'issues') rows = rows.filter(r => r.risk !== 'good');
  const rank = { critical: 0, warning: 1, info: 2, good: 3 };
  rows.sort((x, y) => (rank[x.risk] - rank[y.risk]) || (y.runs - x.runs));
  if (!rows.length) { $('#analytics-list').innerHTML = '<div class="placeholder">没有匹配的时刻表。</div>'; return; }
  $('#analytics-list').innerHTML = rows.map(r => {
    const win = (r.start === null || r.start === undefined) ? '无运行段' : `${secToClock(r.start)}–${secToClock(r.end)}`;
    const findingsHtml = r.findings.length ? r.findings.map(f => `<div class="finding ${f.severity}"><div><strong>${escapeHtml(f.title)}</strong><small>${escapeHtml(f.action || f.detail)}</small></div></div>`).join('') : '<div class="placeholder">该时刻表没有诊断问题。</div>';
    return `<details class="analytics-row ${r.risk}"><summary>
      <span class="a-name"><span class="risk-dot ${r.risk}"></span>${escapeHtml(r.name)}</span>
      <span class="a-cell">${r.shifts} 班 / ${r.trains} 车</span>
      <span class="a-cell">${win}</span>
      <span class="a-cell">班距 ${minutesText(r.headway_median)}</span>
      <span class="a-cell">${r.days}/7 天</span>
      <span class="a-cell">${r.runs.toLocaleString()} 段</span>
    </summary><div class="analytics-detail">
      <div class="a-detail-grid">
        <div><small>载客主线路</small><b>${escapeHtml(r.service_line || '—')}</b></div>
        <div><small>相位</small><b>${({good:'均匀',warning:'部分重叠',critical:'全部同点',not_applicable:'不适用',insufficient_data:'样本不足'}[r.phase] || r.phase || '—')}</b></div>
        <div><small>最小班距</small><b>${minutesText(r.headway_min)}</b></div>
        <div><small>车库线路</small><b>${r.depot_lines} 条</b></div>
        <div><small>覆盖</small><b>${r.day_names.length ? r.day_names.join(' ') : '—'}</b></div>
      </div>
      ${findingsHtml}
    </div></details>`;
  }).join('');
}
function exportReport(kind) {
  const a = state.analysis; if (!a) { toast('请先完成体检', true); return; }
  const rows = analyticsRows();
  const stamp = timestamp();
  let blob, filename;
  if (kind === 'csv') {
    const header = ['时刻表', '风险', '班次', '列车', '主线路', '最早发车', '最晚发车', '班距中位数(分)', '最小班距(分)', '覆盖天数', '运行段', '车库线路'];
    const csvRows = rows.map(r => [r.name, RISK_LABELS[r.risk] || r.risk, r.shifts, r.trains, r.service_line,
      secToClock(r.start), secToClock(r.end), r.headway_median != null ? (r.headway_median / 60).toFixed(1) : '',
      r.headway_min != null ? (r.headway_min / 60).toFixed(1) : '', r.days, r.runs, r.depot_lines]);
    const esc = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const csv = '\ufeff' + [header, ...csvRows].map(line => line.map(esc).join(',')).join('\r\n');
    blob = new Blob([csv], { type: 'text/csv;charset=utf-8' }); filename = `运营报告_${stamp}.csv`;
  } else {
    blob = new Blob([JSON.stringify({ generated: new Date().toISOString(), export: a.export, health_score: a.health_score, analytics: a.analytics, schedules: rows }, null, 2)], { type: 'application/json' });
    filename = `运营报告_${stamp}.json`;
  }
  const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = filename;
  document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 500);
  toast(`已导出 ${filename}`);
}
function renderRecoverTargets(a) {
  const targets = (a.health_schedules || []).filter(s => s.is_blank_template);
  const sel = $('#recover-target');
  sel.innerHTML = targets.length
    ? targets.map(s => `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}${(s.lines || []).length ? ' · ' + escapeHtml((s.lines || []).slice(0, 2).join('、')) : ''}</option>`).join('')
    : '<option value="">没有可恢复的空白模板</option>';
  $('#find-reference-btn').disabled = !targets.length||!a.game_version?.safe_to_write||a.compatible_schedule_count!==a.expected_schedule_count||a.located_train_count!==a.train_count;
  $('#reference-list').innerHTML = '<div class="placeholder">选择目标模板后点“自动查找历史车队”。</div>';
  state.reference = null; $('#recover-btn').disabled = true;
  $('#recover-output').value = outputPath('Recovery');
}
function renderReference(result) {
  if(result.target!==$('#recover-target').value)return;
  const list = result.candidates || [];
  state.reference = null; $('#recover-btn').disabled = true;
  if (!list.length) { $('#reference-list').innerHTML = '<div class="placeholder">没有找到匹配的历史车队。</div>'; return; }
  $('#reference-list').innerHTML = list.map((c, i) => {
    const when = c.export_modified_timestamp ? new Date(c.export_modified_timestamp * 1000).toLocaleString() : '';
    const file = (c.export || '').split(/[\\/]/).pop();
    return `<label class="pair-card"><input class="reference-check" type="radio" name="reference-pick" data-index="${i}" ${i === 0 ? 'checked' : ''}><div><div class="pair-route"><span>${escapeHtml(c.source)}</span><i></i><span>${escapeHtml(result.target)}</span></div><small>${escapeHtml(c.reason)} · ${c.train_count} 列车 · ${escapeHtml(file)} · ${escapeHtml(when)}</small></div><span class="confidence">匹配 ${c.score}</span></label>`;
  }).join('');
  state.referenceCandidates = list;
  const pick = (i) => { const c = state.referenceCandidates[i]; state.reference = { export: c.export, source: c.source, target:result.target }; $('#recover-btn').disabled = false; };
  pick(0);
  $$('.reference-check').forEach(el => el.addEventListener('change', () => pick(+el.dataset.index)));
  toast(`找到 ${list.length} 个候选历史车队，最佳：${result.best.source}`);
}
function renderFindingGroups(findings) {
  if (!findings.length) return '<div class="placeholder">没有需要处理的问题，全部检查通过。</div>';
  const groups = [['critical', '严重问题'], ['warning', '需要注意'], ['info', '提示']];
  const findingCard = f => `<div class="finding ${f.severity}"><div><strong>${escapeHtml(f.title)}</strong><small>${escapeHtml(f.action || f.detail)}</small></div><span class="schedule-name">${escapeHtml(f.schedule || '全局检查')}</span></div>`;
  return groups.map(([sev, label]) => {
    const rows = findings.filter(f => f.severity === sev);
    if (!rows.length) return '';
    return `<div class="finding-group-title ${sev}">${label} <span>${rows.length}</span></div>` + rows.map(findingCard).join('');
  }).join('');
}
function renderRepairTasks(a) {
  const tasks = a.repair_tasks || [];
  const matched = a.compatible_schedule_count === a.expected_schedule_count && a.located_train_count === a.train_count;
  $('#repair-count').textContent = tasks.length;
  $('#repair-panel').hidden = tasks.length === 0;
  if (!tasks.length) return;
  $('#repair-list').innerHTML = tasks.map(t => `<label class="schedule-option"><input class="repair-check" type="checkbox" data-repair-type="${escapeHtml(t.type)}" data-repair-value="${escapeHtml(t.type === 'retire_overlap' ? t.pair : t.schedule)}" ${t.selected_by_default ? 'checked' : ''}><span><strong>${escapeHtml(t.label)}</strong><small>解决：${escapeHtml((t.resolves || []).join('、'))}</small></span></label>`).join('');
  refreshOutputNames();
  const btn = $('#fix-button');
  btn.disabled = !matched||!a.game_version?.safe_to_write;
  btn.title = matched ? '' : '存档与导出未完全匹配，请先解决“文件不匹配”再修复';
}
function renderPairs(pairs) {
  $('#pair-count').textContent = pairs.length;
  $('#pair-list').innerHTML = pairs.length ? pairs.map((p, i) => `<label class="pair-card"><input class="pair-check" type="checkbox" data-pair="${escapeHtml(`${p.source}::${p.target}`)}" ${p.ready ? 'checked' : 'disabled'}><div><div class="pair-route"><span>${escapeHtml(p.source)}</span><i></i><span>${escapeHtml(p.target)}</span></div><small>${escapeHtml(p.reason)} · ${p.fleet_size} 列车</small></div><span class="confidence">${escapeHtml(p.confidence)}</span></label>`).join('') : '<div class="placeholder">没有找到可直接执行的迁移方案。</div>';
}
function renderSchedules(schedules) {
  const usable = schedules.filter(x => x.train_count > 0);
  $('#schedule-list').innerHTML = usable.length ? usable.map(s => `<label class="schedule-option"><input class="schedule-check" type="checkbox" value="${escapeHtml(s.name)}"><span><strong>${escapeHtml(s.name)}</strong><small>${s.train_count} 列车 · 已启用 ${s.garage_enabled}</small></span></label>`).join('') : '<div class="placeholder">没有可配置的车队。</div>';
}
function renderCleanup() {
  const c = state.cleanup; if (!c) return;
  $('#cleanup-summary').innerHTML = `<div class="clean-stat"><small>已核验工具副本</small><b>${c.completed_copy_count}</b></div><div class="clean-stat"><small>按数量保留的副本</small><b>${c.protected_copy_count}</b></div><div class="clean-stat"><small>可清理组</small><b>${c.candidate_count}</b></div><div class="clean-stat"><small>候选文件大小（回收站仍占空间）</small><b>${formatBytes(c.candidate_bytes)}</b></div>`;
  $('#cleanup-list').innerHTML = c.targets.length ? c.targets.map((x,i) => `<label class="cleanup-item"><input type="checkbox" class="cleanup-select" data-clean-index="${i}"><div><strong>${escapeHtml(x.name)}</strong><small>${escapeHtml(x.reason)}</small><small>${escapeHtml(x.path)}</small></div><span>${formatBytes(x.bytes)}</span></label>`).join('') : '<div class="placeholder">没有符合当前规则的文件。缺少记录、已改写、当前选中或永久保留的文件会跳过；至少保留每组最新文件。</div>';
  $('#cleanup-protection').innerHTML = (c.copies || []).map(x => `<label class="cleanup-item"><input type="checkbox" data-protect-copy="${escapeHtml(x.name)}" ${x.pinned ? 'checked' : ''}><span><strong>${escapeHtml(x.name)}</strong><small>按文件名推断来源 · ${escapeHtml(x.source_name||'—')}${x.manual_only?' · 仅手动清理':''}</small><small>${x.pinned ? '永久保留' : x.eligible ? '内容与生成记录一致，可按规则清理' : '记录缺失或内容已改变，自动跳过'}</small></span></label>`).join('') || '<p>没有识别到工具副本。</p>';
  $('#cleanup-explanation').textContent = (state.cleanMode === 'compact' ? `立即瘦身：每组保留最新 ${c.keep} 份，其余不按天数过滤。` : `按天数：每组保留最新 ${c.keep} 份，只列出超过 ${c.days} 天的额外文件。`) + ' 超过 1 小时的工具临时文件单独列出；只移走勾选项，导出 JSON 不参与启动自动清理。';
  syncCleanupSelection();
}

function cleanupOptions(){
  return {days:+$('#cleanup-days').value,keep:+$('#cleanup-keep').value,compact:state.cleanMode==='compact',
    include_maps:$('#cleanup-maps').checked,include_timetables:$('#cleanup-timetables').checked,
    protected_paths:[...new Set(['#save-select','#export-select','#compare-before','#compare-after','#netdiff-before','#netdiff-after'].map(id=>$(id)?.value).filter(Boolean))].sort()};
}
function cleanupChosen(){return $$('.cleanup-select:checked').map(box=>state.cleanup?.targets[Number(box.dataset.cleanIndex)]).filter(Boolean);}
function syncCleanupSelection(){
  $('#execute-cleanup').disabled=!!state.cleanupBusy||!!state.taskActive||!cleanupChosen().length||state.cleanupSignature!==JSON.stringify(cleanupOptions());
}
function invalidateCleanup(){state.cleanupSignature=null;$('#execute-cleanup').disabled=true;$('#cleanup-explanation').textContent='清理选项或当前选中文件改变，请刷新清理预览。';}
document.addEventListener('change',event=>{if(event.target.classList?.contains('cleanup-select'))syncCleanupSelection();});
document.addEventListener('change', async event => {
  const name = event.target.dataset?.protectCopy;
  if (!name) return;
  const checked = event.target.checked;
  event.target.disabled = true;
  try {
    await api('/api/cleanup/protect', {method:'POST', body:JSON.stringify({name, protected:checked})});
    await updateCleanupPreview(); toast(checked ? '已永久保留此副本' : '已取消永久保留；未执行清理');
  } catch(error) {event.target.checked = !checked; toast(error.message,true);}
  finally {event.target.disabled=false;}
});
function renderRoadmap(items) {
  const labels = {available:'已可用',next:'下一阶段',planned:'已规划',research:'研究阶段'};
  $('#roadmap-list').innerHTML = items.map(x => `<article class="road-item ${x.status}"><div class="road-rank">${x.rank}</div><div><h3>${escapeHtml(x.name)}</h3><p>${escapeHtml(x.detail)}</p></div><span class="road-status">${labels[x.status]}</span></article>`).join('');
}
function renderInventory(result) {
  const summary = $('#inventory-summary');
  summary.className = 'metric-grid'; summary.hidden = false;
  summary.innerHTML = [
    ['导出份数', (result.exports || []).length, '份'],
    ['并行进程', result.workers_used, '个'],
    ['总耗时', `${result.elapsed_seconds}`, '秒'],
    ['逻辑核心', result.logical_cpu_count, '个'],
  ].map(x => `<div class="metric-card"><small>${x[0]}</small><b>${x[1]}</b><em>${x[2]}</em></div>`).join('');
  const rows = result.exports || [];
  $('#inventory-list').innerHTML = rows.length ? rows.map(r => {
    if (!r.ok) return `<div class="cleanup-item"><div><strong>${escapeHtml(r.name)}</strong><small class="danger-text">读取失败：${escapeHtml(r.error || '未知错误')}</small></div><span>${r.elapsed_seconds}s</span></div>`;
    const crit = r.severity_counts?.critical || 0, warn = r.severity_counts?.warning || 0;
    const critNames = (r.critical_schedules || []).length ? ` · 严重表：${escapeHtml(r.critical_schedules.slice(0,3).join('、'))}${r.critical_schedules.length>3?'…':''}` : '';
    return `<div class="cleanup-item"><div><strong>${escapeHtml(r.name)}</strong><small>健康 ${r.health_score} · 严重 ${crit} · 提醒 ${warn} · 来源 ${r.source_count} · 空白模板 ${r.blank_template_count} · ${formatBytes(r.file_size)}${critNames}</small></div><span class="health-pill h${r.health_score>=90?'good':r.health_score>=70?'warn':'bad'}">${r.health_score}</span></div>`;
  }).join('') : '<div class="placeholder">目录中没有历史导出。</div>';
  toast(`盘点完成：${rows.length} 份导出，用 ${result.workers_used} 个进程耗时 ${result.elapsed_seconds}s`);
}
function changeLabel(change) { return { added:'新增', removed:'删除', modified:'修改' }[change] || change; }
function renderCompare(result) {
  const grid = `<div class="metric-grid"><div class="metric-card"><small>较早健康</small><b>${result.before_health_score}</b><em>分</em></div><div class="metric-card"><small>较新健康</small><b>${result.after_health_score}</b><em>分</em></div><div class="metric-card"><small>变化时刻表</small><b>${result.change_count}</b><em>张</em></div><div class="metric-card"><small>新增/解决问题</small><b>${(result.new_findings||[]).length}/${(result.resolved_findings||[]).length}</b><em>项</em></div></div>`;
  const changes = (result.changes || []).map(c => {
    let detail = '';
    if (c.change === 'modified' && c.fields) {
      detail = Object.entries(c.fields).map(([k,v]) => `${escapeHtml(k)}: ${escapeHtml(JSON.stringify(v.before))} → ${escapeHtml(JSON.stringify(v.after))}`).join(' ; ');
    }
    return `<div class="cleanup-item"><div><strong>${escapeHtml(c.schedule)}</strong><small>${detail || '—'}</small></div><span class="change-tag ${c.change}">${changeLabel(c.change)}</span></div>`;
  }).join('') || '<div class="placeholder">两份导出的时刻表结构一致。</div>';
  const findingsBlock = (title, list, cls) => (list && list.length) ? `<div class="plan-section-title">${title}</div>` + list.map(f => `<div class="finding ${cls}"><div><strong>${escapeHtml(f.title)}</strong><small>${escapeHtml(f.schedule || '全局')}</small></div><span class="schedule-name">${escapeHtml(f.code)}</span></div>`).join('') : '';
  $('#compare-result').innerHTML = grid + `<div class="plan-section-title">时刻表变化</div>` + changes
    + findingsBlock('新增的问题', result.new_findings, 'critical')
    + findingsBlock('已解决的问题', result.resolved_findings, 'info');
  toast(`对比完成：${result.change_count} 张时刻表有变化`);
}
function parseClock(value) { const [h,m]=value.split(':').map(Number); if(!Number.isFinite(h)||!Number.isFinite(m))throw new Error(`时间格式无效：${value}`); return h*60+m; }
function clockText(minutes) { const normalized=((Math.round(minutes)%1440)+1440)%1440; return `${String(Math.floor(normalized/60)).padStart(2,'0')}:${String(normalized%60).padStart(2,'0')}`; }
function parseWindows(value) {
  return value.split(/[,，]/).map(x=>x.trim()).filter(Boolean).map(x=>{const parts=x.split('-').map(y=>y.trim());if(parts.length!==2)throw new Error(`高峰时段格式无效：${x}`);let start=parseClock(parts[0]),end=parseClock(parts[1]);if(end<=start)end+=1440;return [start,end];});
}
function isPeakMinute(minute, windows) { const dayMinute=((minute%1440)+1440)%1440; return windows.some(([s,e])=>{if(e<=1440)return dayMinute>=s&&dayMinute<e;return dayMinute>=s||dayMinute<e-1440;}); }
function clearOffsetPlan(){
  state.plan=state.planCopy=null;
  $('#planner-results').textContent='请按当前参数计算方案';
  $('#export-plan').disabled=true;
}
function calculatePlan() {
  clearOffsetPlan();
  try {
    const name=$('#plan-name').value.trim()||'未命名方案'; let first=parseClock($('#plan-first').value),last=parseClock($('#plan-last').value);if(last<=first)last+=1440;
    const cycle=Number($('#plan-cycle').value),peak=Number($('#plan-peak').value),offpeak=Number($('#plan-offpeak').value),phase=Number($('#plan-phase').value)||0,windows=parseWindows($('#plan-windows').value);
    if([cycle,peak,offpeak].some(x=>!Number.isFinite(x)||x<=0))throw new Error('循环时间和班距必须大于 0');
    const departures=[];let minute=first+phase;let guard=0;while(minute<=last&&guard++<10000){const peakNow=isPeakMinute(minute,windows);departures.push({minute,peak:peakNow,time:clockText(minute)});minute+=peakNow?peak:offpeak;}
    const peakFleet=Math.ceil(cycle/peak),offpeakFleet=Math.ceil(cycle/offpeak);
    const fleet=Math.max(peakFleet,offpeakFleet);const spacing=cycle/fleet;const phases=Array.from({length:fleet},(_,i)=>i*spacing);
    const peakCount=departures.filter(x=>x.peak).length;
    state.plan={name,first:clockText(first),last:clockText(last),cycle_minutes:cycle,peak_headway_minutes:peak,offpeak_headway_minutes:offpeak,peak_windows:$('#plan-windows').value,phase_start_minutes:phase,minimum_fleet:fleet,peak_fleet:peakFleet,offpeak_fleet:offpeakFleet,uniform_phase_spacing_minutes:spacing,phase_offsets_minutes:phases,departure_count:departures.length,peak_departure_count:peakCount,departures};
    const phaseText=phases.map(x=>x.toFixed(1)).join(', ');
    const departureText=departures.map(x=>x.time).join(', ');
    state.planCopy={phases:phaseText,departures:departureText};
    $('#export-plan').disabled=false;
    $('#planner-results').innerHTML=`<div class="plan-stat-grid"><div class="plan-stat"><small>全天发车</small><b>${departures.length}</b><em>其中高峰 ${peakCount}</em></div><div class="plan-stat"><small>高峰最低配车</small><b>${peakFleet} 列</b><em>平峰 ${offpeakFleet} 列</em></div><div class="plan-stat"><small>均匀发车偏移</small><b>${spacing.toFixed(1)} 分</b><em>共 ${fleet} 列</em></div></div><div class="plan-section-title">发车序列 <button class="text-button mini" data-icon="copy" data-copy="departures">复制</button></div><div class="departure-cloud">${departures.map(x=>`<span class="departure ${x.peak?'peak':''}">${x.time}</span>`).join('')}</div><div class="plan-section-title">${fleet} 列车的逐车发车偏移（分钟） <button class="text-button mini" data-icon="copy" data-copy="phases">复制</button></div><div class="phase-table">${phases.map((x,i)=>`<span>${String(i+1).padStart(2,'0')} · +${x.toFixed(1)}</span>`).join('')}</div><p class="plan-note">配车按“完整循环 ÷ 班距”向上取整：高峰班距更密所以需要更多车。实际运营建议另加备用车，并在游戏中用模板的真实运行时间复核。这些偏移用于同一循环的错峰发车，需核对游戏指令及偏移组后使用。</p>`;
    window.ToolkitIcons?.mount($('#planner-results'));
  } catch(e){toast(e.message,true);}
}

function mapScopedLines() {
  return scopedMapLines(state.network?.lines||[],state.mapTags);
}
function renderMapTagOptions() {
  const index=state.mapTags;
  if(!index)return;
  const query=$('#map-tag-search').value.trim().toLocaleLowerCase().split(/\s+/);
  const matches=index.options.filter(item=>query.every(word=>(item.label+' '+item.id).toLocaleLowerCase().includes(word)));
  $('#map-tag-options').innerHTML=matches.map(item=>{
    const count=index.descendants?item.total:item.exact;
    return `<label><input type="checkbox" value="${escapeHtml(item.id)}" ${index.selected.has(item.id)?'checked':''}><span>${escapeHtml(item.label)}</span><small>${count}</small></label>`;
  }).join('')||'<div class="placeholder">没有匹配的标签</div>';
}
function renderMapTagSummary() {
  const index=state.mapTags;
  const count=index.options.length,active=index.selected.size;
  const empty=!count||index.options.every(item=>item.id==='!unknown');
  $('#map-tag-panel').hidden=!state.network.lines.length;
  $('#map-tag-expand').disabled=empty;
  $('#map-tag-reset').hidden=empty;
  $('#map-tag-picker').hidden=empty||$('#map-tag-expand').getAttribute('aria-expanded')==='false';
  $('#map-tag-summary').textContent=empty?'未读到线路标签，可手动勾选线路。':
    active?`已选 ${active} 项 · 范围内 ${mapScopedLines().length} 条线路`:`全部线路 · ${count} 个筛选项`;
  $('#map-tag-active').innerHTML=[...index.selected].map(id=>
    `<button type="button" value="${escapeHtml(id)}">${escapeHtml(index.entries.get(id).label)} ×</button>`).join('');
}
function updateMapTagScope(initial=false) {
  renderMapTagSummary();
  renderMapLineList();
  if(initial)drawTransitMap();else queueMapSelection();
}
function resetMapTagFilter(initial=false) {
  const index=state.mapTags;
  if(!index)return;
  index.selected.clear();
  $('#map-tag-search').value='';
  $('#map-tag-mode').value=index.mode='any';
  $('#map-tag-descendants').checked=index.descendants=true;
  renderMapTagOptions();
  $('#map-tag-options').scrollTop=0;
  updateMapTagScope(initial);
}
function renderMapData(result) {
  state.mapSvg = null; state.metroLayout = null;
  $('#map-find').value=$('#map-line-search').value='';
  $('#map-only-selected').checked=false;
  $('#map-canvas').innerHTML = '';
  state.mapBranchGroups = Object.create(null);
  state.network = { lines: result.lines || [], stations: result.stations || {} };
  const lines = state.network.lines;
  state.mapSelected = new Set(lines.filter(l => l.stop_count > 1).map(l => String(l.id)));
  state.mapTags=mapTagIndex(lines,result.tags||[]);
  $('#map-tag-expand').setAttribute('aria-expanded','true');
  $('#map-render-panel').hidden=!lines.length;
  $('#map-selection-actions').hidden=!lines.length;
  $('#map-auto-draw').checked=state.mapAutoOverride??true;
  resetMapTagFilter(true);
  if (!lines.length) { $('#map-line-list').innerHTML = '<div class="placeholder">这份导出没有可绘制的线路。</div>'; return; }
  toast(`已载入 ${lines.length} 条线路、${result.station_count} 个车站`);
}
function filterMapLines(lines, stations, selected, query='', order='name-asc', onlySelected=false) {
  const words=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const compare=new Intl.Collator(globalThis.document?.documentElement?.lang || 'en',{numeric:true,sensitivity:'base'}).compare;
  const count=line=>line.stop_count ?? (line.stops || []).length;
  return lines.filter(line=>{
    if(onlySelected&&!selected.has(String(line.id)))return false;
    if(!words.length)return true;
    const text=[line.name,line.code,...(line.stops || []).map(id=>stations[id]?.name || '')].join(' ').toLocaleLowerCase();
    return words.every(word=>text.includes(word));
  }).sort((a,b)=>{
    const names=compare(a.name || '',b.name || '') || compare(String(a.id),String(b.id));
    if(order==='name-desc')return -names;
    if(order==='code-asc')return compare(a.code || a.name || '',b.code || b.name || '') || names;
    if(order==='stops-desc')return count(b)-count(a) || names;
    if(order==='stops-asc')return count(a)-count(b) || names;
    if(order==='selected-first')return Number(selected.has(String(b.id)))-Number(selected.has(String(a.id))) || names;
    return names;
  });
}
function visibleMapLines() {
  return filterMapLines(mapScopedLines(),state.network?.stations || {},state.mapSelected || new Set(),
    $('#map-line-search').value,$('#map-line-sort').value,$('#map-only-selected').checked);
}
function mapSelectionSummary() {
  const scope=mapScopedLines(),selected=scope.reduce((n,l)=>n+Number(state.mapSelected.has(String(l.id))),0);
  $('#map-selection-summary').textContent=`列表 ${state.mapListCount} / ${scope.length} 条 · 范围内已选 ${selected} 条`;
  return scope.length;
}
function renderMapLineList() {
  if(!state.network)return;
  const focused=document.activeElement?.classList.contains('map-line-check')?document.activeElement.value:null;
  const lines=visibleMapLines();
  state.mapListCount=lines.length;
  if(!mapSelectionSummary()){
    $('#map-line-list').innerHTML='<div class="placeholder">没有符合条件的线路。请调整标签或改用“匹配任一标签”。</div>';
    return;
  }
  $('#map-line-list').innerHTML = lines.map(l => {
    const c = lineColor(l.color);
    const service = l.stop_count > 1;
    const branch=state.mapBranchGroups?.[String(l.id)];
    const path=(l.tags||[]).map(id=>state.mapTags.entries.get(String(id)).label).join(' · ');
    const tags=path?`<small class="map-line-tags" title="${escapeHtml(path)}">${escapeHtml(path)}</small>`:'';
    const badge=branch?` · ${branch==='!independent'?'保持独立':`分组：${branch}`}`:'';
    return `<label class="map-line-option"><input class="map-line-check" type="checkbox" value="${escapeHtml(l.id)}" data-service="${service ? 1 : 0}" ${state.mapSelected.has(String(l.id)) ? 'checked' : ''}><span class="line-swatch" style="background:${c}"></span><span><strong>${escapeHtml(l.name)}</strong><small>${escapeHtml(l.code || '')}${l.code ? ' · ' : ''}${l.stop_count} 站${escapeHtml(badge)}</small>${tags}</span></label>`;
  }).join('') || '<div class="placeholder">没有匹配线路。请修改搜索词或关闭“只看已选”；已有勾选不会因此取消。</div>';
  if(focused!==null){const inputs=$$('.map-line-check');(inputs.find(el=>el.value===focused)||inputs[0]||$('#map-line-search')).focus({preventScroll:true});}
}
function selectVisibleMapLines(mode) {
  if(!state.mapSelected)return;
  visibleMapLines().forEach(line=>{
    const id=String(line.id);
    if(mode==='all'||(mode==='service'&&line.stop_count>1))state.mapSelected.add(id);
    else state.mapSelected.delete(id);
  });
  renderMapLineList();queueMapSelection();
}
function selectedMapLines() {
  return mapScopedLines().filter(l => state.mapSelected?.has(String(l.id)));
}
function setMapBranchGroup(mode) {
  const lines=selectedMapLines(),name=$('#map-branch-name').value.trim();
  if(!lines.length)return toast('请先勾选要设置的线路。',true);
  if(mode==='group'&&(lines.length<2||!name||name==='!independent'))return toast('请勾选至少两条分支，并填写有效的分组名称。',true);
  state.mapBranchGroups ||= Object.create(null);
  for(const line of lines){
    if(mode==='auto')delete state.mapBranchGroups[String(line.id)];
    else state.mapBranchGroups[String(line.id)]=mode==='group'?name:'!independent';
  }
  $('#map-merge-branches').checked=true;
  renderMapLineList();drawTransitMap();
  toast(`已设置 ${lines.length} 条线路（包含搜索隐藏的勾选项）。分组只影响地铁线网图。`);
}
// Schematic (octilinear) relaxation: snap every edge to the nearest of 8
// directions with roughly uniform spacing, keeping interchange nodes shared.
// This is a good-enough metro-map approximation, not an exact optimizer.
function octilinearize(raw, lines, usedIds) {
  const edges = [];
  const seen = new Set();
  lines.forEach(l => {
    const seq = l.stops.map(String);
    for (let i = 0; i < seq.length - 1; i++) {
      const a = seq[i], b = seq[i + 1];
      if (a === b || !Object.hasOwn(raw,a) || !Object.hasOwn(raw,b)) continue;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (seen.has(key)) continue;
      seen.add(key); edges.push([a, b]);
    }
  });
  if (!edges.length) return;
  // Normalize so the median edge length becomes ~1 (uniform target spacing).
  const lens = edges.map(([a, b]) => Math.hypot(raw[a].x - raw[b].x, raw[a].y - raw[b].y)).sort((p, q) => p - q);
  const med = lens[Math.floor(lens.length / 2)] || 1e-6;
  usedIds.forEach(id => { raw[id].x /= med; raw[id].y /= med; });
  const QUART = Math.PI / 4;
  for (let iter = 0; iter < 140; iter++) {
    const damping = 0.5 * (1 - iter / 200);
    const acc = {};
    usedIds.forEach(id => { acc[id] = [0, 0, 0]; });
    edges.forEach(([a, b]) => {
      const dx = raw[b].x - raw[a].x, dy = raw[b].y - raw[a].y;
      const snapped = Math.round(Math.atan2(dy, dx) / QUART) * QUART;
      const ux = Math.cos(snapped), uy = Math.sin(snapped);
      const mx = (raw[a].x + raw[b].x) / 2, my = (raw[a].y + raw[b].y) / 2;
      acc[a][0] += mx - ux / 2; acc[a][1] += my - uy / 2; acc[a][2]++;
      acc[b][0] += mx + ux / 2; acc[b][1] += my + uy / 2; acc[b][2]++;
    });
    usedIds.forEach(id => {
      if (!acc[id][2]) return;
      const tx = acc[id][0] / acc[id][2], ty = acc[id][1] / acc[id][2];
      raw[id].x += damping * (tx - raw[id].x);
      raw[id].y += damping * (ty - raw[id].y);
    });
  }
}
// Rough text width: CJK glyphs ~1em, ASCII ~0.56em. Good enough for layout.
function estTextWidth(text, fs) { let u = 0; for (const ch of String(text)) u += (ch.charCodeAt(0) > 255 ? 1 : 0.56); return u * fs; }
function rectsOverlap(a, b) { return !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y); }
function mapStyle() { return $('#map-style')?.value || 'geo'; }
function mapNum(id, def) { const v = parseFloat($('#' + id)?.value); return Number.isFinite(v) ? v : def; }
function mapOpts() {
  return {
    fontSize: Math.max(6, Math.min(40, mapNum('map-fontsize', 11))),
    width: Math.max(600, Math.min(6000, mapNum('map-width', 1400))),
    height: Math.max(400, Math.min(6000, mapNum('map-height', 940))),
    lineWidth: Math.max(1, Math.min(30, mapNum('map-linewidth', 6))),
    dotScale: Math.max(0.3, Math.min(4, mapNum('map-dotscale', 1))),
    gap: Math.max(24, Math.min(200, mapNum('map-gap', 66))),
  };
}
function queueMapSelection() {
  if(!state.network)return;
  clearTimeout(state.mapRedrawTimer);
  state.mapRedrawTimer=null;
  state.mapDirty=true;
  $('#map-apply-selection').disabled=false;
  const auto=$('#map-auto-draw').checked;
  const hint=auto?'停止勾选后自动更新线路图。':'勾选已变更，点“更新线路图”一次绘制。';
  $('#map-draw-hint').textContent=hint;
  $('#map-render-status').textContent=hint;
  if(auto)state.mapRedrawTimer=setTimeout(drawTransitMap,350);
}
function flushMapSelection() {
  if(state.mapDirty||state.mapRedrawTimer)drawTransitMap();
}
function drawTransitMap() {
  clearTimeout(state.mapRedrawTimer);state.mapRedrawTimer=null;
  state.mapDirty=false;
  $('#map-apply-selection').disabled=true;
  const started=performance.now();
  try {
    state.mapRenderStats=null;
    state.mapSvg=null;
    drawTransitMapContent();
    if(state.mapAutoOverride==null && (state.mapDrawnCount>180 || performance.now()-started>650)){
      $('#map-auto-draw').checked=false;
    }
    $('#map-draw-hint').textContent=$('#map-auto-draw').checked?'':
      state.mapAutoOverride==null?'大图已切换为批量勾选，点“更新线路图”即可绘制。':'选好后点“更新线路图”即可绘制。';
    const status=$('#map-render-status');
    if(status)status.textContent=state.mapSvg?`已绘制 ${state.mapDrawnCount} 条运营线路${state.metroLayout?`，显示为 ${state.metroLayout.display_lines.length} 组线路`:''} · ${state.metroLayout?(state.metroLayout.layout==='grid'?'网格布局':state.metroLayout.theme==='atlas'?'铁路总览':'都市地铁'):'线路示意'}。可切换查看比例或导出 SVG。`:$('#map-canvas').textContent;
    if(status&&state.mapSvg&&state.metroLayout?.express_hops)status.textContent+=` 共有 ${state.metroLayout.express_hops} 个区间按快慢车并排绘制。`;
    if(status&&state.mapRenderStats){
      const {shown,hidden,missing}=state.mapRenderStats;
      status.textContent+=` 已标注 ${shown} / ${shown+hidden} 个站名。`;
      if(hidden)status.textContent+=' 密集处保留站点，悬停可看全名。可缩小字号或减少线路。';
      if(missing)status.textContent+=` ${missing} 个站点引用缺坐标，已断开对应连接。`;
    }
    if(status&&state.mapSvg&&state.mapUnnamed&&!$('#map-show-ids').checked)
      status.textContent+=` ${state.mapUnnamed} 个车站缺少名称，已保留站点。可显示编号或从时刻表 JSON 载入站名。`;
  } catch(error) {
    state.mapSvg=null;state.metroLayout=null;
    $('#map-canvas').textContent='这次绘图未完成。请减少所选线路后重试，或将下方错误信息反馈给开发者。';
    const status=$('#map-render-status');if(status)status.textContent=`绘图失败：${error.message}`;
    console.error('Transit map rendering failed',error);toast(`线路图绘制失败：${error.message}`,true);
  } finally {
    $('#map-navigation').hidden=!state.mapSvg;
    for(const sel of ['#map-find-wrap','#map-find-next'])$(sel).hidden=mapStyle()==='strip';
    resetMapFind();
  }
}
function drawTransitMapContent() {
  if (!state.network) {state.mapSvg=null;state.metroLayout=null;$('#map-canvas').textContent='请先从存档或时刻表 JSON 载入线路。';return;}
  const stations = state.network.stations;
  const lines = mapRouteLines(selectedMapLines(),stations).filter(l => l.stops.length >= 2);
  state.mapUnnamed=new Set(lines.flatMap(l=>l.stops).filter(id=>stations[id]&&!mapStationHasName(id,stations[id].name))).size;
  state.mapDrawnCount=lines.length;
  const canvas = $('#map-canvas');
  if (!lines.length) {
    state.mapSvg=null;state.metroLayout=null;
    canvas.innerHTML=mapScopedLines().length?'<div class="placeholder">请至少选择一条有 2 站以上的线路。</div>':
      '<div class="placeholder">没有符合条件的线路。请调整标签或改用“匹配任一标签”。</div>';
    return;
  }
  if (mapStyle() === 'strip') { state.metroLayout=null; drawStripDiagram(lines, stations); applyMapZoom(); return; }
  if (mapStyle() === 'metro') { drawMetroDiagram(lines, stations); applyMapZoom(); return; }
  state.metroLayout = null;
  const graph=metroTopology(lines,stations),usedIds=[...graph.nodes.keys()];
  if(!usedIds.length){state.mapSvg=null;canvas.textContent='所选线路没有可用的车站坐标。';return;}
  const k=Math.cos(usedIds.reduce((sum,id)=>sum+stations[id].lat,0)/usedIds.length*Math.PI/180);
  const schematic=mapStyle()==='schematic',curved=$('#map-curved').checked&&!schematic;
  const raw=Object.fromEntries(usedIds.map(id=>[id,{x:stations[id].lon*k,y:-stations[id].lat}]));
  if(schematic)octilinearize(raw,lines,usedIds);
  const o=mapOpts(),style={font:o.fontSize,line:o.lineWidth,gap:o.gap};
  const plan=mapLabelPlan(graph,lines,style),span=metroBounds(Object.values(raw)),pad=38;
  const scale=Math.min((o.width-2*pad)/(span.w||1e-6),(o.height-2*pad)/(span.h||1e-6));
  // A city centre may occupy a tiny fraction of an intercity map. Use a
  // local stop interval to set detail, with a ceiling for continental saves.
  const lengths=graph.edges.map(({a,b})=>Math.hypot(raw[a].x-raw[b].x,raw[a].y-raw[b].y)).filter(d=>d>0).sort((a,b)=>a-b);
  const typical=lengths[Math.floor(lengths.length*0.32)];
  const limit=Math.max(scale,Math.min(160000,4000*Math.sqrt(usedIds.length))/(Math.max(span.w,span.h)||1));
  const target=typical?Math.max(scale,Math.min(limit,plan.target/typical)):scale;
  const factors=[...new Set([target,Math.min(limit,target*1.6)])];
  const sorted=[...lines].sort((a,b)=>b.stops.length-a.stops.length);
  let positions,paths,placement;
  for(const factor of factors){
    positions={};paths=[];
    for(const [id,node] of graph.nodes){
      positions[id]={x:(raw[id].x-span.x)*factor,y:(raw[id].y-span.y)*factor,r:(node.lines.size>1?6:3.2)*o.dotScale};
    }
    for(const line of sorted){
      let seq=[];
      const finish=()=>{if(seq.length>=2)paths.push({...mapGeoPath(seq,curved),line});seq=[];};
      for(const id of line.stops){
        if(!Object.hasOwn(positions,id)){finish();continue;}
        if(seq.at(-1)!==positions[id])seq.push(positions[id]);
      }
      finish();
    }
    placement=metroPlaceLabels(positions,paths,style,plan,factor===factors.at(-1));
    if(!placement.unplaced.length)break;
  }
  // Reserve a separate legend band. Names at any canvas edge contribute
  // their full measured extents to the exported viewBox.
  const b=mapContentBounds(positions,paths,placement);
  const legend=lines.map(l=>l.name+(l.code?' ('+l.code+')':''));
  const cell=Math.max(180,...legend.map(t=>metroMeasure(t,13,600)+60));
  const W=Math.max(o.width,b.w+2*pad,cell+2*pad);
  const columns=Math.max(1,Math.floor((W-2*pad)/cell));
  const header=40+Math.ceil(lines.length/columns)*26,H=Math.max(o.height,b.h+2*pad+header);
  const svg=metroEl('svg',{xmlns:SVG_NS,class:'transit-svg','data-map-style':mapStyle(),role:'img',viewBox:'0 0 '+W+' '+H});
  svg.appendChild(metroEl('rect',{width:W,height:H,fill:'#fff'}));
  lines.forEach((l,i)=>{
    const x=pad+(i%columns)*(W-2*pad)/columns,y=32+Math.floor(i/columns)*26;
    svg.appendChild(metroEl('rect',{x,y:y-4,width:26,height:8,rx:4,fill:lineColor(l.color)}));
    svg.appendChild(metroEl('text',{x:x+35,y:y+5,'font-family':MAP_FONT,'font-size':13,'font-weight':600,fill:'#152d40'},legend[i]));
  });
  svg.appendChild(metroEl('path',{d:'M'+pad+' '+header+'H'+(W-pad),stroke:'#d7e0e5'}));
  const dx=(W-b.w)/2-b.x,dy=header+(H-header-b.h)/2-b.y;
  const group=metroEl('g',{transform:'translate('+dx+' '+dy+')'});svg.appendChild(group);
  for(const {d,line} of paths){
    const path=metroEl('path',{d,fill:'none',stroke:lineColor(line.color),'stroke-width':o.lineWidth,
      'stroke-linejoin':'round','stroke-linecap':'round','data-line':line.id});
    path.appendChild(metroEl('title',{},line.name));group.appendChild(path);
  }
  for(const [id,node] of graph.nodes){
    const p=positions[id],major=node.lines.size>1;
    const dot=metroEl('circle',{cx:p.x,cy:p.y,r:p.r,fill:major?'#fff':'#102332',stroke:major?'#102332':'#fff',
      'stroke-width':(major?2.4:1.2)*o.dotScale,'data-station':id,'data-transfer':String(major)});
    dot.appendChild(metroEl('title',{},node.name));group.appendChild(dot);
  }
  mapDrawLabels(group,placement);
  state.mapRenderStats.missing=graph.missing;
  canvas.innerHTML='';canvas.appendChild(svg);state.mapSvg=svg;
  applyMapZoom();
}
// Interpolate through each station, limiting the handles to the current
// link so a long express segment cannot curl back over a short local one.
function mapGeoPath(seq,curved) {
  const fmt=p=>p.x.toFixed(2)+' '+p.y.toFixed(2),samples=[seq[0]];
  let d='M'+fmt(seq[0]);
  for(let i=1;i<seq.length;i++){
    const a=seq[i-1],b=seq[i],len=Math.hypot(b.x-a.x,b.y-a.y);
    if(!len)continue;
    if(a.tx===undefined)a.tx=(b.x-a.x)/len;
    if(b.tx===undefined)b.tx=(b.x-a.x)/len;
    if(!curved||seq.length<3){d+=' L'+fmt(b);samples.push(b);continue;}
    const handle=(p,q,r)=>{
      const dx=q.x-r.x,dy=q.y-r.y,k=Math.min(1/6,0.35*len/(Math.hypot(dx,dy)||1));
      return {x:p.x+k*dx,y:p.y+k*dy};
    };
    const c=handle(a,b,seq[i-2]||a),e=handle(b,a,seq[i+1]||b);
    d+=' C'+fmt(c)+' '+fmt(e)+' '+fmt(b);
    const steps=Math.max(6,Math.min(96,Math.ceil(Math.sqrt(len))));
    for(let j=1;j<=steps;j++){
      const t=j/steps,u=1-t;
      samples.push({x:u*u*u*a.x+3*u*u*t*c.x+3*u*t*t*e.x+t*t*t*b.x,y:u*u*u*a.y+3*u*u*t*c.y+3*u*t*t*e.y+t*t*t*b.y});
    }
  }
  return {d,samples};
}
function svgEl(name, attrs) {
  const e = document.createElementNS(SVG_NS, name);
  for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
  return e;
}
// Metro-sticker single-line strip diagram (like the printed line maps at stations).
// One evenly-spaced strip per selected line, with terminus caps, interchange
// rings and transfer badges pulled from the current tag scope. Text uses inline
// attributes so the SVG export stays faithful without external CSS.
function drawStripDiagram(lines, stations) {
  const canvas = $('#map-canvas');
  const vertical = ($('#map-orient')?.value || 'h') === 'v';
  const allLines = mapScopedLines();
  const showIds=$('#map-show-ids').checked;
  const stationText=id=>mapStationHasName(id,stations[id].name)?stations[id].name:showIds?id:'';
  const stationLines = {};
  allLines.forEach(l => [...new Set(l.stops)].forEach(id => { (stationLines[id] || (stationLines[id] = [])).push(l); }));
  const rows = lines.map(l => ({ line: l, stops: l.stops.filter(id => stations[id]) })).filter(r => r.stops.length >= 2);
  if (!rows.length) { canvas.innerHTML = '<div class="placeholder">所选线路的车站缺少坐标。</div>'; return; }
  const maxStops = Math.max(...rows.map(r => r.stops.length));
  const o = mapOpts();
  const FONT = '"Microsoft YaHei UI","Segoe UI",sans-serif';
  const gap = o.gap, dotR = 8 * o.dotScale, stripLW = o.lineWidth * 2, dotSW = 3 * o.dotScale;
  const svg = svgEl('svg', { class: 'transit-svg', xmlns: SVG_NS });

  // Pills size themselves to their text (CJK ~1em, ASCII ~0.58em) so full line
  // codes and station names always fit — nothing is truncated.
  const estWidth = (text, fs) => { let u = 0; for (const ch of String(text)) u += (ch.charCodeAt(0) > 255 ? 1 : 0.58); return u * fs; };
  const pillW = (text, fs) => Math.max(fs * 2, estWidth(text, fs) + fs * 1.2);
  const pill = (cx, cy, text, color, fs, wOverride) => {
    const w = wOverride || pillW(text, fs), h = fs * 1.75, r = h / 2;
    svg.appendChild(svgEl('rect', { x: (cx - w / 2).toFixed(1), y: (cy - h / 2).toFixed(1), width: w.toFixed(1), height: h.toFixed(1), rx: r.toFixed(1), fill: color }));
    const t = svgEl('text', { x: cx.toFixed(1), y: (cy + fs * 0.35).toFixed(1), 'text-anchor': 'middle', 'font-family': FONT, 'font-size': fs, 'font-weight': 800, fill: '#ffffff' });
    t.textContent = text; svg.appendChild(t);
    return w;
  };
  // Interchange badges: every distinct connecting line at the station (deduped by
  // label so identical codes aren't repeated). No cap — the canvas grows to fit.
  const transferBadges = (id, selfId) => {
    const seen = new Set(); const out = [];
    (stationLines[id] || []).forEach(tl => {
      if (tl.id === selfId) return;
      const lab = (tl.code || tl.name || '').trim();
      if (!lab || seen.has(lab)) return; seen.add(lab);
      out.push({ label: lab, color: lineColor(tl.color) });
    });
    return out;
  };
  const lineFS = o.fontSize, badgeFS = Math.max(9, o.fontSize - 3), nameFS = o.fontSize;
  const dot = (cx, cy, term, inter, color) => {
    svg.appendChild(svgEl('circle', { cx: cx.toFixed(1), cy: cy.toFixed(1), r: (term ? dotR + 2 : (inter ? dotR : 5.5 * o.dotScale)).toFixed(1), fill: term ? color : '#ffffff', stroke: color, 'stroke-width': dotSW.toFixed(1) }));
    if (inter) svg.appendChild(svgEl('circle', { cx: cx.toFixed(1), cy: cy.toFixed(1), r: (2.6 * o.dotScale).toFixed(1), fill: color }));
  };
  const badgesFor = {};
  rows.forEach(r => r.stops.forEach(id => { badgesFor[r.line.id + '|' + id] = transferBadges(id, r.line.id); }));
  const lineLabels = rows.map(r => (r.line.code || r.line.name || '').trim());
  const badgeRowW = bs => bs.reduce((s, b) => s + pillW(b.label, badgeFS) + 7, 0);

  let W, H;
  if (!vertical) {
    // Space above each strip for the (angled) full station names, space below for
    // the vertical stack of every transfer badge; horizontal gap widens so a
    // station's badge column never touches its neighbour's.
    const maxNameW = Math.max(...rows.flatMap(r => r.stops.map(id => estWidth(stationText(id), nameFS))));
    const maxBadgeW = Math.max(0, ...rows.flatMap(r => r.stops.flatMap(id => badgesFor[r.line.id + '|' + id].map(b => pillW(b.label, badgeFS)))));
    const maxTransfers = Math.max(0, ...rows.flatMap(r => r.stops.map(id => badgesFor[r.line.id + '|' + id].length)));
    const localGap = Math.max(gap, maxBadgeW + 12);
    const aboveSpace = Math.ceil(Math.sin(0.96) * maxNameW) + 26;   // ~55° angled name height
    const belowSpace = 26 + maxTransfers * (badgeFS * 1.75 + 6) + 12;
    const rowH = aboveSpace + belowSpace + 24;
    const maxLinePillW = Math.max(...lineLabels.map(t => pillW(t, lineFS)));
    const badgeCx = 20 + maxLinePillW / 2;
    const leftPad = 20 + maxLinePillW + 28;
    const rightPad = Math.ceil(Math.cos(0.96) * maxNameW) + 60;
    const topPad = 24;
    W = leftPad + (maxStops - 1) * localGap + rightPad;
    H = topPad + rows.length * rowH + 20;
    svg.setAttribute('viewBox', `0 0 ${W.toFixed(0)} ${H.toFixed(0)}`);
    svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: '#ffffff' }));
    rows.forEach((r, ri) => {
      const color = lineColor(r.line.color);
      const yMid = topPad + ri * rowH + aboveSpace;
      const x1 = leftPad + (r.stops.length - 1) * localGap;
      svg.appendChild(svgEl('line', { x1: leftPad, y1: yMid, x2: x1, y2: yMid, stroke: color, 'stroke-width': stripLW, 'stroke-linecap': 'round' }));
      pill(badgeCx, yMid, lineLabels[ri], color, lineFS, maxLinePillW);
      r.stops.forEach((id, j) => {
        const x = leftPad + j * localGap;
        const term = j === 0 || j === r.stops.length - 1;
        const badges = badgesFor[r.line.id + '|' + id];
        dot(x, yMid, term, badges.length > 0, color);
        const ny = yMid - 20;
        const nm = svgEl('text', { x: (x + 4).toFixed(1), y: ny.toFixed(1), 'text-anchor': 'start', transform: `rotate(-55 ${(x + 4).toFixed(1)} ${ny.toFixed(1)})`, 'font-family': FONT, 'font-size': term || badges.length ? nameFS : 13, 'font-weight': term || badges.length ? 800 : 500, fill: '#12202b' });
        nm.textContent = stationText(id); svg.appendChild(nm);
        badges.forEach((b, k) => pill(x, yMid + 28 + k * (badgeFS * 1.75 + 6), b.label, b.color, badgeFS));
      });
    });
  } else {
    // Each station on its own row: full name to the right, every transfer badge
    // laid out to the left. Column width grows to fit the widest name and the
    // busiest interchange so nothing overlaps.
    const nameMaxW = Math.max(...rows.flatMap(r => r.stops.map(id => estWidth(stationText(id), nameFS))));
    const leftArea = Math.max(60, ...rows.flatMap(r => r.stops.map(id => badgeRowW(badgesFor[r.line.id + '|' + id])))) + 18;
    const maxLinePillW = Math.max(...lineLabels.map(t => pillW(t, lineFS)));
    const colW = Math.max(leftArea + 24 + nameMaxW + 44, maxLinePillW + 30);
    const topPad = 92, botPad = 40, leftPad = 24;
    H = topPad + (maxStops - 1) * gap + botPad;
    W = leftPad + rows.length * colW + 20;
    svg.setAttribute('viewBox', `0 0 ${W.toFixed(0)} ${H.toFixed(0)}`);
    svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: '#ffffff' }));
    rows.forEach((r, ri) => {
      const color = lineColor(r.line.color);
      const xMid = leftPad + ri * colW + leftArea;
      const y1 = topPad + (r.stops.length - 1) * gap;
      svg.appendChild(svgEl('line', { x1: xMid, y1: topPad, x2: xMid, y2: y1, stroke: color, 'stroke-width': stripLW, 'stroke-linecap': 'round' }));
      pill(xMid, 46, lineLabels[ri], color, lineFS);
      r.stops.forEach((id, j) => {
        const y = topPad + j * gap;
        const term = j === 0 || j === r.stops.length - 1;
        const badges = badgesFor[r.line.id + '|' + id];
        dot(xMid, y, term, badges.length > 0, color);
        const nm = svgEl('text', { x: (xMid + 20).toFixed(1), y: (y + 5).toFixed(1), 'text-anchor': 'start', 'font-family': FONT, 'font-size': term || badges.length ? nameFS : 13, 'font-weight': term || badges.length ? 800 : 500, fill: '#12202b' });
        nm.textContent = stationText(id); svg.appendChild(nm);
        let bx = xMid - dotR - 12;
        badges.forEach(b => { const w = pillW(b.label, badgeFS); pill(bx - w / 2, y, b.label, b.color, badgeFS, w); bx -= (w + 7); });
      });
    });
  }
  canvas.innerHTML = '';
  canvas.appendChild(svg);
  state.mapSvg = svg;
}
function buildMapSvgData() {
  const clone = state.mapSvg.cloneNode(true);
  clone.querySelector('[data-map-focus]')?.remove();
  clone.removeAttribute('style'); // Preview zoom is not part of exported artwork.
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
}
async function exportMapSvg() {
  flushMapSelection();
  if (!state.mapSvg) { toast('请先绘制线路图', true); return; }
  const data = buildMapSvgData();
  const filename = `线路图_${timestamp()}.svg`;
  // Save through the local service so it reliably lands on disk in the desktop
  // window (WebView2 often ignores JS blob downloads); show the full path.
  try {
    const res = await api('/api/map/export', { method: 'POST', body: JSON.stringify({ svg: data, filename, format: 'svg' }) });
    $('#map-export-status').textContent = `已保存：${res.path}`;
    toast(`已保存：${res.path}`);
    return;
  } catch (e) {
    toast(`导出失败：${e.message}`, true);
  }
}
function buildMapJsonData() {
  const lines = selectedMapLines();
  if (!lines.length) throw Error('请先载入路网并勾选需要导出的线路');
  const lineIds=new Set(lines.map(line=>String(line.id)));
  const branch_groups=Object.fromEntries(Object.entries(state.mapBranchGroups||{}).filter(([id])=>lineIds.has(id)));
  const ids = new Set(lines.flatMap(line => line.stops || []).map(String));
  const stations = Object.fromEntries(Object.entries(state.network.stations).filter(([id]) => ids.has(id)));
  return {schema:'nimby-toolkit-line-map.v1', exported_at:new Date().toISOString(),
    schematic_layout: mapStyle() === 'metro' ? state.metroLayout || null : null,
    toolkit_version:state.bootstrap?.app_version || '', lines, stations,
    ...(state.mapTags?mapTagExport(lines,state.mapTags):{}),
    missing_station_ids:[...ids].filter(id=>id!=='0x0'&&!stations[id]),
    drawing:{style:mapStyle(), metro_theme:$('#map-metro-theme').value, metro_orientation:$('#map-metro-orientation').value, metro_layout:$('#map-metro-layout').value, merge_branches:$('#map-merge-branches').checked, parallel_express:$('#map-parallel-express')?.checked!==false, branch_groups, transfer_style:$('#map-transfer-style').value, orientation:$('#map-orient').value, show_unnamed_ids:$('#map-show-ids').checked,
      label_format:mapStyle()==='strip'?'original':$('#map-label-format')?.value||'auto', all_labels:$('#map-all-labels').checked, curved:$('#map-curved').checked, ...mapOpts()}};
}
async function exportMapJson() {
  flushMapSelection();
  try {
    const res = await api('/api/map/export', {method:'POST', body:JSON.stringify({
      format:'json', filename:`线路图_${timestamp()}.json`, data:buildMapJsonData()})});
    $('#map-export-status').textContent = `已保存：${res.path}`;
    toast(`已保存：${res.path}`);
  } catch(e) { toast(`导出失败：${e.message}`,true); }
}
async function saveMapExportFolder(reset=false) {
  try {
    const res = await api('/api/settings',{method:'POST',body:JSON.stringify({
      map_export_dir:reset ? '' : $('#map-export-dir').value.trim()})});
    const folder = res.settings.map_export_dir;
    if (folder) $('#map-export-dir').value = folder;
    else { const data=await api('/api/bootstrap'); $('#map-export-dir').value=data.map_export_dir; }
    $('#map-export-status').textContent = `导出文件夹已保存：${$('#map-export-dir').value}`;
    toast('线路图导出文件夹已保存；仅本页 SVG 和线路图 JSON 使用此位置');
  } catch(e) { toast(`文件夹未保存：${e.message}`,true); }
}
function renderNetworkDiff(r) {
  const grid = `<div class="metric-grid"><div class="metric-card"><small>线路变化</small><b>${r.line_change_count}</b><em>条</em></div><div class="metric-card"><small>车站变化</small><b>${r.station_change_count}</b><em>个</em></div><div class="metric-card"><small>较早路网</small><b>${r.before_summary.lines}/${r.before_summary.stations}</b><em>线/站</em></div><div class="metric-card"><small>较新路网</small><b>${r.after_summary.lines}/${r.after_summary.stations}</b><em>线/站</em></div></div>`;
  const tag = { added: 'added', removed: 'removed', modified: 'modified', renamed: 'modified', moved: 'modified' };
  const label = { added: '新增', removed: '删除', modified: '修改', renamed: '改名', moved: '移动' };
  const row = c => `<div class="cleanup-item"><div><strong>${escapeHtml(c.name)}</strong><small>${escapeHtml(c.detail || '—')}</small></div><span class="change-tag ${tag[c.change]}">${label[c.change]}</span></div>`;
  const block = (title, list) => list.length ? `<div class="plan-section-title">${title}</div>` + list.map(row).join('') : '';
  const body = block('线路变化', r.line_changes) + block('车站变化', r.station_changes)
    || '<div class="placeholder">两份导出的线路与车站完全一致。</div>';
  $('#netdiff-result').innerHTML = grid + body;
  toast(`路网差分完成：${r.line_change_count} 条线路、${r.station_change_count} 个车站有变化`);
}
// ---- Real-world reference map (Leaflet + OpenRailwayMap overlay) ----------
const REALNET = { map: null, ready: false, gameLayer: null, ormLayer: null, baseLayers: {}, pinLayer: null, pins: [], loader: null, trackLayer: null, trackRenderer: null };
function loadJson(key, fallback) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; } }
function saveJson(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
function loadLeaflet() {
  if (REALNET.loader) return REALNET.loader;
  if (window.L) return Promise.resolve();
  REALNET.loader = new Promise((resolve, reject) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/assets/leaflet/leaflet.css'; document.head.appendChild(css);
    const js = document.createElement('script'); js.src = '/assets/leaflet/leaflet.js';
    js.onload = () => resolve(); js.onerror = () => reject(new Error('无法加载地图组件，请检查安装目录')); document.head.appendChild(js);
  });
  return REALNET.loader;
}
function realnetSetBase(kind) {
  const map = REALNET.map; if (!map) return;
  const next = kind !== 'none' && !REALNET.cacheOffline && REALNET.baseLayers[kind];
  Object.values(REALNET.baseLayers).forEach(l => { if (l !== next && map.hasLayer(l)) map.removeLayer(l); });
  if (next && !map.hasLayer(next)) next.addTo(map);
}
async function realnetSetOverlay(style, start = false) {
  const map = REALNET.map; if (!map) return;
  const seq = REALNET.overlaySeq = (REALNET.overlaySeq || 0) + 1;
  if (REALNET.ormLayer) { map.removeLayer(REALNET.ormLayer); REALNET.ormLayer = null; }
  const info = $('#realnet-cache-state'), button = $('#realnet-cache-start');
  button.hidden = true;
  info.textContent = '正在连接本机缓存…';
  try {
    const {cache} = start ? await api('/api/tilecache/action', {method:'POST',body:JSON.stringify({action:'start'})}) : await api('/api/tilecache/status');
    if (seq !== REALNET.overlaySeq || !$('#view-realnet').classList.contains('active')) return;
    REALNET.cacheOffline = !!cache.config.offline;
    $('#realnet-base').disabled = REALNET.cacheOffline;
    realnetSetBase($('#realnet-base').value);
    if (style === 'none') { info.textContent = '铁路层已关闭'; return; }
    if (!cache.running) {
      info.textContent = '铁路层需要启动本机缓存。';
      button.hidden = false;
      return;
    }
    info.textContent = cache.config.offline ? '仅显示缓存的铁路图层，在线底图已暂停。' :
      cache.paused_seconds ? '联网暂停，优先使用本机铁路图层。' : '已连接本机铁路缓存';
    const url = cache.urls[style];
    if (!url || !url.startsWith('http://127.0.0.1:')) throw new Error('无效的 ORM 瓦片地址');
    const layer = REALNET.ormLayer = L.tileLayer(url, {
      maxZoom: 20, maxNativeZoom: 19, tileSize: 256, opacity: 0.9, zIndex: 5,
      updateWhenIdle: true, updateWhenZooming: false, keepBuffer: 1,
      attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://www.openrailwaymap.org/">OpenRailwayMap</a> <a href="https://creativecommons.org/licenses/by-sa/2.0/">CC-BY-SA 2.0</a>'
    });
    const normal = info.textContent;
    layer.on('loading', () => { if (REALNET.ormLayer === layer) info.textContent = normal; });
    layer.on('tileerror', () => {
      if (REALNET.ormLayer === layer) info.textContent = cache.config.offline ?
        '当前视野部分瓦片尚未缓存。' : '部分铁路瓦片未载入，请查看缓存诊断。';
    });
    layer.addTo(map);
  } catch (error) {
    if (seq === REALNET.overlaySeq) { info.textContent = error.message; button.hidden = false; }
  }
}
function realnetDrawGame() {
  if (!REALNET.ready || !REALNET.gameLayer) return;
  REALNET.gameLayer.clearLayers();
  if (!$('#realnet-show-game').checked || !state.network) return;
  const st = state.network.stations || {};
  (state.network.lines || []).forEach(l => {
    const pts = (l.stops || []).filter(id => st[id]).map(id => [st[id].lat, st[id].lon]);
    if (pts.length >= 2) L.polyline(pts, { color: lineColor(l.color), weight: 4, opacity: 0.85 }).addTo(REALNET.gameLayer);
  });
  const drawn = new Set();
  (state.network.lines || []).forEach(l => (l.stops || []).forEach(id => {
    if (!st[id] || drawn.has(id)) return; drawn.add(id);
    L.circleMarker([st[id].lat, st[id].lon], { radius: 3, color: '#0b1d2a', weight: 1, fillColor: '#ffffff', fillOpacity: 1 })
      .bindTooltip(st[id].name).addTo(REALNET.gameLayer);
  }));
}
function realnetDrawSignals() {
  if (!REALNET.ready || !REALNET.map) return;
  if (!REALNET.signalLayer) REALNET.signalLayer = L.layerGroup().addTo(REALNET.map);
  REALNET.signalLayer.clearLayers();
  const show = $('#realnet-show-signals')?.checked;
  if (!show || !state.signals || !state.signals.length) return;
  state.signals.forEach(s => {
    L.circleMarker([s.lat, s.lon], { radius: 2, color: '#c0392b', weight: 1, fillColor: '#e74c3c', fillOpacity: 0.8 })
      .addTo(REALNET.signalLayer);
  });
}
function realnetDrawTracks() {
  if (!REALNET.ready || !REALNET.map) return;
  // Batch independent two-point paths, never join the end of one rail to the next.
  if (!REALNET.trackRenderer) REALNET.trackRenderer = L.canvas({ padding: 0.5 });
  if (!REALNET.trackLayer) REALNET.trackLayer = L.layerGroup().addTo(REALNET.map);
  REALNET.trackLayer.clearLayers();
  const show = $('#realnet-show-tracks')?.checked;
  const segs = state.trackSegments;
  if (!show || !segs || !segs.length) return;
  const buckets=new Map();
  for(const s of segs){
    const key=Math.floor(s[0]*10)+','+Math.floor(s[1]*10);
    if(!buckets.has(key))buckets.set(key,[]);
    buckets.get(key).push(s);
  }
  for(const bucket of buckets.values()){
    for(let i=0;i<bucket.length;i+=1024){
      const paths=bucket.slice(i,i+1024).map(s=>[[s[1],s[0]],[s[3],s[2]]]);
      L.polyline(paths, {
        color: '#6b7a83', weight: 1.4, opacity: 0.7, renderer: REALNET.trackRenderer, interactive: false,
      }).addTo(REALNET.trackLayer);
    }
  }
}
function onTrackGeometry(result) {
  state.trackSegments = result.segments || [];
  state.trackDiagnostics = result;
  const levels = Object.entries(result.level_counts || {})
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([level, count]) => `L${level}:${count}`)
    .join(' / ');
  const el = $('#realnet-read-count');
  if (el) {
    el.textContent = `真实轨道：${result.node_count} 节点 · ${result.segment_count} 段 · ${result.total_length_km} km`
      + ' · '+Object.keys(result.variant_counts||{}).length+' 种轨道'
      + (levels ? ` · 层级 ${levels}` : '')
      + (result.long_segment_count ? ` · 长连接 ${result.long_segment_count}` : '');
  }
  const box = $('#realnet-show-tracks'); if (box && !box.checked) box.checked = true;
  if (REALNET.ready) realnetDrawTracks();
  const issues = (result.unresolved_connection_count || 0)
    + (result.nonreciprocal_connection_count || 0)
    + (result.distance_filtered_segment_count || 0)
    + (result.duplicate_record_count || 0);
  toast(`真实轨道完整直读：${result.node_count} 节点 / ${result.segment_count} 段 / ${result.total_length_km} km`
    + (issues ? `（诊断项 ${issues}）` : '（拓扑校验通过）'), !!issues);
}
function clearHeadways(){
  state.headwayPlan=null;
  $('#headway-table').hidden=$('#headway-export').hidden=true;
  $('#headway-summary').textContent=$('#headway-line').value?'':'先读取存档并选择线路';
  $('#headway-rows').textContent='';
}
function refreshHeadways(){
  $('#headway-only-service').disabled=!state.analysis?.health_schedules?.length;
  const sel=$('#headway-line'), rows=headwayCandidates();
  sel.innerHTML=rows.map((r,i)=>`<option value="${i}">${escapeHtml(r.name)} · ${minutesText(r.h)}</option>`).join('')+
    (rows.length>1?'<option value="all">所有可计算的线路</option>':'');
  if(rows.length)$('#headway-target').value=Math.max(.5,Math.ceil(rows[0].h/30)/2);
  clearHeadways();
}
function headwayCandidates(){
  const onlyService = $('#headway-only-service').checked;
  const rows = [];
  const a = state.analysis;
  if (a && (a.health_schedules || []).length) {
    // Preferred: JSON deep-check gives a measured headway per schedule.
    for (const s of a.health_schedules) {
      const N = s.train_count || 0;
      const h = (s.operations || {}).headway_median_seconds;
      if (!N || !h) continue;
      if (onlyService && !(s.operations || {}).service_line) continue;
      const T = h * N;                      // cycle time is invariant of N
      rows.push({ name: s.name, N, h, T });
    }
  } else if (state.saveHealth && (state.saveHealth.ops_routes || []).length) {
    // JSON-free: cycle time T and train count N read straight from the save.
    for (const r of state.saveHealth.ops_routes) {
      const N = r.train_count || 0, T = r.cycle_seconds || 0;
      if (!N || !T) continue;
      const h = r.headway_estimate_seconds || Math.round(T / N);
      rows.push({ name: r.name, N, h, T });
    }
  }
  return rows;
}
function calcHeadwayPlan(){
  clearHeadways();
  const targetMin=Number($('#headway-target').value), scope=$('#headway-line').value;
  if(!scope)return toast('请先读取带有车队的存档',true);
  if(!(targetMin>0))return toast('请输入有效的目标班距（分钟）',true);
  const rows=headwayCandidates().filter((_,i)=>scope==='all'||String(i)===scope);
  for(const row of rows){
    row.need=Math.max(1,Math.ceil(row.T/(targetMin*60)));
    row.delta=row.need-row.N;
  }
  rows.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta) || y.N - x.N);
  state.headwayPlan = { targetMin, rows };
  const add = rows.filter(r => r.delta > 0).reduce((s, r) => s + r.delta, 0);
  const rem = rows.filter(r => r.delta < 0).reduce((s, r) => s - r.delta, 0);
  $('#headway-summary').innerHTML = rows.length
    ? `<span>目标班距 <strong>${targetMin} 分</strong></span> · <span>${rows.length} 条线</span> · <span class="hw-add">需加 ${add} 车</span> · <span class="hw-rem">需减 ${rem} 车</span>`
    : '<span class="placeholder">没有可规划的载客时刻表（需已分配车队且有可测班距）。</span>';
  const fmt = sec => sec >= 3600 ? `${(sec / 3600).toFixed(1)}h` : `${Math.round(sec / 60)}分`;
  $('#headway-rows').innerHTML = rows.map(r => {
    const cls = r.delta > 0 ? 'hw-add' : (r.delta < 0 ? 'hw-rem' : 'hw-ok');
    const txt = r.delta > 0 ? `+${r.delta}` : (r.delta < 0 ? `${r.delta}` : '±0');
    return `<tr><td>${escapeHtml(r.name)}</td><td>${r.N}</td><td>${fmt(r.h)}</td><td>${fmt(r.T)}</td><td>${$('#headway-target').value}分</td><td>${r.need}</td><td class="${cls}">${txt}</td></tr>`;
  }).join('');
  $('#headway-table').hidden = rows.length === 0;
  $('#headway-export').hidden = rows.length === 0;
  if (rows.length) toast(`已按目标班距 ${targetMin} 分规划 ${rows.length} 条线`);
}
function exportHeadwayPlan() {
  const p = state.headwayPlan; if (!p || !p.rows.length) return;
  const head = ['schedule', 'current_trains', 'current_headway_s', 'cycle_time_s', 'target_headway_s', 'required_trains', 'delta'];
  const lines = [head.join(',')].concat(p.rows.map(r =>
    [`"${r.name.replace(/"/g, '""')}"`, r.N, r.h, r.T, p.targetMin * 60, r.need, r.delta].join(',')));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = `班距规划_${p.targetMin}分.csv`;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('已导出班距规划 CSV');
}
function renderSaveOverview(r) {
  state.saveOverview = r;
  const c = r.counts || {};
  const metrics = [
    ['车站', c.stations, `其中 ${c.named_stations} 有名`],
    ['线路', c.routes, '含轨道路径'],
    ['时刻表', c.schedules, `${c.active_schedules ?? 0} 有班次`],
    ['列车', c.trains, `${c.assigned_trains ?? 0} 已分配`],
    ['班次', c.total_shifts ?? 0, '个'],
    ['信号/道岔', c.signals, '个'],
    ['标签', c.tags ?? 0, '分类'],
  ];
  const mg = $('#overview-metrics');
  mg.innerHTML = metrics.map(x => `<div class="metric-card"><small>${x[0]}</small><b>${(x[1] ?? 0).toLocaleString()}</b><em>${x[2]}</em></div>`).join('');
  mg.hidden = false;
  renderOverviewHealth(r.health, c);
  const ver = (r.save_format_version_hint || []).join('.');
  const when = r.modified_utc ? new Date(r.modified_utc).toLocaleString() : '';
  $('#overview-meta').innerHTML = `<span>存档：<strong>${escapeHtml(r.save_name || '')}</strong></span> · <span>${formatBytes(r.file_size || 0)}</span>${ver ? ` · <span>格式标记 ${escapeHtml(ver)}</span>` : ''}${when ? ` · <span>修改于 ${escapeHtml(when)}</span>` : ''}`;
  const routes = r.routes || [], containers = r.containers || [];
  const swatch = col => `<i class="ov-swatch" style="background:${lineColor(col)}"></i>`;
  const tbadge = x => (x.service_train_count||x.train_count) ? '<span>'+(x.service_train_count||x.train_count)+' 车</span>' : '';
  const cbadge = x => x.cycle_seconds ? `<span title="线路模板时长（以站序为准，不一定是完整往返）">${durText(x.cycle_seconds)}</span>` : '';
  const sbadge = x => x.is_service ? `<span class="ov-svc" title="经 route↔service 链接判定为运营时刻表，服务 ${x.served_lines} 条线路">运营·${x.served_lines}线</span>` : '';
  $('#overview-routes').innerHTML = routes.length ? routes.map(x => `<div class="ov-row">${swatch(x.color)}<strong>${escapeHtml(x.name)}</strong>${sbadge(x)}${tbadge(x)}${cbadge(x)}<span>${x.stop_count} 站</span></div>`).join('') : '<div class="placeholder">无</div>';
  $('#overview-containers').innerHTML = containers.length ? containers.map(x => `<div class="ov-row">${swatch(x.color)}<strong>${escapeHtml(x.name)}</strong>${sbadge(x)}${tbadge(x)}</div>`).join('') : '<div class="placeholder">无</div>';
  $('#overview-route-count').textContent = routes.length;
  $('#overview-container-count').textContent = containers.length;
  $('#overview-lists').hidden = false;
  toast(`结构直读完成：${c.stations} 站 / ${c.routes} 线 / ${c.schedules} 时刻表 / ${c.trains} 车 / ${c.signals} 信号`);
}
function renderOverviewHealth(h, c) {
  const box = $('#overview-health'); if (!box) return;
  if (!h) { box.hidden = true; return; }
  const sc = h.health_score ?? 100;
  const cls = sc >= 90 ? 'good' : sc >= 70 ? 'warn' : 'bad';
  const sev = h.severity_counts || {};
  const findings = h.findings || [];
  const items = findings.length
    ? findings.map(f => `<div class="ovh-item ovh-${f.severity}"><span class="ovh-dot"></span><div><strong>${escapeHtml(f.title)}</strong><small>${escapeHtml(f.detail || '')}</small></div></div>`).join('')
    : '<div class="ovh-item ovh-ok"><span class="ovh-dot"></span><div><strong>结构无异常</strong><small>存档直读体检未发现可靠可判定的问题。</small></div></div>';
  box.innerHTML = `<div class="ovh-head">
      <div class="health-ring ovh-ring ${cls}" style="--score:${sc}"><div><b>${sc}</b><small>/ 100</small></div></div>
      <div class="ovh-meta">
        <strong>存档直读体检 · 免 JSON</strong>
        <p>${c.active_schedules ?? 0} 张时刻表运营中（经 route↔service 链接解析），服务 ${h.schedules_with_trains ?? 0} 条 · 严重 ${sev.critical || 0} · 警告 ${sev.warning || 0} · 提示 ${sev.info || 0}</p>
        <em>${escapeHtml(h.note || '')}</em>
      </div>
    </div>
    <div class="ovh-list">${items}</div>`;
  box.hidden = false;
}
function renderSaveHealth(r) {
  state.saveHealth = r;analyticsSource();
  refreshHeadways();
  state.gameVersion = r.game_version || null;
  const gv = r.game_version || {};
  const c = r.counts || {};
  const h = r.health || {};
  const sc = h.health_score ?? 100;
  const cls = sc >= 90 ? 'ok' : sc >= 70 ? 'warn' : 'bad';
  const sev = h.severity_counts || {};
  const opsMed = (r.ops_summary || {}).headway_estimate_median_seconds;
  $('#health-summary').innerHTML = `<div class="health-wrap">`
    + `<div class="health-ring ${cls}" style="--score:${sc}"><div><b>${sc}</b><small>/ 100</small></div></div>`
    + `<div class="health-copy"><strong>存档直读体检 · 免 JSON</strong>`
    + `<p>${c.routes ?? 0} 线 / ${c.schedules ?? 0} 时刻表 / ${c.trains ?? 0} 车（${c.assigned_trains ?? 0} 已分配）<br>严重 ${sev.critical || 0} · 警告 ${sev.warning || 0} · 提示 ${sev.info || 0}</p>`
    + `<span class="ver-chip ${gv.safe_to_write ? 'ok' : 'warn'}" title="${escapeHtml(gv.note || '版本尚未核对')}">${escapeHtml(gv.save_release || '未知版本')} · ${gv.safe_to_write ? '存档格式已验证' : '仅只读检查'}</span></div></div>`;
  const metrics = [
    ['车站', c.stations, `${c.named_stations ?? 0} 有名`],
    ['线路', c.routes, '含轨道路径'],
    ['时刻表', c.schedules, `${c.active_schedules ?? 0} 有班次`],
    ['列车', c.trains, `${c.idle_trains ?? 0} 闲置`],
    ['信号/道岔', c.signals, '个'],
    ['班距中位(估算)', headwayText(opsMed || 0), 'h≈T/N'],
  ];
  $('#metric-grid').innerHTML = metrics.map(x => `<div class="metric-card"><small>${x[0]}</small><b>${typeof x[1]==='number' ? (x[1] ?? 0).toLocaleString() : x[1]}</b><em>${x[2]}</em></div>`).join('');
  $('#metric-grid').hidden = false;
  const findings = h.findings || [];
  $('#finding-count').textContent = findings.length;
  $('#findings-panel').hidden = false;
  $('#finding-list').innerHTML = renderFindingGroups(findings);
  // Re-use the existing detailed renderers: save-health is a superset of both.
  renderSaveOverview(r);
  renderOpsAnalyze({ action: 'ops-analyze', routes: r.ops_routes || [], summary: r.ops_summary || {} });
  const unnamed = Math.max(0, (c.stations ?? 0) - (c.named_stations ?? 0));
  const snc = $('#stationname-count');
  if (snc) snc.textContent = `未命名车站：${unnamed}`;
  toast(`存档直读体检完成：${c.routes ?? 0} 线 / ${c.trains ?? 0} 车 · 健康 ${sc}`);
}
function onStationNamesDone(result) {
  if(window.stationNamesResult)return window.stationNamesResult(result);
  const box = $('#stationname-result');
  if (!box) return;
  const changed = result.changed_count || 0;
  const skipped = result.skipped_count || 0;
  const out = (result.output_save || '').split(/[\\/]/).pop();
  const sample = (result.changes || []).slice(0, 8)
    .map(c => `${escapeHtml(c.new_name)}`).join('、');
  box.hidden = false;
  box.innerHTML = `<strong>已写入 ${changed} 个真实站名</strong>（跳过 ${skipped} 个已命名）`
    + `<p>新存档：<code>${escapeHtml(out || '')}</code></p>`
    + (sample ? `<p class="save-dir-hint">示例：${sample}${changed > 8 ? ' …' : ''}</p>` : '')
    + `<p class="save-dir-hint">请在游戏中读取该新存档，确认站点显示真实名称而非编号。</p>`;
  toast(`真实站名写入完成：${changed} 个车站`);
}
function syncStationNameExport(followSource=false) {
  const src = $('#export-select'), dst = $('#stationname-export');
  if (src && dst) { const old=dst.value; dst.innerHTML = src.innerHTML; dst.value = !followSource&&[...dst.options].some(o=>o.value===old)?old:src.value; }
}
// The selected file can change through the picker, directory refresh or live follow.
function analyticsSource(){
  const c=state.saveHealth?.counts;
  $('#analytics-source').textContent=c?`存档概览 · ${c.routes||0} 条线路 · ${c.stations||0} 站 · ${c.schedules||0} 张时刻表 · ${c.trains||0} 辆车`:'读取存档可查看线路、车站和车队规模。';
  if(!state.analysis)$('#analytics-kpi').textContent='逐表明细需要核对同一存档的时刻表 JSON。实际客流排行使用会计统计 TSV。';
}
function clearExportResults(keepMap=false){
  state.binderRevision=(state.binderRevision||0)+1;
  state.exportRevision=(state.exportRevision||0)+1;
  Object.assign(state,{analysis:null,opsAnalyze:null,reference:null,referenceCandidates:[],binderChecklist:null,binderBinding:null});
  for(const id of ['schedule-list','binder-fleet-list','pair-list','pair-count','repair-list','recover-target','reference-list',
    'analytics-kpi','metric-grid','finding-list','finding-count','ops-lines','ops-summary','binder-result'])$('#'+id).textContent='';
  for(const id of ['analytics-panel','metric-grid','findings-panel','repair-panel','binder-result'])$('#'+id).hidden=true;
  for(const id of ['add-extension','remove-extension','binder-write-garage','migrate-button','recover-btn','find-reference-btn','fix-button'])$('#'+id).disabled=true;
  $('#health-summary').textContent='文件已改变，请重新核对';
  analyticsSource();
  if(state.mapFromExport&&keepMap!==true){
    clearTimeout(state.mapRedrawTimer);
    state.mapRedrawTimer=null;state.mapDirty=false;
    $('#map-selection-actions').hidden=true;
    state.mapFromExport=false;
    state.pendingMap=null;
    state.network=state.mapSvg=state.metroLayout=null;
    state.mapTags=null;
    $('#map-tag-panel').hidden=true;
    $('#map-selection-summary').textContent='尚未载入线路';
    $('#map-line-list').textContent=$('#map-canvas').textContent='';
    $('#map-render-panel').hidden=true;
    REALNET.gameLayer?.clearLayers();
    renderBinderLines();
  }
  refreshHeadways();
}
function resetSaveViews() {
  clearTimeout(state.mapRedrawTimer);
  state.mapRedrawTimer=null;state.mapDirty=false;
  $('#map-selection-actions').hidden=true;
  state.readAttempts=new Set();
  state.sourceChanged=false;
  const sourceNotice=$('#source-changed');if(sourceNotice)sourceNotice.hidden=true;
  state.saveRevision = (state.saveRevision || 0) + 1;
  Object.assign(state, {
    sourceFingerprint:null, networkSource:null, trackSegments:[], trackDiagnostics:null,
    network:null, allStations:{}, signals:[], savereaderTrains:[], alignList:[],
    lineTimetable:null, analysis:null, plan:null, gameVersion:null, saveHealth:null,
    saveOverview:null, opsAnalyze:null, reference:null, referenceCandidates:[],
    mapSvg:null, metroLayout:null, mapSelected:new Set(), mapTags:null, binderBinding:null, pendingMap:null, mapFromExport:false
  });
  $('#map-tag-panel').hidden=true;
  $('#map-selection-summary').textContent='尚未载入线路';
  for (const layer of [REALNET.gameLayer, REALNET.signalLayer, REALNET.trackLayer]) layer?.clearLayers();
  for (const id of ['#realnet-read-count','#map-canvas','#map-line-list','#timetable-lines','#ttd-w-stoplist',
      '#pair-list','#schedule-list','#binder-fleet-list','#repair-list','#recover-target','#reference-list',
      '#overview-meta','#ops-lines','#ops-summary','#stationname-count','#pair-count']) {
    const el=$(id); if(el) el.textContent='';
  }
  for (const id of ['#ttd-w-result','#ttd-results','#map-render-panel','#oprule-result','#analytics-panel',
      '#metric-grid','#findings-panel','#repair-panel','#overview-lists','#overview-metrics','#overview-health']) {
    const el=$(id); if(el) el.hidden=true;
  }
  for (const id of ['#recover-btn','#find-reference-btn','#oprule-import','#oprule-export']) {
    const el=$(id); if(el) el.disabled=true;
  }
  $('#health-summary').textContent='存档已切换，请重新读取';
  TTD.plan=null;
  ttdPopulateLines([]);
  renderBinderLines();
  populateAlignStations();
  renderAlignList();
}
function currentTaskSource(source) {
  return !source || (source.revision === state.saveRevision && source.save === $('#save-select')?.value &&
    (!source.export || (source.export === $('#export-select')?.value && source.exportRevision===state.exportRevision)));
}
function bindReadSnapshot(result) {
  if (!result.fingerprint) return;
  if (state.sourceFingerprint && state.sourceFingerprint !== result.fingerprint) {
    $('#save-select').dispatchEvent(new Event('change'));
  }
  state.sourceFingerprint = result.fingerprint;
}
function onNetworkRead(result) {
  const same=!!result.fingerprint && result.save===state.networkSource?.save &&
    result.fingerprint===state.networkSource.fingerprint && state.network;
  if(same){
    if(REALNET.ready){realnetDrawGame();realnetDrawSignals();}
    toast('存档未变，已保留线路勾选和图面。');
    return;
  }
  clearTimeout(state.mapRedrawTimer);
  state.mapRedrawTimer=null;state.mapDirty=false;
  state.mapFromExport=false;
  state.networkSource = {save:result.save, fingerprint:result.fingerprint};
  state.network = { lines: result.lines || [], stations: result.stations || {} };
  state.allStations = result.all_stations || result.stations || {};
  state.signals = result.signals || [];
  const c = result;
  state.savereaderTrains = result.trains || [];
  state.mapSvg=state.metroLayout=state.pendingMap=null;
  if($('#view-map').classList.contains('active'))renderMapData(result);
  else state.pendingMap=result;
  const el = $('#realnet-read-count');
  const trainTxt = c.train_count != null ? ` · ${c.train_count} 车` : '';
  const schedTxt = c.schedule_count != null ? ` · ${c.schedule_count} 时刻表` : '';
  if (el) el.textContent = `直读：${c.line_count} 线 · ${c.station_count} 站 · ${c.signal_count} 信号${trainTxt}${schedTxt}`;
  renderBinderLines();
  populateAlignStations();
  if (REALNET.ready) { realnetDrawGame(); realnetDrawSignals(); }
  toast(`已从存档直读：${c.line_count} 线 / ${c.station_count} 站 / ${c.signal_count} 信号${c.train_count != null ? ' / ' + c.train_count + ' 车' : ''}${c.schedule_count != null ? ' / ' + c.schedule_count + ' 时刻表' : ''}`);
}
function populateAlignStations() {
  const sel = $('#align-station'); if (!sel) return;
  const st = state.allStations || {};
  const ids = Object.keys(st).sort((a, b) => (st[a].name || '').localeCompare(st[b].name || ''));
  if (!ids.length) { sel.innerHTML = '<option value="">先直读路网…</option>'; return; }
  sel.innerHTML = ids.map(id => `<option value="${escapeHtml(id)}">${escapeHtml(st[id].name)} (${st[id].lon.toFixed(4)}, ${st[id].lat.toFixed(4)})</option>`).join('');
}
function renderAlignList() {
  const box = $('#align-list'); if (!box) return;
  const list = state.alignList || [];
  box.innerHTML = list.length
    ? list.map((a, i) => `<div class="realnet-pin-row"><div><strong>${escapeHtml(a.name)}</strong><small>→ ${a.lon}, ${a.lat}</small></div><div class="realnet-pin-acts"><button class="text-button danger-text" data-icon="cleanup" data-align-del="${i}">删除</button></div></div>`).join('')
    : '<div class="placeholder">还没有待对齐的车站。</div>';
  window.ToolkitIcons?.mount(box);
  const has = list.length > 0;
  $('#align-generate').disabled = !has;
  $('#align-clear').disabled = !has;
}
function alignAdd() {
  const sel = $('#align-station'); const id = sel?.value;
  if (!id) { toast('请先直读路网并选择车站', true); return; }
  const m = ($('#align-lonlat').value || '').match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!m) { toast('请输入 lon,lat（如 -79.38,43.64）', true); return; }
  const lon = +m[1], lat = +m[2];
  if (lon < -180 || lon > 180 || lat < -85 || lat > 85) { toast('经纬度超出范围', true); return; }
  const name = (state.allStations?.[id]?.name) || id;
  state.alignList = (state.alignList || []).filter(a => a.id !== id);
  state.alignList.push({ id, name, lon, lat });
  renderAlignList();
  toast(`已加入：${name} → ${lon}, ${lat}`);
}
function alignGenerate() {
  const list = state.alignList || [];
  if (!list.length) { toast('对齐列表为空', true); return; }
  const save = $('#save-select')?.value;
  if (!save) { toast('请先在“总览与体检”选择存档', true); return; }
  const source=state.networkSource;
  if (source?.save!==save || !source.fingerprint || source.fingerprint!==state.sourceFingerprint)
    return toast('请重新读取当前存档后再写入',true);
  let base = ($('#align-output').value || '').trim().replace(/[\\/:*?"<>|]/g, '').replace(/\.nimbyrails5$/i, '');
  if (!base) base = `坐标对齐_${timestamp()}`;
  const saveName = save.split(/[\\/]/).pop().replace(/\.nimbyrails5$/i, '');
  const output = save.replace(/[^\\/]+$/, '') + base + '.nimbyrails5';
  const updates = list.map(a => `${a.id}=${a.lon},${a.lat}`);
  startTask('align-coords', { save, output, updates, fingerprint:source.fingerprint }, {updates:JSON.stringify(list)});
}
async function onAlignDone(result, context) {
  if (context?.updates===JSON.stringify(state.alignList)) state.alignList = [];
  renderAlignList();
  const name = result.output_save?.split(/[\\/]/).pop() || '新存档';
  toast(`已生成对齐后的新存档：${name}（改写 ${result.changed_count} 站）`);
  await refreshFileLists();
  if (typeof refreshOutputNames === 'function') refreshOutputNames();
}
function realnetEnsureData() {
  if (state.network) { realnetDrawGame(); return; }
  if($('#save-select').value)return $('#load-map-save').click();
  const exp = $('#export-select')?.value;
  if (exp) startTask('map-data', { export: exp });
  else toast('请先在游戏内导出时刻表数据，再到“总览与体检”刷新并选择生成的 JSON 文件', true);
}
function realnetFitGame() {
  if (!state.network) { realnetEnsureData(); return; }
  const st = state.network.stations || {}; const pts = [];
  (state.network.lines || []).forEach(l => (l.stops || []).forEach(id => { if (st[id]) pts.push([st[id].lat, st[id].lon]); }));
  if (!pts.length) { toast('游戏路网没有坐标可定位', true); return; }
  REALNET.map.fitBounds(pts, { padding: [40, 40] });
}
function addRealnetPin(lat, lng, name) {
  const p = { lat: +(+lat).toFixed(6), lng: +(+lng).toFixed(6), name: name || `规划点 ${REALNET.pins.length + 1}`, note: '' };
  REALNET.pins.push(p); saveJson('nimby_realnet_pins', REALNET.pins); renderRealnetPins();
}
function renderRealnetPins() {
  if (REALNET.pinLayer) {
    REALNET.pinLayer.clearLayers();
    REALNET.pins.forEach(p => L.marker([p.lat, p.lng]).addTo(REALNET.pinLayer).bindPopup(`<b>${escapeHtml(p.name)}</b><br>${p.lat}, ${p.lng}`));
  }
  const count = REALNET.pins.length;
  $('#realnet-pin-count').textContent = `规划针 ${count} 个`;
  $('#realnet-pin-panel').hidden = count === 0;
  $('#realnet-pin-list').innerHTML = REALNET.pins.map((p, i) =>
    `<div class="realnet-pin-row"><div><strong>${escapeHtml(p.name)}</strong><small>${p.lat}, ${p.lng}</small></div><div class="realnet-pin-acts"><button class="text-button" data-icon="locate" data-pin-go="${i}">定位</button><button class="text-button" data-icon="type" data-pin-rename="${i}">改名</button><button class="text-button danger-text" data-icon="cleanup" data-pin-del="${i}">删除</button></div></div>`
  ).join('');
  window.ToolkitIcons?.mount($('#realnet-pin-list'));
}
function exportPins(kind) {
  if (!REALNET.pins.length) { toast('还没有规划针', true); return; }
  const stamp = timestamp(); let blob, filename;
  if (kind === 'geojson') {
    const gj = { type: 'FeatureCollection', features: REALNET.pins.map(p => ({ type: 'Feature', properties: { name: p.name, note: p.note || '' }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })) };
    blob = new Blob([JSON.stringify(gj, null, 2)], { type: 'application/geo+json' }); filename = `规划针_${stamp}.geojson`;
  } else {
    const esc = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const csv = '\ufeff' + [['name', 'lat', 'lon', 'note'], ...REALNET.pins.map(p => [p.name, p.lat, p.lng, p.note || ''])].map(r => r.map(esc).join(',')).join('\r\n');
    blob = new Blob([csv], { type: 'text/csv;charset=utf-8' }); filename = `规划针_${stamp}.csv`;
  }
  const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = filename;
  document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 500);
  toast(`已导出 ${filename}`);
}
async function realnetSearch() {
  const q = ($('#realnet-search').value || '').trim(); if (!q) return;
  const m = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (m) { REALNET.map.setView([+m[1], +m[2]], 13); return; }
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`, { headers: { Accept: 'application/json' } });
    const data = await r.json();
    if (!data.length) { toast('没找到该地点', true); return; }
    REALNET.map.setView([+data[0].lat, +data[0].lon], 13);
  } catch (e) { toast('地点搜索失败，请检查网络', true); }
}
function renderImported() {
  if (!REALNET.importLayer) REALNET.importLayer = L.layerGroup().addTo(REALNET.map);
  REALNET.importLayer.clearLayers();
  (REALNET.imported || []).forEach(s => {
    L.circleMarker([s.lat, s.lon], { radius: 4, color: '#b5530f', weight: 1.5, fillColor: '#e67e22', fillOpacity: 0.9 })
      .bindTooltip(`${s.name}（现实）`).addTo(REALNET.importLayer);
  });
  const has = (REALNET.imported || []).length;
  $('#realnet-import-to-pins').disabled = !has;
  $('#realnet-import-clear').disabled = !has;
  $('#realnet-import-count').textContent = has ? `已导入 ${has} 个真实车站` : '';
}
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
async function importRealStations() {
  if (!REALNET.map) { toast('地图未就绪', true); return; }
  if (REALNET.map.getZoom() < 8) { toast('范围太大，请先放大到城市级别再拉取', true); return; }
  const b = REALNET.map.getBounds();
  const bbox = `${b.getSouth().toFixed(5)},${b.getWest().toFixed(5)},${b.getNorth().toFixed(5)},${b.getEast().toFixed(5)}`;
  const q = `[out:json][timeout:60];node["railway"~"^(station|halt)$"](${bbox});out body 800;`;
  const btn = $('#realnet-import-stations'); btn.disabled = true;
  let lastErr = '';
  for (let i = 0; i < OVERPASS_ENDPOINTS.length; i++) {
    toast(`正在从 OpenStreetMap 拉取真实车站…（源 ${i + 1}/${OVERPASS_ENDPOINTS.length}）`);
    try {
      const r = await fetch(OVERPASS_ENDPOINTS[i], { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: q });
      if (!r.ok) { lastErr = 'HTTP ' + r.status; continue; }
      const data = await r.json();
      const items = (data.elements || []).map(e => {
        const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
        return (lat && lon) ? { lat, lon, name: (e.tags && (e.tags.name || e.tags['name:en'])) || '未命名车站' } : null;
      }).filter(Boolean);
      REALNET.imported = items; renderImported();
      toast(items.length ? `已拉取 ${items.length} 个真实车站，可一键加入规划针` : '该范围没有找到车站，换个区域或放大再试', !items.length);
      btn.disabled = false; return;
    } catch (e) { lastErr = e.message; }
  }
  btn.disabled = false;
  toast(`拉取失败：${lastErr}。Overpass 公共服务器可能繁忙，请缩小范围或稍后再试`, true);
}
function importedToPins() {
  const items = REALNET.imported || [];
  if (!items.length) { toast('请先拉取真实车站', true); return; }
  items.forEach(s => REALNET.pins.push({ lat: +(+s.lat).toFixed(6), lng: +(+s.lon).toFixed(6), name: s.name, note: 'OSM 导入' }));
  saveJson('nimby_realnet_pins', REALNET.pins); renderRealnetPins();
  toast(`已把 ${items.length} 个真实车站加入规划针清单`);
}
function haversineKm(a, b) {
  const R = 6371, toRad = d => d * Math.PI / 180;
  const dLat = toRad(b.lat - a.lat), dLon = toRad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
const OSM_ROUTE_LABELS = { subway: '地铁', light_rail: '轻轨', tram: '有轨电车', train: '铁路', monorail: '单轨' };
const FALLBACK_PALETTE = ['#e6194B', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6', '#bfef45', '#fabed4', '#469990', '#dcbeff', '#9A6324', '#800000', '#808000', '#000075'];
function osmColor(raw, idx) {
  const v = String(raw || '').trim();
  if (/^#?[0-9a-fA-F]{6}$/.test(v)) return v.startsWith('#') ? v : '#' + v;
  return FALLBACK_PALETTE[idx % FALLBACK_PALETTE.length];
}
async function importRealLines() {
  if (!REALNET.map) { toast('地图未就绪', true); return; }
  if (REALNET.map.getZoom() < 9) { toast('范围太大，请先放大到城市/线路级别再拉取', true); return; }
  const b = REALNET.map.getBounds();
  const bbox = `${b.getSouth().toFixed(5)},${b.getWest().toFixed(5)},${b.getNorth().toFixed(5)},${b.getEast().toFixed(5)}`;
  const q = `[out:json][timeout:90];rel["route"~"^(subway|light_rail|tram|train|monorail)$"](${bbox});out body;node(r);out body;`;
  const btn = $('#realnet-import-lines'); btn.disabled = true;
  let lastErr = '';
  for (let i = 0; i < OVERPASS_ENDPOINTS.length; i++) {
    toast(`正在从 OpenStreetMap 拉取真实线路…（源 ${i + 1}/${OVERPASS_ENDPOINTS.length}）`);
    try {
      const r = await fetch(OVERPASS_ENDPOINTS[i], { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: q });
      if (!r.ok) { lastErr = 'HTTP ' + r.status; continue; }
      const data = await r.json();
      const nodes = {};
      (data.elements || []).forEach(e => { if (e.type === 'node') nodes[e.id] = e; });
      const rels = (data.elements || []).filter(e => e.type === 'relation' && e.tags && /^(subway|light_rail|tram|train|monorail)$/.test(e.tags.route));
      const lines = [];
      rels.forEach((rel, idx) => {
        const t = rel.tags;
        let stopMembers = (rel.members || []).filter(m => m.type === 'node' && /stop/.test(m.role || ''));
        if (!stopMembers.length) stopMembers = (rel.members || []).filter(m => { const n = nodes[m.ref]; return n && n.tags && (/^(station|halt|stop)$/.test(n.tags.railway || '') || /(station|stop_position)/.test(n.tags.public_transport || '')); });
        const stops = [];
        stopMembers.forEach(m => {
          const n = nodes[m.ref]; if (!n || n.lat == null) return;
          const name = (n.tags && (n.tags.name || n.tags['name:en'])) || '未命名站';
          if (stops.length && stops[stops.length - 1].name === name) return;
          stops.push({ name, lat: n.lat, lon: n.lon });
        });
        if (stops.length < 2) return;
        let km = 0; for (let j = 1; j < stops.length; j++) km += haversineKm(stops[j - 1], stops[j]);
        lines.push({ name: (t.name || t.ref || '未命名线路').trim(), ref: (t.ref || '').trim(), route: t.route, color: osmColor(t.colour, idx), stops, lengthKm: km });
      });
      lines.sort((a, b2) => a.name.localeCompare(b2.name));
      REALNET.importedLines = lines.slice(0, 80);
      renderImportedLines();
      toast(lines.length ? `已拉取 ${REALNET.importedLines.length} 条真实线路，生成复刻清单` : '该范围没有找到线路关系，换个区域或放大再试', !lines.length);
      btn.disabled = false; return;
    } catch (e) { lastErr = e.message; }
  }
  btn.disabled = false;
  toast(`拉取失败：${lastErr}。Overpass 公共服务器可能繁忙，请缩小范围或稍后再试`, true);
}
function renderImportedLines() {
  if (!REALNET.importLinesLayer) REALNET.importLinesLayer = L.layerGroup().addTo(REALNET.map);
  REALNET.importLinesLayer.clearLayers();
  const lines = REALNET.importedLines || [];
  lines.forEach(l => {
    const pts = l.stops.map(s => [s.lat, s.lon]);
    L.polyline(pts, { color: l.color, weight: 4, opacity: 0.9 }).bindTooltip(`${l.name}（现实 · ${l.stops.length}站）`).addTo(REALNET.importLinesLayer);
    l.stops.forEach(s => L.circleMarker([s.lat, s.lon], { radius: 3, color: '#fff', weight: 1, fillColor: l.color, fillOpacity: 1 }).bindTooltip(`${s.name}（${l.name}）`).addTo(REALNET.importLinesLayer));
  });
  const panel = $('#realnet-lines-panel'); if (panel) panel.hidden = false;
  const list = $('#realnet-lines-list');
  if (!lines.length) { list.innerHTML = '<div class="placeholder">该范围没有找到线路关系。</div>'; }
  else {
    list.innerHTML = lines.map((l, i) => `<div class="realnet-line-row"><div class="rl-head"><span class="rl-swatch" style="background:${l.color}"></span><strong>${escapeHtml(l.name)}</strong>${l.ref ? `<span class="rl-ref">${escapeHtml(l.ref)}</span>` : ''}<span class="rl-tag">${OSM_ROUTE_LABELS[l.route] || l.route}</span><span class="rl-meta">${l.stops.length} 站 · ≈${l.lengthKm.toFixed(1)} km</span><button class="text-button mini" data-icon="fit" data-line-focus="${i}">高亮</button><button class="text-button mini" data-icon="pin" data-line-pins="${i}">站→针</button></div><div class="rl-stops">${l.stops.map(s => escapeHtml(s.name)).join(' → ')}</div></div>`).join('');
    window.ToolkitIcons?.mount(list);
    list.querySelectorAll('[data-line-focus]').forEach(b => b.addEventListener('click', () => { const l = lines[+b.dataset.lineFocus]; REALNET.map.fitBounds(l.stops.map(s => [s.lat, s.lon]), { padding: [40, 40] }); }));
    list.querySelectorAll('[data-line-pins]').forEach(b => b.addEventListener('click', () => lineStopsToPins(+b.dataset.linePins)));
  }
  const has = lines.length > 0;
  ['#realnet-lines-json', '#realnet-lines-csv', '#realnet-lines-clear'].forEach(sel => { const el = $(sel); if (el) el.disabled = !has; });
}
function lineStopsToPins(idx) {
  const l = (REALNET.importedLines || [])[idx]; if (!l) return;
  l.stops.forEach(s => REALNET.pins.push({ lat: +(+s.lat).toFixed(6), lng: +(+s.lon).toFixed(6), name: s.name, note: `OSM 线路：${l.name}` }));
  saveJson('nimby_realnet_pins', REALNET.pins); renderRealnetPins();
  toast(`已把「${l.name}」的 ${l.stops.length} 个站点加入规划针`);
}
function clearRealLines() {
  REALNET.importedLines = [];
  if (REALNET.importLinesLayer) REALNET.importLinesLayer.clearLayers();
  renderImportedLines();
  toast('已清除导入的真实线路');
}
function exportRealLines(kind) {
  const lines = REALNET.importedLines || [];
  if (!lines.length) { toast('还没有导入线路', true); return; }
  const stamp = timestamp(); let blob, filename;
  if (kind === 'json') {
    blob = new Blob([JSON.stringify({ generated: new Date().toISOString(), source: 'OpenStreetMap (Overpass)', line_count: lines.length, lines }, null, 2)], { type: 'application/json' });
    filename = `现实线路对照清单_${stamp}.json`;
  } else {
    const esc = v => `"${String(v).replace(/"/g, '""')}"`;
    const rows = [['line', 'ref', 'type', 'color', 'stop_count', 'length_km', 'stops_in_order']];
    lines.forEach(l => rows.push([l.name, l.ref, l.route, l.color, l.stops.length, l.lengthKm.toFixed(2), l.stops.map(s => s.name).join(' > ')]));
    blob = new Blob(['\ufeff' + rows.map(r => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv' });
    filename = `现实线路对照清单_${stamp}.csv`;
  }
  const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = filename;
  document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 500);
  toast(`已导出 ${filename}`);
}
async function initRealnet() {
  if(window.workspaceMapReady) await window.workspaceMapReady;
  if (REALNET.ready) { realnetSetOverlay($('#realnet-overlay').value); setTimeout(() => REALNET.map.invalidateSize(), 60); return; }
  try { await loadLeaflet(); } catch (e) { $('#realnet-map').innerHTML = `<div class="placeholder">${escapeHtml(e.message)}</div>`; return; }
  const el = $('#realnet-map'); el.innerHTML = '';
  const saved = loadJson('nimby_realnet_view', { lat: 35.681, lng: 139.767, zoom: 11 });
  const map = L.map(el, { zoomControl: true, worldCopyJump: true, minZoom: 0, maxZoom: 20 }).setView([saved.lat, saved.lng], saved.zoom);
  REALNET.map = map;
  REALNET.baseLayers = {
    carto: L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', { maxZoom: 20, subdomains: 'abcd', attribution: '© OpenStreetMap © CARTO' }),
    osm: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }),
    dark: L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', { maxZoom: 20, subdomains: 'abcd', attribution: '© OpenStreetMap © CARTO' }),
  };
  realnetSetOverlay($('#realnet-overlay').value);
  REALNET.gameLayer = L.layerGroup().addTo(map);
  REALNET.pinLayer = L.layerGroup().addTo(map);
  REALNET.pins = loadJson('nimby_realnet_pins', []);
  renderRealnetPins();
  map.on('moveend zoomend', () => saveJson('nimby_realnet_view', { lat: map.getCenter().lat, lng: map.getCenter().lng, zoom: map.getZoom() }));
  map.on('click', e => {
    if ($('#align-pick')?.checked) {
      $('#align-lonlat').value = `${e.latlng.lng.toFixed(6)},${e.latlng.lat.toFixed(6)}`;
      toast('已取坐标，点“加入对齐列表”');
      return;
    }
    if ($('#realnet-pin-mode').checked) addRealnetPin(e.latlng.lat, e.latlng.lng);
  });
  REALNET.ready = true;
  if (!state.alignList) state.alignList = [];
  renderAlignList();
  populateAlignStations();
  if (state.network) { realnetDrawGame(); realnetDrawSignals(); }
  else if ($('#export-select')?.value && (!$('#save-select').value || window.canAutoRead('network-read'))) realnetEnsureData();
  if ((state.trackSegments || []).length) realnetDrawTracks();
  setTimeout(() => map.invalidateSize(), 80);
}

// Poll from a Web Worker heartbeat: worker timers are NOT throttled when the
// window loses focus / is occluded (e.g. the user tabs into NIMBY Rails), so
// the task dock keeps updating and always reaches completion.
function ensureTicker() {
  if ('taskTicker' in state) return state.taskTicker;
  try {
    const src = "let id=null;onmessage=function(e){if(e.data==='start'){if(!id)id=setInterval(function(){postMessage(1)},500);}else if(e.data==='stop'){clearInterval(id);id=null;}};";
    const worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'application/javascript' })));
    worker.onmessage = () => { if (state.taskActive) pollOnce(); };
    state.taskTicker = worker;
  } catch (e) {
    state.taskTicker = null;
  }
  return state.taskTicker;
}
function fallbackLoop() {
  if (!state.taskActive) return;
  clearTimeout(state.fallbackTimer);
  state.fallbackTimer = setTimeout(async () => { await pollOnce(); fallbackLoop(); }, 500);
}
function finishTask() {
  state.taskActive = false;
  $('#task-dock').hidden = true;
  const worker = ensureTicker();
  if (worker) worker.postMessage('stop');
  clearTimeout(state.fallbackTimer);
}
const WRITE_ACTIONS = new Set(['batch-migrate', 'fix-tasks', 'extension', 'recover-template', 'align-coords', 'timetable-write', 'station-name-write', 'operating-rule-write']);
async function startTask(action, payload, context = null) {
  if(state.updating){toast('更新正在进行，请等待工具箱重启',true);return false;}
  if(state.cleanupBusy){toast('正在核对或清理文件，请稍后再启动任务。',true);return false;}
  // Reserve the single task slot before any await; a second click must not
  // reset the first task's polling state or its preview context.
  if (state.taskActive) { toast('已有后台任务，请等待完成或先取消。', true); return false; }
  if(state.sourceChanged&&payload.save&& !['accounting','diagnostic'].includes(payload.operation)){
    toast('原文件已更新，请先重新读取，再核对并写入。',true);
    return false;
  }
  if (WRITE_ACTIONS.has(action) && state.gameVersion && state.gameVersion.safe_to_write === false) {
    if (!confirm(`${state.gameVersion.note || '当前游戏版本尚未完全验证写入。'}\n\n工具仍只写入新存档、绝不覆盖原档。是否继续？`)) return;
  }
  try {
    state.taskAction = action; state.taskContext = context; state.pollFailures = 0; state.pollBusy = false; state.taskActive = true;
    if(payload.save){
      const attempts=state.readAttempts??=new Set();
      attempts.add(payload.operation ? action+'/'+payload.operation : action);
    }
    state.taskSource = {save:$('#save-select')?.value, revision:state.saveRevision, exportRevision:state.exportRevision, compareRevision:state.compareRevision, netdiffRevision:state.netdiffRevision, export:payload.export===$('#export-select')?.value?payload.export:null};
    if(['operating-rules','line-timetable','network-read','station-name-write','workspace'].includes(action)||(action==='autotrack'&&payload.operation!=='catalog'))window.holdLiveInputs?.();
    const started=await api('/api/task/start', { method:'POST', body:JSON.stringify({ action, ...payload }) });
    state.taskSource.taskId=started?.task_id;
    $('#task-dock').hidden = false; $('#task-progress').style.width = '2%'; $('#task-message').textContent = '正在准备任务…';
    const worker = ensureTicker();
    if (worker) worker.postMessage('start'); else fallbackLoop();
    pollOnce();
    return true;
  } catch (e) { finishTask(); if(action === 'autotrack') window.autotrackFailure?.(e.message); if(context?.demand) window.demandError?.(e.message); else if(context?.tagTree) window.tagTreeError?.(e.message); else if(context?.lineStyle) window.lineStyleError?.(e.message); else window.workspaceFailure?.(e.message); toast(e.message, true); return false; }
}
async function pollOnce() {
  if (state.pollBusy || !state.taskActive) return;
  state.pollBusy = true;
  const taskContext = state.taskContext, source = state.taskSource;
  try {
    const s = await api(`/api/task/status?_=${Date.now()}`, { timeoutMs: 12000 });
    if(source!==state.taskSource)return;
    if (source?.taskId && s.task_id!==source.taskId) {
      finishTask();
      return toast('任务已切换，请在任务记录中核对结果',true);
    }
    state.pollFailures = 0;
    if (s.state === 'running') {
      const p = s.progress || {}; $('#task-message').textContent = p.message || '正在后台处理…'; $('#task-progress').style.width = `${p.percent || 3}%`; return;
    }
    if (s.state === 'complete') {
      finishTask();
      const snapshot = ['line-timetable','network-read','track-geometry','operating-rules'].includes(s.action)
        || (s.action==='workspace' && s.result.operation==='catalog');
      const saveBound = snapshot || ['map-data','save-health','save-overview','analyze','ops-analyze','workspace',
        'align-coords','timetable-write','operating-rule-write','station-name-write','find-reference'].includes(s.action);
      if (saveBound && (!currentTaskSource(source) || (snapshot && s.result.save!==source?.save))) {
        if(s.result.output_save) {
          toast('新存档已创建，保留当前编辑内容 · '+s.result.output_save);
          await refreshFileLists();
        } else toast('存档已切换，请重新读取');
        return;
      }
      if ((s.action==='compare'&&source.compareRevision!==state.compareRevision) ||
          (s.action==='network-diff'&&source.netdiffRevision!==state.netdiffRevision))return;
      if(s.result.output_save)window.showWrittenCopy?.(s.result.output_save);
      if (snapshot) bindReadSnapshot(s.result);
      if (s.action === 'autotrack') { await window.autotrackResult?.(s.result, taskContext); }
      else if (s.action === 'workspace' && s.result.operation === 'demand') { await window.demandResult(s.result, taskContext); }
      else if (s.action === 'workspace' && s.result.operation === 'tag-tree') { await window.tagTreeResult(s.result, taskContext); }
      else if (s.action === 'workspace' && s.result.operation === 'line-style') { await window.lineStyleResult(s.result, taskContext); }
      else if (s.action === 'workspace') { await window.workspaceResult?.(s.result, taskContext); }
      else if (s.action === 'analyze') renderAnalysis(s.result);
      else if (s.action === 'inventory') renderInventory(s.result);
      else if (s.action === 'compare') renderCompare(s.result);
      else if (s.action === 'find-reference') renderReference(s.result);
      else if (s.action === 'map-data') { state.mapFromExport=true;state.pendingMap=null;state.networkSource=null;
        clearTimeout(state.mapRedrawTimer);state.mapRedrawTimer=null;state.mapDirty=false;
        if($('#view-map').classList.contains('active'))renderMapData(s.result);
        else {state.network=s.result;state.pendingMap=s.result;state.mapSvg=state.metroLayout=null;}
        renderBinderLines(); if (REALNET.ready) realnetDrawGame(); }
      else if (s.action === 'save-health') { renderSaveHealth(s.result); }
      else if (s.action === 'save-overview') { renderSaveOverview(s.result); }
      else if (s.action === 'line-timetable') { renderLineTimetable(s.result); }
      else if (s.action === 'operating-rules') { renderOperatingRules(s.result); }
      else if (s.action === 'ops-analyze') { renderOpsAnalyze(s.result); }
      else if (s.action === 'network-read') { onNetworkRead(s.result); }
      else if (s.action === 'track-geometry') { onTrackGeometry(s.result); }
      else if (s.action === 'align-coords') { await onAlignDone(s.result, taskContext); }
      else if (s.action === 'timetable-write') { onTimetableWriteDone(s.result); await refreshFileLists(); refreshOutputNames(); }
      else if (s.action === 'operating-rule-write') { onOperatingRuleWriteDone(s.result, taskContext); await refreshFileLists(); refreshOutputNames(); }
      else if (s.action === 'station-name-write') { onStationNamesDone(s.result); await refreshFileLists(); refreshOutputNames(); }
      else if (s.action === 'network-diff') renderNetworkDiff(s.result);
      else { toast(`新存档已创建：${s.result.output_save?.split(/[\\/]/).pop() || '操作完成'}`); await refreshFileLists(); refreshOutputNames(); }
      return;
    }
    if (s.state === 'failed') { finishTask(); if(s.action === 'autotrack') window.autotrackFailure?.(s.result?.error || '后台操作失败'); if(taskContext?.demand) window.demandError?.(s.result?.error || '后台操作失败'); else if(taskContext?.tagTree) window.tagTreeError?.(s.result?.error || '后台操作失败'); else if(taskContext?.lineStyle) window.lineStyleError?.(s.result?.error || '后台操作失败'); else window.workspaceFailure?.(s.result?.error || '后台操作失败'); toast(s.result?.error || '后台操作失败', true, s); return; }
  } catch (e) {
    if(!state.taskActive || state.taskSource!==source){ toast(e.message,true); return; }
    state.pollFailures = (state.pollFailures || 0) + 1;
    if (state.pollFailures <= 10) { $('#task-message').textContent = `连接中断，正在重试…(${state.pollFailures})`; return; }
    finishTask(); toast(`无法获取任务状态：${e.message}`, true);
  } finally {
    if(source===state.taskSource)state.pollBusy = false;
  }
}
// Snap the dock up to date the instant the window is shown again.
document.addEventListener('visibilitychange', () => { if (!document.hidden && state.taskActive) pollOnce(); });
async function refreshFileLists() {
  const data = await api('/api/bootstrap'); state.bootstrap = data; const saveValue=$('#save-select').value, exportValue=$('#export-select').value;
  setOptions($('#save-select'), data.files.saves); setOptions($('#export-select'), data.files.exports);
  setCompareOptions(data.files.exports);
  if ([...$('#save-select').options].some(x=>x.value===saveValue)) $('#save-select').value=saveValue;
  if ([...$('#export-select').options].some(x=>x.value===exportValue)) $('#export-select').value=exportValue;
  if(!exportValue)$('#export-select').value='';
  if ($('#export-select').value!==exportValue) $('#export-select').dispatchEvent(new Event('change'));
  if ($('#save-select').value!==saveValue) $('#save-select').dispatchEvent(new Event('change'));
}
async function updateCleanupPreview() {
  const options=cleanupOptions(),signature=JSON.stringify(options),sequence=(state.cleanupSequence||0)+1;
  state.cleanupSequence=sequence;invalidateCleanup();state.cleanupBusy=true;
  $('#cleanup-explanation').textContent='正在核对文件与保留规则；预览不会移走任何文件…';
  try {
    const data = await api('/api/cleanup/preview', { method:'POST', body:signature });
    if(sequence!==state.cleanupSequence||signature!==JSON.stringify(cleanupOptions()))return;
    state.cleanup=data.cleanup;state.cleanupSignature=signature;renderCleanup();
  } catch(e) { toast(e.message,true); }
  finally{if(sequence===state.cleanupSequence){state.cleanupBusy=false;syncCleanupSelection();}}
}
// ---- #10 批量扩展绑定器 ----
function binderGarageOnly(){return $('#binder-garage').checked&&!$('#binder-hold').checked&&!$('#binder-speed').checked;}
function refreshBinder(){
  state.binderRevision=(state.binderRevision||0)+1;
  state.binderChecklist=state.binderBinding=null;
  $('#binder-result').hidden=true;
  $('#binder-targets').hidden=!$('#binder-hold').checked;
  $('#binder-write-garage').closest('article').hidden=!binderGarageOnly();
  $('#binder-hold-s').disabled=!$('#binder-hold').checked;
  $('#binder-speed-kmh').disabled=$('#binder-speed-distance').disabled=!$('#binder-speed').checked;
}
function renderBinderLines() {
  if($('#binder-hold').checked)refreshBinder();
  const box = $('#binder-line-list'); if (!box) return;
  const lines = state.network?.lines || [];
  if (!lines.length) { box.innerHTML = '<div class="placeholder">请先选择存档，再载入线路。</div>'; return; }
  box.innerHTML = lines.map(l => {
    const c = lineColor(l.color); const service = l.stop_count > 1;
    return `<label class="map-line-option"><input class="binder-line-check" type="checkbox" value="${escapeHtml(l.id)}" data-name="${escapeHtml(l.name)}" data-code="${escapeHtml(l.code || '')}" ${service ? 'checked' : ''}><span class="line-swatch" style="background:${c}"></span><span><strong>${escapeHtml(l.name)}</strong><small>${escapeHtml(l.code || '')}${l.code ? ' · ' : ''}${l.stop_count} 站</small></span></label>`;
  }).join('');
}
function binderLoadLines() {
  if (state.network) { renderBinderLines(); toast('已载入线路'); return; }
  if($('#save-select').value)return $('#load-map-save').click();
  if (!$('#export-select').value) { toast('请先在游戏内导出时刻表数据，再到“总览与体检”刷新并选择生成的 JSON 文件', true); return; }
  startTask('map-data', { export: $('#export-select').value });
}
function binderAnalysisCurrent() {
  return !!state.analysis && state.analysis.save === $('#save-select').value && state.analysis.export === $('#export-select').value;
}
function loadBinderFleets() {
  if (!binderAnalysisCurrent()) {
    switchView('dashboard');
    $('#adv-json-box').open = true;
    $('#deep-scan-button').focus();
    toast('车队绑定需要先“核对存档与游戏导出”；请在游戏内导出时刻表数据，普通存档体检不包含这项信息。', true);
    return;
  }
  renderBinderFleets(); toast('已从“核对存档与游戏导出”的结果载入车队');
}
function renderBinderFleets() {
  const box = $('#binder-fleet-list'); if (!box) return;
  const schedules = (binderAnalysisCurrent() ? state.analysis.health_schedules || [] : []).filter(s => s.train_count > 0);
  box.innerHTML = schedules.length
    ? schedules.map(s => `<label class="schedule-option"><input class="binder-fleet-check" type="checkbox" value="${escapeHtml(s.name)}"><span><strong>${escapeHtml(s.name)}</strong><small>${s.train_count} 列车 · 已启用 ${s.garage_enabled}</small></span></label>`).join('')
    : '<div class="placeholder">请先在总览选择存档和游戏生成的时刻表数据，点击“核对存档与游戏导出”，再载入车队。</div>';
}
function selectedBinderLines() { return $$('.binder-line-check:checked').map(x => ({ id: x.value, name: x.dataset.name, code: x.dataset.code })); }
async function generateBinderMod() {
  const rules = { garage_join: $('#binder-garage').checked, arrival_hold: $('#binder-hold').checked, hold_seconds: +$('#binder-hold-s').value || 0, signal_speed_limit: $('#binder-speed').checked, speed_kmh: +$('#binder-speed-kmh').value || 40, speed_distance_m: +$('#binder-speed-distance').value || 800 };
  if (!rules.garage_join && !rules.arrival_hold && !rules.signal_speed_limit) { toast('请至少勾选一条规则', true); return; }
  const revision=state.binderRevision;
  const lines = rules.arrival_hold?selectedBinderLines():[];
  if ((rules.arrival_hold) && !lines.length) { toast('到站附加等待需要至少选择一条线路', true); return; }
  const payload = { name: $('#binder-name').value || '批量运营扩展包', id: $('#binder-id').value || '', ...rules };
  const btn = $('#binder-generate'); btn.disabled = true;
  try {
    const res = await api('/api/script/generate', { method: 'POST', body: JSON.stringify(payload) });
    if(revision!==state.binderRevision)return toast('规则已变更，请重新生成清单。',true);
    state.binderChecklist = buildBinderChecklist(rules, lines, res.meta);
    state.binderBinding = res.meta.binding;
    renderBinderResult(res, rules, lines);
    toast('已生成绑定模组与启用清单');
  } catch (e) { toast(e.message, true); } finally { btn.disabled = false; }
}
function buildBinderChecklist(rules, lines, meta) {
  const sections = [];
  if (rules.garage_join) sections.push({ rule: 'Timetable garage join', apply_to: '列车', how:meta?.binding?.binary_write_supported?'可在下方选择车队，批量写入副本。':'请在游戏中为相关列车启用。', targets: [] });
  if (rules.arrival_hold) sections.push({ rule: `Arrival hold (+${rules.hold_seconds}s)`, apply_to: '线路停站 (Line::Stop)', how: '在游戏中打开每条线路，给需要的停站启用 Arrival hold 扩展。', targets: lines.map(l => l.name + (l.code ? ` (${l.code})` : '')) });
  if (rules.signal_speed_limit) sections.push({ rule: `Signal speed limit (${rules.speed_kmh} km/h · ${rules.speed_distance_m} m 内)`, apply_to: '信号 (Signal)', how: '在游戏中框选目标信号并启用 Signal speed limit 扩展，按需调节限速和生效距离。', targets: [] });
  return { mod_id: meta?.script_id, mod_name: meta?.display_name, generated: new Date().toISOString(), sections };
}
function renderBinderResult(res, rules, lines) {
  const el = $('#binder-result'); el.hidden = false;
  const cl = state.binderChecklist;
  const secHtml = cl.sections.map(s => `<div class="bind-sec"><div class="bind-sec-head"><strong>${escapeHtml(s.rule)}</strong><span>作用对象：${escapeHtml(s.apply_to)}</span></div><p>${escapeHtml(s.how)}</p>${s.targets.length ? `<div class="bind-targets">${s.targets.map(t => `<span>${escapeHtml(t)}</span>`).join('')}</div>` : ''}</div>`).join('');
  const binding=res.meta.binding||{};
  el.innerHTML = `<div class="binder-dl"><button data-package="${escapeHtml(res.download_url.split('/').pop())}" data-jump="diagnostic">安装生成的模组</button><a class="primary-button" href="${res.download_url}" data-icon="import" download>下载模组 ZIP（${escapeHtml(res.meta.script_id)}）</a><button class="text-button" id="binder-export-json" data-icon="export">导出清单 JSON</button><button class="text-button" id="binder-export-csv" data-icon="export">导出清单 CSV</button></div><p class="plan-note">解压到 NIMBY Rails 的 private mods 目录并在游戏内启用模组，然后按下面的清单逐对象启用扩展。</p><div class="script-safety"><strong>${binding.binary_write_supported?'可批量写入':'仅游戏内绑定'}</strong><p>${escapeHtml(binding.binary_write_supported?'请在游戏中启用模组并保存一次，再核对导出，选择车队。':binding.reason||'')}</p></div><div class="bind-list">${secHtml}</div>`;
  $('#binder-export-json').addEventListener('click', () => exportBinderChecklist('json'));
  $('#binder-export-csv').addEventListener('click', () => exportBinderChecklist('csv'));
}
function exportBinderChecklist(kind) {
  const cl = state.binderChecklist; if (!cl) { toast('请先生成清单', true); return; }
  const stamp = timestamp(); let blob, filename;
  if (kind === 'json') { blob = new Blob([JSON.stringify(cl, null, 2)], { type: 'application/json' }); filename = `绑定清单_${stamp}.json`; }
  else {
    const esc = v => `"${String(v).replace(/"/g, '""')}"`;
    const rows = [['rule', 'apply_to', 'how', 'targets']];
    cl.sections.forEach(s => rows.push([s.rule, s.apply_to, s.how, s.targets.join(' | ')]));
    blob = new Blob(['\ufeff' + rows.map(r => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv' }); filename = `绑定清单_${stamp}.csv`;
  }
  const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = filename;
  document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 500);
  toast(`已导出 ${filename}`);
}
function binderWriteGarage() {
  if(!binderGarageOnly())return toast('当前组合需在游戏内逐项启用。',true);
  if (!binderAnalysisCurrent()) { loadBinderFleets(); return; }
  const schedules = $$('.binder-fleet-check:checked').map(x => x.value);
  if (!schedules.length) { toast('请至少选择一张车队', true); return; }
  if (!$('#save-select').value || !$('#export-select').value) { toast('请先在“总览与体检”选择存档与导出并完成体检', true); return; }
  if (state.binderBinding && !state.binderBinding.binary_write_supported) { toast(state.binderBinding.reason || '当前模组不能用于二进制批量绑定', true); return; }
  startTask('extension', { save: $('#save-select').value, export: $('#export-select').value, output: $('#binder-output').value, schedules, mode: 'add', script_id: 'stm_timetable_garage_join_1' });
}

const taskRoutes={
  stops:['timetable','停站时间','ttd-write'],theory:['timetable','试算班次与运行图','ttd-panel'],
  orders:['timetable','编辑运营指令','oprule-card'],headway:['timetable','班距与车辆缺口','headway-panel'],
  offset:['timetable','均匀发车偏移','plan-name'],exports:['dashboard','游戏时刻表 JSON 导出与核对','adv-json-box'],
  stations:['dashboard','修改站名','stationname-panel'],maker:['linestyle','制作图标包','ic-studio'],
  audit:['workspace','七天接续与车库'],corridor:['workspace','共线协调'],batch:['workspace','批量排班'],
  demand:['workspace','客流与出行需求'],accounting:['workspace','运营排行与统计 TSV'],
  departures:['workspace','车站发车'], extendLine:['workspace','延伸线路'],
  deadlock:['workspace','死锁排查'],
  stationOwners:['workspace','车站归属'], fleetNames:['workspace','车队命名'], serviceCheck:['workspace','运营核对'],
  diagnostic:['workspace','模组安装与诊断'],tasks:['workspace','任务与验收']
};
function goTask(id){
  const [view,,anchor]=taskRoutes[id]||[id];
  switchView(view,taskRoutes[id]?id:undefined);
  if(id==='headway'&&!state.saveHealth&&!state.analysis&&window.canAutoRead('save-health'))$('#scan-button').click();
  if(id==='maker'&&$('#ic-studio').hidden)$('#ic-open').click();
  if(id==='orders'&&!OPR.groups.length&&window.canAutoRead('operating-rules'))$('#oprule-read').click();
  if(id==='stations'&&!state.saveOverview&&window.canAutoRead('save-overview'))$('#overview-read').click();
  const node=anchor&&document.getElementById(anchor);
  for(let el=node;el;el=el.parentElement)if(el.tagName==='DETAILS')el.open=true;
  if(node)node.scrollIntoView({block:'start'});
  else window.scrollTo(0,0);
}
document.addEventListener('click',e=>{
  const link=e.target.closest('[data-jump]');
  if(link){
    state.requestedMod=link.dataset.package||'';
    goTask(link.dataset.jump);
    if(link.id==='active-source')$('#save-select').focus();
    if(link.dataset.package){
      const picker=$('#ws-mod-package');
      picker.closest('details').open=true;
      picker.scrollIntoView({block:'center'});
    }
  }
});
$('#main-nav').addEventListener('click', e => { const b=e.target.closest('[data-view]'); if(b) goTask(b.dataset.view); });

/* ---- Command palette (Ctrl/Cmd+K) + keyboard view switching ---- */
const CMDK = { open:false, items:[], filtered:[], cursor:0 };
function cmdkBuild() {
  CMDK.items = Object.keys(viewMeta).map((k, i) => ({ view:k, icon:ToolkitIcons.svg(k), title:viewMeta[k][1], sub:viewMeta[k][0], idx:i+1 }));
  for(const [view,[parent,title]] of Object.entries(taskRoutes))CMDK.items.push({view,title,icon:ToolkitIcons.svg(view),sub:viewMeta[parent][1]});
}
function cmdkRender() {
  const list = $('#cmdk-list');
  list.innerHTML = CMDK.filtered.length ? CMDK.filtered.map((it, i) =>
    `<button class="cmdk-item${i===CMDK.cursor?' on':''}" data-view="${it.view}"><span class="cmdk-ic">${it.icon}</span><span class="cmdk-tt">${escapeHtml(it.title)}</span><small>${escapeHtml(it.sub)}</small>${it.idx<=9?`<kbd>Alt+${it.idx}</kbd>`:''}</button>`
  ).join('') : '<div class="cmdk-empty">没有匹配的功能</div>';
  if (CMDK.open) list.querySelector('.cmdk-item.on')?.scrollIntoView({block:'nearest'});
}
function cmdkFilter(q) {
  q = (q||'').trim().toLowerCase();
  CMDK.filtered = !q ? CMDK.items.slice() : CMDK.items.filter(it => (it.title+it.sub+it.view).toLowerCase().includes(q));
  CMDK.cursor = 0; cmdkRender();
}
$('#command-open').addEventListener('click',cmdkOpen);
function cmdkOpen() {
  CMDK.returnTo = document.activeElement;
  if (!CMDK.items.length) cmdkBuild();
  CMDK.open = true;
  $('#cmdk').hidden = false;
  const inp = $('#cmdk-input');
  inp.value = '';
  cmdkFilter('');
  inp.focus({preventScroll:true});
}
function cmdkClose() { CMDK.open=false; $('#cmdk').hidden=true; CMDK.returnTo?.focus({preventScroll:true}); }
function cmdkChoose(view) { cmdkClose(); if(view) goTask(view); }
$('#cmdk-input')?.addEventListener('input', e => cmdkFilter(e.target.value));
$('#cmdk-list')?.addEventListener('click', e => { const b=e.target.closest('[data-view]'); if(b) cmdkChoose(b.dataset.view); });
$('#cmdk')?.addEventListener('mousedown', e => { if(e.target.id==='cmdk') cmdkClose(); });
document.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if ((e.ctrlKey||e.metaKey) && k==='k') { e.preventDefault(); CMDK.open?cmdkClose():cmdkOpen(); return; }
  if (CMDK.open) {
    if (k==='escape') { e.preventDefault(); cmdkClose(); }
    else if (k==='arrowdown') { e.preventDefault(); CMDK.cursor=Math.min(CMDK.cursor+1,CMDK.filtered.length-1); cmdkRender(); }
    else if (k==='arrowup') { e.preventDefault(); CMDK.cursor=Math.max(CMDK.cursor-1,0); cmdkRender(); }
    else if (k==='enter') { e.preventDefault(); cmdkChoose(CMDK.filtered[CMDK.cursor]?.view); }
    return;
  }
  if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-9]$/.test(e.key)) {
    const keys = Object.keys(viewMeta); const target = keys[parseInt(e.key,10)-1];
    if (target) { e.preventDefault(); switchView(target); }
  }
});
$('#refresh-files').addEventListener('click', async()=>{if(window.checkLiveFiles)await window.checkLiveFiles();else await refreshFileLists(); toast('文件列表已刷新');});
$('#select-latest').addEventListener('click',()=>window.followLatestNow?.());
$('#overview-read')?.addEventListener('click',()=>{ const save=$('#save-select')?.value; if(!save)return toast('请先选择存档',true); startTask('save-overview',{save}); });
$('#stationname-write')?.addEventListener('click',()=>{
  window.writeStationNames?.();
});
$('#timetable-read')?.addEventListener('click', () => { const save = $('#save-select')?.value; if (!save) return toast('请先选择存档', true); startTask('line-timetable', { save }); });
$('#ops-read')?.addEventListener('click', () => {
  const save = $('#save-select')?.value; if (!save) return toast('请先选择存档', true);
  const payload = { save };
  if ($('#ops-use-export')?.checked && $('#export-select')?.value) payload.export = $('#export-select').value;
  const t = parseInt($('#ops-target')?.value, 10);
  if (t > 0) payload.target_headway = t;
  startTask('ops-analyze', payload);
});
$('#headway-calc')?.addEventListener('click', calcHeadwayPlan);
$('#headway-export')?.addEventListener('click', exportHeadwayPlan);
$('#save-select').addEventListener('change', resetSaveViews);
$('#save-select').addEventListener('change', refreshOutputNames);
$('#save-dir-box')?.addEventListener('toggle', e => { e.target.dataset.userToggled = '1'; });
$('#save-dir-apply')?.addEventListener('click', () => applySaveDir($('#save-dir-input').value));
$('#save-dir-input')?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); applySaveDir($('#save-dir-input').value); } });
$('#save-dir-detect')?.addEventListener('click', async () => {
  try {
    const res = await api('/api/config/save-dir', { method: 'POST', body: JSON.stringify({ detect: true }) });
    state.bootstrap.files=res.files;
    setOptions($('#save-select'), res.files.saves); setOptions($('#export-select'), res.files.exports); setCompareOptions(res.files.exports); refreshOutputNames();
    $('#save-select').dispatchEvent(new Event('change'));
    renderSaveDir(res.save_status);
    toast(res.save_status.has_saves ? `已重新检测，找到 ${res.save_status.save_count} 份存档` : '已重新检测，但未找到存档目录', !res.save_status.has_saves);
    window.resetLiveFiles?.(res.files);
  } catch (e) { toast(e.message, true); }
});
$('#analytics-read').onclick=()=>$('#scan-button').click();
$('#scan-button').addEventListener('click',()=>{
  const save=$('#save-select')?.value; if(!save) return toast('请先选择存档',true);
  const payload={save}; const t=parseInt($('#ops-target')?.value,10); if(t>0) payload.target_headway=t;
  startTask('save-health',payload);
});
$('#deep-scan-button')?.addEventListener('click',()=>{
  const save=$('#save-select')?.value, exp=$('#export-select')?.value;
  if(!save) return toast('请先选择存档',true);
  if(!exp) return toast('请先在游戏中暂停并保存，再导出时刻表数据；回到这里刷新文件，选择生成的 Timetable Export JSON',true);
  startTask('analyze',{save,export:exp});
});
$('#migrate-button').addEventListener('click',()=>{ const pairs=$$('.pair-check:checked').map(x=>x.dataset.pair); if(!pairs.length)return toast('请至少勾选一组迁移方案',true); startTask('batch-migrate',{save:$('#save-select').value,export:$('#export-select').value,output:$('#migration-output').value,pairs,garage_join:$('#garage-join').checked}); });
$('#toggle-schedules').addEventListener('click',()=>{const boxes=$$('.schedule-check'); const all=boxes.length&&boxes.every(x=>x.checked); boxes.forEach(x=>x.checked=!all); $('#toggle-schedules').textContent=all?'全选':'清空';});
$('#fix-button').addEventListener('click',()=>{
  const checked=$$('.repair-check:checked');
  if(!checked.length)return toast('请至少勾选一个可修复任务',true);
  const pairs=checked.filter(x=>x.dataset.repairType==='retire_overlap').map(x=>x.dataset.repairValue);
  const depot_schedules=checked.filter(x=>x.dataset.repairType==='depot_x1').map(x=>x.dataset.repairValue);
  startTask('fix-tasks',{save:$('#save-select').value,export:$('#export-select').value,output:$('#fix-output').value,pairs,depot_schedules});
});
$('#load-map-save').onclick=()=>$('#realnet-read-save').click();
$('#realnet-route').onclick=()=>{if(window.autotrackWaypoints(REALNET.pins.map(p=>[p.lng,p.lat])))switchView('autotrack');};
$('#load-lines').addEventListener('click',()=>{ if(!$('#export-select').value)return toast('请先在“总览与体检”选择游戏导出的时刻表 JSON。',true); startTask('map-data',{export:$('#export-select').value}); });
$('#draw-map').addEventListener('click',drawTransitMap);
$('#export-map-svg').addEventListener('click',exportMapSvg);
$('#export-map-json').addEventListener('click',exportMapJson);
$('#map-apply-selection').addEventListener('click',drawTransitMap);
$('#map-auto-draw').addEventListener('change',e=>{
  state.mapAutoOverride=e.target.checked;
  if(state.mapDirty)queueMapSelection();
  else $('#map-draw-hint').textContent=e.target.checked?'':'选好后点“更新线路图”即可绘制。';
});
$('#map-export-save').addEventListener('click',()=>saveMapExportFolder());
$('#map-export-default').addEventListener('click',()=>saveMapExportFolder(true));
$('#map-all-labels').addEventListener('change',drawTransitMap);
$('#map-show-ids').addEventListener('change',drawTransitMap);
$('#map-label-format').addEventListener('change',drawTransitMap);
$('#map-curved').addEventListener('change',drawTransitMap);
function updateMapStyleControls() {
  $('#map-label-format-wrap').hidden=mapStyle()==='strip';
  $('#map-orient-wrap').hidden=mapStyle()!=='strip';
  $('#map-metro-theme-wrap').hidden=mapStyle()!=='metro';
  $('#map-transfer-wrap').hidden=mapStyle()!=='metro';
  $('#map-layout-wrap').hidden=mapStyle()!=='metro';
  $('#map-express-wrap').hidden=mapStyle()!=='metro';
  $('#map-merge-wrap').hidden=mapStyle()!=='metro';
  $('#map-curved').disabled=['schematic','metro','strip'].includes(mapStyle());
  if(mapStyle()==='metro'){$('#map-all-labels').checked=true;if(+$('#map-fontsize').value===11)$('#map-fontsize').value=16;}
}
$('#map-style').addEventListener('change',()=>{updateMapStyleControls();drawTransitMap();});
function applyMapZoom() {
  const svg=state.mapSvg;if(!svg)return;
  const zoom=$('#map-zoom').value,{width,height}=svg.viewBox.baseVal,canvas=$('#map-canvas');
  const old=svg.getBoundingClientRect(),frame=canvas.getBoundingClientRect();
  const cx=old.width>canvas.clientWidth?(frame.left+canvas.clientWidth/2-old.left)/old.width:0.5;
  const cy=old.height>canvas.clientHeight?(frame.top+canvas.clientHeight/2-old.top)/old.height:0.5;
  const fit=Math.min(Math.max(200,canvas.clientWidth-2)/width,Math.max(300,Math.min(820,window.innerHeight*0.72))/height);
  svg.style.width=width*(zoom==='fit'?fit:Number(zoom))+'px';
  svg.style.maxWidth='none';
  const rect=svg.getBoundingClientRect();
  canvas.scrollLeft=zoom==='fit'?0:rect.width*cx-canvas.clientWidth/2;
  canvas.scrollTop=zoom==='fit'?0:rect.height*cy-canvas.clientHeight/2;
}
function resetMapFind() {
  state.mapSearch=null;
  state.mapSvg?.querySelector('[data-map-focus]')?.remove();
  $('#map-find-result').textContent='';
}
function findMapStation() {
  flushMapSelection();
  const svg=state.mapSvg,input=$('#map-find'),out=$('#map-find-result');
  if(!svg||mapStyle()==='strip')return;
  const q=input.value.trim().toLocaleLowerCase();
  if(!q){resetMapFind();input.focus();return;}
  if(state.mapSearch?.q!==q){
    const matches=[];
    for(const marker of svg.querySelectorAll('[data-station]')){
      const id=marker.getAttribute('data-station'),name=String(state.network.stations[id]?.name||id);
      const key=name.toLocaleLowerCase();
      if(key.includes(q)||id.toLocaleLowerCase()===q)matches.push({marker,name,id,exact:key===q});
    }
    state.mapSearch={q,matches:matches.sort((a,b)=>Number(b.exact)-Number(a.exact)),i:0};
  }
  const result=state.mapSearch,n=result.matches.length;
  svg.querySelector('[data-map-focus]')?.remove();
  if(!n){out.textContent='当前图中没有匹配的车站。';return;}
  const {marker,name,id}=result.matches[result.i];
  out.textContent=(result.i+1)+' / '+n+' · '+name+' · '+id;
  result.i=(result.i+1)%n;
  const zoom=$('#map-zoom');
  if(zoom.value==='fit'||Number(zoom.value)<1){zoom.value='1';applyMapZoom();}
  const canvas=$('#map-canvas'),frame=canvas.getBoundingClientRect(),rect=marker.getBoundingClientRect();
  const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
  canvas.scrollLeft+=x-frame.x-canvas.clientWidth/2;
  canvas.scrollTop+=y-frame.y-canvas.clientHeight/2;
  const bbox=marker.getBBox(),cx=bbox.x+bbox.width/2,cy=bbox.y+bbox.height/2;
  const r=Math.max(bbox.width,bbox.height)/2+5;
  const ring=svgEl('g',{'data-map-focus':id,transform:marker.getAttribute('transform'),'pointer-events':'none'});
  for(const [stroke,width] of [['#fff',6],['#082a42',3]]){
    ring.appendChild(svgEl('circle',{cx,cy,r,fill:'none',stroke,'stroke-width':width}));
  }
  marker.parentElement.appendChild(ring);
}
$('#map-find').addEventListener('input',resetMapFind);
$('#map-find').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();findMapStation();}});
$('#map-find-next').addEventListener('click',findMapStation);
const mapViewport=$('#map-canvas');
let mapPan=null;
mapViewport.addEventListener('pointerdown',e=>{
  if(e.button!==0||e.pointerType!=='mouse'||!state.mapSvg?.contains(e.target)||e.target.closest('text'))return;
  mapViewport.setPointerCapture(e.pointerId);
  mapViewport.classList.add('panning');
  mapPan={id:e.pointerId,x:e.clientX+mapViewport.scrollLeft,y:e.clientY+mapViewport.scrollTop};
});
mapViewport.addEventListener('pointermove',e=>{
  if(mapPan?.id!==e.pointerId)return;
  mapViewport.scrollLeft=mapPan.x-e.clientX;mapViewport.scrollTop=mapPan.y-e.clientY;
});
mapViewport.addEventListener('lostpointercapture',()=>{mapPan=null;mapViewport.classList.remove('panning');});
$('#map-zoom').addEventListener('change',applyMapZoom);
window.addEventListener('resize',()=>{if($('#map-zoom').value==='fit'&&$('#view-map').classList.contains('active'))applyMapZoom();});
$('#map-orient').addEventListener('change',drawTransitMap);
['#map-fontsize','#map-width','#map-height','#map-linewidth','#map-dotscale','#map-gap'].forEach(sel=>{
  const el=$(sel);
  el.addEventListener('input',()=>{
    clearTimeout(state.mapRedrawTimer);
    if(state.network)state.mapRedrawTimer=setTimeout(drawTransitMap,220);
  });
  el.addEventListener('change',()=>{if(state.mapRedrawTimer&&state.network)drawTransitMap();});
});
$('#map-reset-adv')?.addEventListener('click',()=>{ const d={'map-fontsize':11,'map-width':1400,'map-height':940,'map-linewidth':6,'map-dotscale':1,'map-gap':66}; Object.entries(d).forEach(([k,v])=>{ const el=$('#'+k); if(el) el.value=v; }); if(state.network) drawTransitMap(); toast('已重置为默认排版'); });
$('#map-select-all').addEventListener('click',()=>selectVisibleMapLines('all'));
$('#map-clear').addEventListener('click',()=>selectVisibleMapLines('none'));
$('#map-select-service').addEventListener('click',()=>selectVisibleMapLines('service'));
$('#map-clear-all').addEventListener('click',()=>{state.mapSelected?.clear();renderMapLineList();queueMapSelection();});
$('#map-line-search').addEventListener('input',renderMapLineList);
$('#map-tag-expand').addEventListener('click',e=>{
  e.currentTarget.setAttribute('aria-expanded',String($('#map-tag-picker').hidden));
  renderMapTagSummary();
});
$('#map-tag-search').addEventListener('input',renderMapTagOptions);
$('#map-tag-reset').addEventListener('click',()=>resetMapTagFilter());
$('#map-tag-mode').addEventListener('change',e=>{
  state.mapTags.mode=e.target.value;
  updateMapTagScope();
});
$('#map-tag-descendants').addEventListener('change',e=>{
  state.mapTags.descendants=e.target.checked;
  renderMapTagOptions();updateMapTagScope();
});
$('#map-tag-options').addEventListener('change',e=>{
  const input=e.target;
  if(input.checked)state.mapTags.selected.add(input.value);
  else state.mapTags.selected.delete(input.value);
  updateMapTagScope();
});
$('#map-tag-active').addEventListener('click',e=>{
  const button=e.target.closest('button');
  if(!button)return;
  state.mapTags.selected.delete(button.value);
  renderMapTagOptions();updateMapTagScope();
});
$('#map-line-sort').addEventListener('change',renderMapLineList);
$('#map-only-selected').addEventListener('change',renderMapLineList);
$('#map-metro-theme').addEventListener('change',()=>{ $('#map-style').value='metro';updateMapStyleControls();$('#map-metro-orientation').value=$('#map-metro-theme').value==='atlas'?'v':'h';$('#map-zoom').value='fit';drawTransitMap(); });
$('#map-metro-orientation').addEventListener('change',drawTransitMap);
$('#map-transfer-style').addEventListener('change',drawTransitMap);
$('#map-metro-layout').addEventListener('change',drawTransitMap);
$('#map-merge-branches').addEventListener('change',drawTransitMap);
$('#map-parallel-express').addEventListener('change',drawTransitMap);
$('#map-branch-group').addEventListener('click',()=>setMapBranchGroup('group'));
$('#map-branch-independent').addEventListener('click',()=>setMapBranchGroup('independent'));
$('#map-branch-auto').addEventListener('click',()=>setMapBranchGroup('auto'));
$('#map-line-list').addEventListener('change',e=>{
  if(!e.target.classList.contains('map-line-check'))return;
  const id=e.target.value; if(e.target.checked)state.mapSelected.add(id);else state.mapSelected.delete(id);
  if($('#map-only-selected').checked||$('#map-line-sort').value==='selected-first')renderMapLineList();
  else mapSelectionSummary();
  queueMapSelection();
});
$('#realnet-cache-start').onclick=()=>realnetSetOverlay($('#realnet-overlay').value, true);
$('#realnet-cache-panel').onclick=()=>switchView('tilecache');
$('#realnet-base').addEventListener('change',()=>realnetSetBase($('#realnet-base').value));
$('#realnet-overlay').addEventListener('change',()=>realnetSetOverlay($('#realnet-overlay').value));
$('#realnet-show-game').addEventListener('change',realnetDrawGame);
$('#realnet-show-signals')?.addEventListener('change',realnetDrawSignals);
$('#realnet-show-tracks')?.addEventListener('change',()=>{ if($('#realnet-show-tracks').checked && !(state.trackSegments||[]).length){ const save=$('#save-select')?.value; if(!save)return toast('请先在“总览与体检”选择存档',true); return startTask('track-geometry',{save}); } realnetDrawTracks(); });
$('#realnet-read-save')?.addEventListener('click',()=>{ const save=$('#save-select')?.value; if(!save)return toast('请先在“总览与体检”选择存档',true); startTask('network-read',{save}); });
$('#realnet-read-tracks')?.addEventListener('click',()=>{ const save=$('#save-select')?.value; if(!save)return toast('请先在“总览与体检”选择存档',true); startTask('track-geometry',{save}); });
$('#align-add')?.addEventListener('click',alignAdd);
$('#align-generate')?.addEventListener('click',alignGenerate);
$('#align-clear')?.addEventListener('click',()=>{ state.alignList=[]; renderAlignList(); });
$('#align-list')?.addEventListener('click',e=>{ const del=e.target.closest('[data-align-del]'); if(del){ state.alignList.splice(+del.dataset.alignDel,1); renderAlignList(); } });
$('#realnet-go').addEventListener('click',realnetSearch);
$('#realnet-search').addEventListener('keydown',e=>{ if(e.key==='Enter') realnetSearch(); });
$('#realnet-fit-game').addEventListener('click',realnetFitGame);
$('#realnet-export-geojson').addEventListener('click',()=>exportPins('geojson'));
$('#realnet-export-csv').addEventListener('click',()=>exportPins('csv'));
$('#realnet-clear-pins').addEventListener('click',()=>{ if(!REALNET.pins.length)return; if(!confirm('清空所有规划针？此操作不可撤销。'))return; REALNET.pins=[]; saveJson('nimby_realnet_pins',REALNET.pins); renderRealnetPins(); });
$('#realnet-import-stations').addEventListener('click',importRealStations);
$('#realnet-import-lines').addEventListener('click',importRealLines);
$('#realnet-import-to-pins').addEventListener('click',importedToPins);
$('#realnet-import-clear').addEventListener('click',()=>{ REALNET.imported=[]; renderImported(); });
$('#realnet-lines-json')?.addEventListener('click',()=>exportRealLines('json'));
$('#realnet-lines-csv')?.addEventListener('click',()=>exportRealLines('csv'));
$('#realnet-lines-clear')?.addEventListener('click',clearRealLines);
$('#realnet-pin-list').addEventListener('click',e=>{
  const go=e.target.closest('[data-pin-go]'), rn=e.target.closest('[data-pin-rename]'), del=e.target.closest('[data-pin-del]');
  if(go){ const p=REALNET.pins[+go.dataset.pinGo]; if(p) REALNET.map.setView([p.lat,p.lng],14); }
  else if(rn){ const i=+rn.dataset.pinRename; const p=REALNET.pins[i]; const name=prompt('规划点名称',p.name); if(name!==null){ p.name=name.trim()||p.name; saveJson('nimby_realnet_pins',REALNET.pins); renderRealnetPins(); } }
  else if(del){ const i=+del.dataset.pinDel; REALNET.pins.splice(i,1); saveJson('nimby_realnet_pins',REALNET.pins); renderRealnetPins(); }
});
$('#run-netdiff').addEventListener('click',()=>{ const before=$('#netdiff-before').value, after=$('#netdiff-after').value; if(!before||!after)return toast('请先到“总览与体检”刷新文件列表，再选择两份游戏导出的时刻表数据',true); if(before===after)return toast('请选择两份不同的导出',true); startTask('network-diff',{before,after}); });
$('#analytics-search').addEventListener('input', drawAnalyticsList);
$('#analytics-filter').addEventListener('change', drawAnalyticsList);
$('#export-report-csv').addEventListener('click', () => exportReport('csv'));
$('#export-report-json').addEventListener('click', () => exportReport('json'));
$('#run-inventory').addEventListener('click',()=>startTask('inventory',{limit:12}));
$('#run-compare').addEventListener('click',()=>{
  const before=$('#compare-before').value, after=$('#compare-after').value;
  if(!before||!after)return toast('请先完成体检以载入导出列表',true);
  if(before===after)return toast('请选择两份不同的导出',true);
  startTask('compare',{before,after});
});
function extensionTask(mode){const schedules=$$('.schedule-check:checked').map(x=>x.value); if(!schedules.length)return toast('请至少选择一张时刻表',true); startTask('extension',{save:$('#save-select').value,export:$('#export-select').value,output:$('#extension-output').value,schedules,mode});}
$('#add-extension').addEventListener('click',()=>extensionTask('add')); $('#remove-extension').addEventListener('click',()=>extensionTask('remove'));
$('#view-binder').addEventListener('input',e=>{
  if(e.target.closest('.binder-rules,#binder-line-list,#binder-name'))refreshBinder();
  if(e.target.id==='binder-hold'&&e.target.checked&&!state.network&&!state.taskActive&&$('#save-select').value)binderLoadLines();
});
refreshBinder();
$('#binder-load-lines')?.addEventListener('click',binderLoadLines);
$('#binder-lines-all')?.addEventListener('click',()=>{$$('.binder-line-check').forEach(x=>x.checked=true);refreshBinder();});
$('#binder-lines-none')?.addEventListener('click',()=>{$$('.binder-line-check').forEach(x=>x.checked=false);refreshBinder();});
$('#binder-generate')?.addEventListener('click',generateBinderMod);
$('#binder-load-fleets')?.addEventListener('click',loadBinderFleets);
$('#binder-fleets-all')?.addEventListener('click',()=>$$('.binder-fleet-check').forEach(x=>x.checked=true));
$('#binder-fleets-none')?.addEventListener('click',()=>$$('.binder-fleet-check').forEach(x=>x.checked=false));
$('#binder-write-garage')?.addEventListener('click',binderWriteGarage);
$('#save-cleanup-settings').addEventListener('click',async()=>{try{await api('/api/settings',{method:'POST',body:JSON.stringify({enabled:$('#cleanup-enabled').checked,days:+$('#cleanup-days').value,keep:+$('#cleanup-keep').value})}); await updateCleanupPreview(); toast('自动清理规则已保存');}catch(e){toast(e.message,true);}});
$$('[data-clean-mode]').forEach(b=>b.addEventListener('click',()=>{$$('[data-clean-mode]').forEach(x=>x.classList.toggle('active',x===b));state.cleanMode=b.dataset.cleanMode;updateCleanupPreview();}));
$('#refresh-cleanup').addEventListener('click',updateCleanupPreview);
['#cleanup-days','#cleanup-keep','#cleanup-maps','#cleanup-timetables','#save-select','#export-select','#compare-before','#compare-after','#netdiff-before','#netdiff-after'].forEach(id=>$(id).addEventListener('change',invalidateCleanup));
$('#execute-cleanup').addEventListener('click',async()=>{
  const c=state.cleanup,chosen=cleanupChosen(),options=cleanupOptions();
  if(state.cleanupBusy||state.taskActive)return toast('请等待当前任务完成后再清理',true);
  if(state.cleanupSignature!==JSON.stringify(options))return toast('请刷新清理预览',true);
  if(!chosen.length)return;
  if(!confirm(`仅将勾选的 ${chosen.length} 组文件移入 Windows 回收站，共 ${formatBytes(chosen.reduce((sum,x)=>sum+x.bytes,0))}。旧导出可能仍有用途，确定不再需要吗？`))return;
  state.cleanupBusy=true;syncCleanupSelection();
  try{
    const d=await api('/api/cleanup/execute',{method:'POST',body:JSON.stringify({...options,token:c.token,selected:chosen.map(x=>x.path)})});
    toast(`已将 ${d.result.moved_group_count} 组文件移入回收站，可从回收站恢复`);
    await refreshFileLists();await updateCleanupPreview();
  }catch(e){invalidateCleanup();toast(e.message,true);}
  finally{state.cleanupBusy=false;syncCleanupSelection();}
});
$('#recover-target').addEventListener('change',()=>{
  state.reference=null;state.referenceCandidates=[];
  $('#reference-list').replaceChildren();$('#recover-btn').disabled=true;
});
$('#find-reference-btn').addEventListener('click',()=>{
  const target=$('#recover-target').value;
  if(!target)return toast('没有可恢复的空白模板',true);
  if(!$('#export-select').value)return toast('请先在“总览与体检”选择导出并完成体检',true);
  startTask('find-reference',{export:$('#export-select').value,target,limit:15});
});
$('#recover-btn').addEventListener('click',()=>{
  const target=$('#recover-target').value;
  if(!state.reference||state.reference.target!==target)return toast('请先选择一个历史车队',true);
  if(!target)return toast('请选择目标模板',true);
  startTask('recover-template',{save:$('#save-select').value,export:$('#export-select').value,output:$('#recover-output').value,reference_export:state.reference.export,reference_source:state.reference.source,target,garage_join:$('#recover-garage').checked});
});
$('#calculate-plan').addEventListener('click',calculatePlan);
$('#planner-results').addEventListener('click',async e=>{const btn=e.target.closest('[data-copy]');if(!btn||!state.planCopy)return;const text=state.planCopy[btn.dataset.copy]||'';try{await navigator.clipboard.writeText(text);toast('已复制到剪贴板');}catch(err){const ta=document.createElement('textarea');ta.value=text;document.body.appendChild(ta);ta.select();try{document.execCommand('copy');toast('已复制到剪贴板');}catch(_){toast('复制失败，请手动选择',true);}ta.remove();}});
$('#export-plan').addEventListener('click',()=>{if(!state.plan)return;const blob=new Blob([JSON.stringify(state.plan,null,2)],{type:'application/json'});const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=`${state.plan.name.replace(/[\\/:*?"<>|]/g,'_')}_plan.json`;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),500);});
function vehiclePayload(){
  const num=(id)=>Number($(id).value);
  const payload = {
    mod_name:$('#veh-mod-name').value, author:$('#veh-author').value, version:$('#veh-version').value,
    model_name:$('#veh-model-name').value, model_id:$('#veh-model-id').value,
    role:$('#veh-role').value, power_type:$('#veh-power-type').value, gauge:$('#veh-gauge').value,
    year_introduced:num('#veh-year'), country:$('#veh-country').value,
    two_cabs:$('#veh-two-cabs').checked, middle_enabled:$('#veh-middle-enabled').checked,
    middle_min:num('#veh-middle-min'), middle_def:num('#veh-middle-def'), middle_max:num('#veh-middle-max'),
    head_length:num('#veh-head-length'), head_width:num('#veh-head-width'), head_max_speed:num('#veh-head-max-speed'),
    head_power:num('#veh-head-power'), head_empty_mass:num('#veh-head-empty-mass'), head_price:num('#veh-head-price'),
    head_max_pax:num('#veh-head-max-pax'), head_standing_pax:num('#veh-head-standing-pax'),
    middle_length:num('#veh-middle-length'), middle_width:num('#veh-middle-width'), middle_max_speed:num('#veh-middle-max-speed'),
    middle_power:num('#veh-middle-power'), middle_empty_mass:num('#veh-middle-empty-mass'), middle_price:num('#veh-middle-price'),
    middle_max_pax:num('#veh-middle-max-pax'), middle_standing_pax:num('#veh-middle-standing-pax'),
    body_color:$('#veh-body-color').value, window_color:$('#veh-window-color').value, door_color:$('#veh-door-color').value,
  };
  if ($('#veh-advanced-enabled').checked) {
    let advanced;
    try { advanced = JSON.parse($('#veh-advanced-json').value || '{}'); }
    catch (e) { throw new Error(`高级结构 JSON 无法解析：${e.message}`); }
    if (!Array.isArray(advanced.units) || !advanced.units.length) throw new Error('高级结构至少需要一个 units 项');
    payload.units = advanced.units;
    payload.compositions = advanced.compositions;
    if (advanced.tags) payload.tags = advanced.tags;
  }
  return payload;
}
function cleanVehicleId(value, fallback='custom_train') {
  let id=String(value||'').trim().replace(/[^a-zA-Z0-9_]+/g,'_').replace(/^_+|_+$/g,'').toLowerCase() || fallback;
  if (/^\d/.test(id)) id='t_'+id; return id.slice(0,48);
}
function currentAdvancedVehicle(){
  const advanced=$('#veh-advanced-enabled').checked;$('#veh-advanced-enabled').checked=false;
  let p;try{p={...vehiclePayload()};}finally{$('#veh-advanced-enabled').checked=advanced;}
  const base=cleanVehicleId(p.model_id), cab=`${base}_cab`, car=`${base}_car`;
  const common=(prefix,id,name,tags,cabEnds)=>({
    id,name_en:name,category:p.model_name,tags,length:p[`${prefix}_length`],width:p[`${prefix}_width`],max_speed:p[`${prefix}_max_speed`],
    max_acceleration:1,max_regular_braking:1,max_emergency_braking:1.4,max_tractive_effort:0,power:p[`${prefix}_power`],empty_mass:p[`${prefix}_empty_mass`],
    price:p[`${prefix}_price`],max_pax:p[`${prefix}_max_pax`],standing_pax:p[`${prefix}_standing_pax`],pax_doors_per_side:2,
    allow_player_composition:true,cost_per_km:0,cost_per_km_per_pax:.02,cost_per_day:prefix==='head'?400:300,
    front_coupler:true,back_coupler:true,cab_ends:cabEnds
  });
  const units=[common('head',cab,`${p.model_name} cab car`,['control','sitting',p.power_type,p.gauge],'both')];
  const parts=[{unit_id:cab}];
  if(p.middle_enabled){units.push(common('middle',car,`${p.model_name} car`,['coach','sitting',p.gauge],'none'));parts.push({unit_id:car,min:p.middle_min,default:p.middle_def,max:p.middle_max});}
  if(p.two_cabs)parts.push({unit_id:cab,flip:true});
  return {units,compositions:[{id:`${base}_compo`,name:p.model_name,parts}]};
}
$('#veh-build-advanced').addEventListener('click',()=>{
  try{$('#veh-advanced-json').value=JSON.stringify(currentAdvancedVehicle(),null,2);$('#veh-advanced-enabled').checked=true;toast('已转换，可直接增删车辆单元和编组');}catch(e){toast(e.message,true);}
});
async function scanVehicleCatalog(){
  const button=$('#veh-scan-mods');button.disabled=true;
  try{
    const data=await api('/api/vehicle/catalog',{timeoutMs:60000});state.vehicleCatalog=data.catalog;
    const t=data.catalog.totals;
    $('#veh-catalog-summary').innerHTML=`发现 <strong>${t.mods}</strong> 个车辆模组 · ${t.units} 个 TrainUnit · ${t.models} 个车型 · ${t.compositions} 套编组 · ${t.duplicate_ids} 个跨模组重复 ID · <span class="${t.errors?'risk-critical':''}">${t.errors} 个错误</span> · ${t.warnings} 个提醒`;
    $('#veh-catalog').innerHTML='<option value="">选择一个模组</option>'+data.catalog.mods.map(m=>`<option value="${m.token}">[${escapeHtml(m.kind)}] ${escapeHtml(m.name)} · ${m.model_count} 车型 / ${m.unit_count} 单元${m.issues.length?` · ${m.issues.length} 提醒`:''}</option>`).join('');
    $('#veh-catalog-model').innerHTML='<option value="">先载入模组</option>';toast(`车辆库扫描完成：${t.mods} 个模组`);
  }catch(e){toast(e.message,true);}finally{button.disabled=false;}
}
async function loadVehicleCatalogMod(){
  const token=$('#veh-catalog').value;if(!token){state.vehicleMod=null;return;}
  try{const data=await api('/api/vehicle/import',{method:'POST',body:JSON.stringify({token}),timeoutMs:60000});state.vehicleMod=data.mod;
    $('#veh-catalog-model').innerHTML='<option value="">选择车型</option>'+data.mod.models.map((m,i)=>`<option value="${i}">${escapeHtml(m.name)} · ${m.compositions.length} 编组</option>`).join('');
    const errors=data.mod.issues.filter(x=>x.level==='error').length,warnings=data.mod.issues.length-errors;
    $('#veh-catalog-summary').innerHTML=`<strong>${escapeHtml(data.mod.meta.name)}</strong> · ${data.mod.units.length} 单元 · ${data.mod.models.length} 车型 · ${errors} 错误 / ${warnings} 提醒`;
  }catch(e){toast(e.message,true);}
}
function importVehicleModel(){
  const mod=state.vehicleMod,index=Number($('#veh-catalog-model').value);if(!mod||!Number.isInteger(index)||!mod.models[index])return toast('请选择要导入的车型',true);
  const model=mod.models[index],used=new Set(model.compositions.flatMap(c=>c.parts.map(p=>p.unit_id)));
  const units=mod.units.filter(u=>used.has(u.id)).map(u=>{const copy={...u};delete copy.textures;return copy;});
  $('#veh-mod-name').value=mod.meta.name;$('#veh-author').value=mod.meta.author||'Unknown';$('#veh-version').value=mod.meta.version||'1.0.0';
  $('#veh-model-name').value=model.name;$('#veh-model-id').value=model.id;$('#veh-year').value=model.year_introduced||2000;$('#veh-country').value=(model.countries_operated||'').split(',')[0].toUpperCase();
  const role=model.tags.find(t=>[...$('#veh-role').options].some(o=>o.value===t));if(role)$('#veh-role').value=role;
  const power=model.tags.find(t=>[...$('#veh-power-type').options].some(o=>o.value===t));if(power)$('#veh-power-type').value=power;
  const gauge=model.tags.find(t=>[...$('#veh-gauge').options].some(o=>o.value===t));if(gauge)$('#veh-gauge').value=gauge;
  $('#veh-advanced-json').value=JSON.stringify({tags:model.tags,units,compositions:model.compositions},null,2);$('#veh-advanced-enabled').checked=true;
  toast(`已导入 ${model.name}，原模组保持只读`);
}
$('#veh-scan-mods').addEventListener('click',scanVehicleCatalog);$('#veh-catalog').addEventListener('change',loadVehicleCatalogMod);$('#veh-import-model').addEventListener('click',importVehicleModel);
$('#generate-vehicle').addEventListener('click',async()=>{
  try{
    const data=await api('/api/vehicle/generate',{method:'POST',body:JSON.stringify(vehiclePayload())});
    const link=document.createElement('a');link.href=data.download_url;link.download=`${data.meta.mod_id}.zip`;document.body.appendChild(link);link.click();link.remove();
    const m=data.meta;
    const physics=m.physics.map(p=>`<div class="bind-sec"><div class="bind-sec-head"><strong>${escapeHtml(p.name)}</strong><span>${p.cars} 节 · ${p.length_m} m · ${p.max_pax} 人</span></div><p>${p.empty_mass_kg.toLocaleString()} kg 空载 · ${p.power_kw.toLocaleString()} kW · ${p.max_speed_kmh} km/h · ${p.max_acceleration_mps2} m/s²</p><small>加速度曲线：${p.acceleration_curve.map(x=>`${x.speed_kmh} km/h=${x.acceleration_mps2}`).join(' · ')}</small></div>`).join('');
    const issues=m.issues.length?`<div class="script-safety"><strong>检查提醒（${m.issues.length}）</strong><p>${m.issues.map(x=>escapeHtml(x.message)).join('<br>')}</p></div>`:'<span class="verified-chip">结构检查通过</span>';
    $('#veh-preview').innerHTML=`<button class="secondary-button" data-package="${escapeHtml(data.download_url.split('/').pop())}" data-jump="diagnostic">安装生成的模组</button><div class="veh-preview-head"><strong>${escapeHtml(m.model_name)}</strong><span class="verified-chip">${escapeHtml(m.tags)}</span></div><div class="veh-preview-meta">${m.unit_definitions} 种车辆单元 · ${m.compositions.length} 套编组</div>${physics}${issues}<details><summary>查看生成的 mod.txt</summary><pre class="veh-modtext">${escapeHtml(m.mod_text)}</pre></details>`;
    toast(`车辆模组已生成：${m.model_name}`);
  }catch(e){toast(e.message,true);}
});
$('#generate-script').addEventListener('click',async()=>{try{
  const data=await api('/api/script/generate',{method:'POST',body:JSON.stringify({name:$('#script-name').value,id:$('#script-id').value,garage_join:$('#rule-garage').checked,arrival_hold:$('#rule-hold').checked,hold_seconds:+$('#rule-hold-seconds').value,signal_speed_limit:$('#rule-speed').checked,speed_kmh:+$('#rule-speed-kmh').value,speed_distance_m:+$('#rule-speed-distance').value})});
  const link=document.createElement('a');link.href=data.download_url;link.download=`${data.meta.script_id}.zip`;document.body.appendChild(link);link.click();link.remove();
  $('#script-expert-source').value=data.meta.source;renderScriptValidation(data.meta.validation,data.meta.source);
  $('#script-validation').insertAdjacentHTML('afterbegin',`<button class="secondary-button" data-package="${escapeHtml(data.download_url.split('/').pop())}" data-jump="diagnostic">安装生成的模组</button>`);
  toast(`规则包已生成：${data.meta.enabled_rules.join('、')}`);
}catch(e){toast(e.message,true);}});
function renderScriptValidation(v,source=''){
  const events=Object.entries(v.events||{}).map(([name,count])=>`${escapeHtml(name)} × ${count}`).join(' · ');
  const diagnostics=[...(v.errors||[]),...(v.warnings||[])].map(x=>`<p>${escapeHtml(x.line?`第 ${x.line} 行：${x.message}`:x.message)}</p>`).join('');
  $('#script-validation').innerHTML=`<div class="veh-preview-head"><strong>${v.valid?'静态校验通过':'校验失败'}</strong><span class="verified-chip">${v.errors.length} 错误 · ${v.warnings.length} 提醒</span></div><p>${events||'未识别事件'}</p>${diagnostics||'<p>没有发现已知风险。</p>'}${source?`<details><summary>查看完整 NimbyScript 源码</summary><pre class="veh-modtext">${escapeHtml(source)}</pre></details>`:''}`;
}
$('#validate-script-source').addEventListener('click',async()=>{const source=$('#script-expert-source').value;if(!source.trim())return toast('请先粘贴 NimbyScript 源码',true);try{const data=await api('/api/script/validate',{method:'POST',body:JSON.stringify({source})});renderScriptValidation(data.validation,source);toast(data.validation.valid?'源码静态检查通过':'源码存在需要修复的问题',!data.validation.valid);}catch(e){toast(e.message,true);}});
$('#cancel-task').addEventListener('click',async()=>{
  const source=state.taskSource;
  try{
    await api('/api/task/cancel',{method:'POST',body:'{}'});
    if(source!==state.taskSource||!state.taskActive)return;
    if(state.taskContext?.catalogSave)window.autotrackFailure?.('已取消，可点“重新自动读取”重试。');
    if(state.taskContext?.lineStyle)window.lineStyleError?.('已取消，请手动重新读取。');
    if(state.taskContext?.tagTree)window.tagTreeError?.('已取消，请手动重新读取。');
    state.taskSource=null;state.pollBusy=false;
    finishTask();toast('任务已取消');
  }catch(e){toast(e.message,true);}
});

/* ===== Timetable Designer (自定义时刻表设计器) ===== */
const TTD = { routes: [], plan: null };
function clearTheory(){
  TTD.plan=null;
  window.discardServicePlan?.();
  $('#ttd-results').textContent='请按当前线路和参数重新生成';
  $('#ttd-exports').hidden=true;
}
function ttdPopulateLines(routes){
  clearTheory();
  TTD.routes = (routes||[]).filter(r=>r.stops && r.stops.length>=2);
  const names=new Map();
  for(const route of TTD.routes)names.set(route.name,(names.get(route.name)||0)+1);
  const sel = $('#ttd-line'); if(!sel) return;
  if(!TTD.routes.length){ sel.innerHTML='<option value="">无带计时线路</option>'; }
  else sel.innerHTML = TTD.routes.map((r,i)=>`<option value="${i}">${escapeHtml(r.name)}${names.get(r.name)>1?' · '+escapeHtml(r.id):''} · ${r.stop_count}站 · ${durText(r.cycle_seconds)}</option>`).join('');
  const wsel = $('#ttd-w-line');
  if(wsel){
    wsel.innerHTML = TTD.routes.length
      ? TTD.routes.map((r,i)=>`<option value="${i}">${escapeHtml(r.name)} · ${r.stop_count}站</option>`).join('')
      : '<option value="">无带计时线路</option>';
  }
  ttdSyncRun();
  ttdSyncWriteLine();
}
// The stop-time write card follows the designer's line selector (single source
// of truth) so the user never picks the same line twice.
function ttdSyncWriteLine(){
  const src=$('#ttd-line'), dst=$('#ttd-w-line'); if(!dst) return;
  const i = src ? src.value : '';
  if(i!=='' && dst.querySelector(`option[value="${i}"]`)) dst.value=i;
  const r=ttdWriteRoute();
  const write=$('#ttd-w-write'); if(write)write.disabled=!r||r.dwell_editable===false;
  const nm=$('#ttd-w-linename');
  if(nm) nm.textContent = r ? `${r.name} · ${r.id} · ${r.stop_count}站`+
    (r.dwell_editable===false?' · 途经点或停站字段未通过写入校验，仅供查看':'') : '（先直读线路）';
  ttdWriteRenderStops();
  ttdWriteRefreshOutput();
}
function ttdWriteRoute(){ const i=+($('#ttd-w-line')?.value); return Number.isInteger(i)?TTD.routes[i]:null; }
function ttdWriteMode(){ return $('#ttd-w-mode')?.value || 'uniform'; }
function ttdWriteRefreshOutput(){
  const el=$('#ttd-w-output'); if(!el) return;
  const r=ttdWriteRoute();
  const tag = (ttdWriteMode()==='perstop') ? 'StopTimes' : ('StopTime'+(Math.round(+$('#ttd-w-stop')?.value||0))+'s');
  el.value = (typeof outputPath==='function' && $('#save-select')?.value) ? outputPath(r?tag:'StopTime') : '';
}
// De-duplicate leg-anchored stops into the game's stop list (a loop repeats the origin).
function ttdWriteStops(r){ return (r && Array.isArray(r.stops)) ? r.stops : []; }
function ttdWriteRenderStops(){
  const wrap=$('#ttd-w-perstop'), list=$('#ttd-w-stoplist'); if(!wrap||!list) return;
  const per = ttdWriteMode()==='perstop';
  wrap.hidden=!per;
  const stopWrap=$('#ttd-w-stop-wrap'); if(stopWrap) stopWrap.style.display = per?'none':'';
  if(!per) return;
  const r=ttdWriteRoute();
  const stops=ttdWriteStops(r);
  if(!stops.length){ list.innerHTML='<div class="placeholder">请先选择线路。</div>'; return; }
  list.innerHTML = stops.map((s,i)=>{
    const name = escapeHtml(s.station || s.station_id || ('站 '+(i+1)));
    const cur = r.default_seconds ?? s.input_seconds ?? s.dwell ?? (s.departure-s.arrival);
    return `<div class="ttd-w-stoprow"><span class="idx">${i+1}</span><span class="nm" title="${name}">${name}</span>`
      +`<input type="number" min="1" max="3600" step="0.5" data-i="${i}" placeholder="继承(${cur}s)" aria-label="${name} 停站秒数"></div>`;
  }).join('');
}
function ttdWriteCollectList(){
  const inputs=[...document.querySelectorAll('#ttd-w-stoplist input[data-i]')];
  return inputs.map(inp=>{ const v=inp.value.trim(); return v===''? null : Number(v); });
}
function ttdCurrentRoute(){ const i=+($('#ttd-line')?.value); return Number.isInteger(i)?TTD.routes[i]:null; }
function cycleNote(r){
  const note=$('#ttd-cycle-check');
  if(!note)return;
  note.hidden=!r || r.minimum_seconds==null || !r.stops.length;
  if(note.hidden)return;
  const last=r.stops.at(-1).departure, full=r.cycle_seconds, min=r.minimum_seconds;
  const fmt=n=>[Math.floor(n/3600),Math.floor(n/60)%60,Math.floor(n%60)].map(x=>String(x).padStart(2,'0')).join(':');
  const loops=Math.floor(604800/full), delta=302400-min;
  note.textContent=`末站发车 ${fmt(last)} · 回首站 ${fmt(full-last)} · 闭环周期 ${fmt(full)} · 估算最低周期 ${fmt(min)} · 每车每周 ${loops} 圈 · 每站分摊约 ${Math.round((full-min)/r.stops.length)} 秒`;
  if(full>=172800||loops<=1){
    note.textContent+=` · 84 h 余量 ${delta<0?'−':''}${fmt(Math.abs(delta))}`;
    if(delta<3600||loops<=1)note.textContent+=' · 周期余量不足或只剩每周一圈，请优先复核。';
  }
}
function ttdSyncRun(){ const r=ttdCurrentRoute(); cycleNote(r); const el=$('#ttd-run'); if(!r){ if(el) el.value='0'; return; } const dwellStr=($('#ttd-dwell')?.value||'').trim(); const stops=(dwellStr!=='' && +dwellStr>=0)?ttdApplyUniformDwell(r.stops,+dwellStr):r.stops; const run=stops[stops.length-1].arrival - stops[0].departure; if(el) el.value=(run/60).toFixed(1); }
function ttdTime(str){ const m=/^(\d{1,2}):(\d{2})$/.exec((str||'').trim()); if(!m || +m[2]>59 || +m[1]>47) return null; return (+m[1])*3600+(+m[2])*60; }
function ttdWindows(str){
  const out=[];
  for(const part of (str||'').split(/[,，]/).map(s=>s.trim()).filter(Boolean)) {
    const pair=part.split('-'); if(pair.length!==2)return null;
    let a=ttdTime(pair[0]),b=ttdTime(pair[1]); if(a===null||b===null)return null;
    if(b<=a)b+=86400; out.push([a,b]);
  }
  return out;
}
function ttdInPeak(t, wins){ return wins.some(([a,b])=> (t>=a&&t<b) || (t+86400>=a && t+86400<b)); }
function ttdReverse(stops){
  const n=stops.length, base=stops[0].departure;
  const rel=stops.map(s=>({station:s.station, arr:s.arrival-base, dep:s.departure-base}));
  const run=rel[n-1].arr;
  const out=[];
  for(let k=0;k<n;k++){ const o=n-1-k; out.push({station:rel[o].station, arrival:run-rel[o].dep, departure:run-rel[o].arr}); }
  const b2=out[0].departure;
  return out.map(s=>({station:s.station, arrival:s.arrival-b2, departure:s.departure-b2}));
}
function ttdBuildTrip(tmpl, D){ const base=tmpl[0].departure; return tmpl.map(s=>({station:s.station, arr:D+s.arrival-base, dep:D+s.departure-base})); }
// Rebuild cumulative arr/dep applying a uniform dwell d at every stop while
// preserving each leg's travel time (arrival[i] - departure[i-1]).
function ttdApplyUniformDwell(stops, d){
  const out=[]; let prevDep=0;
  stops.forEach((s,i)=>{
    if(i===0){ out.push({station:s.station, arrival:0, departure:d, dwell:d}); prevDep=d; }
    else { const leg=Math.max(0, s.arrival - stops[i-1].departure); const arr=prevDep+leg; const dep=arr+d; out.push({station:s.station, arrival:arr, departure:dep, dwell:d}); prevDep=dep; }
  });
  return out;
}
function ttdBackfill(){
  const r=ttdCurrentRoute(); if(!r) return toast('请先选择线路',true);
  ttdSyncWriteLine();
  const dwellStr=($('#ttd-dwell')?.value||'').trim();
  const mode=$('#ttd-w-mode');
  if(dwellStr!=='' && +dwellStr>=1){
    if(mode) mode.value='uniform';
    ttdWriteRenderStops();
    const st=$('#ttd-w-stop'); if(st) st.value=Math.round(+dwellStr);
    toast(`已回填统一停站 ${Math.round(+dwellStr)}s 到写入表，确认后点“写入新存档”。`);
  } else {
    if(mode) mode.value='perstop';
    ttdWriteRenderStops();
    document.querySelectorAll('#ttd-w-stoplist input[data-i]').forEach((inp,i)=>{ const s=r.stops[i]; inp.value=s.input_seconds??Math.round(s.dwell??(s.departure-s.arrival)); });
    toast('已按线路模板逐站回填到写入表，可微调后写入。');
  }
  ttdWriteRefreshOutput();
  $('#ttd-write')?.scrollIntoView({behavior:'smooth', block:'start'});
}
function ttdCompute(){
  clearTheory();
  const r=ttdCurrentRoute(); if(!r) return toast('请先选择线路',true);
  if(r.cycle_seconds===0)return toast('未读到完整的循环时间，无法试算',true);
  const first=ttdTime($('#ttd-first').value); let last=ttdTime($('#ttd-last').value);
  if(first==null||last==null) return toast('请检查首/末班时间格式（HH:MM，末班可用 24:30 表示次日）',true);
  if(last<=first) last+=86400;
  const peakH=Math.max(0.5,+$('#ttd-peak').value)*60, offH=Math.max(0.5,+$('#ttd-offpeak').value)*60;
  const wins=ttdWindows($('#ttd-windows').value), layover=Math.max(0,+$('#ttd-layover').value)*60;
  if(wins===null) return toast('高峰时段格式不正确。示例：07:00-09:30,16:00-19:00；多个时段用逗号分开，分钟须在 00–59。',true);
  const round=$('#ttd-dir').value==='round';
  if (round && r.stops.length > 2 && r.stops[0].station === r.stops[r.stops.length-1].station) return toast('模板已回到起点，不能再补一遍返程。请选择“按完整模板运行（不补返程）”。', true);
  const dwellStr=($('#ttd-dwell')?.value||'').trim();
  const dwell = dwellStr!=='' ? Math.max(0,+dwellStr) : null;
  const srcStops = (dwell!=null && Number.isFinite(dwell)) ? ttdApplyUniformDwell(r.stops, dwell) : r.stops;
  const outT=srcStops.map(s=>({station:s.station, arrival:s.arrival, departure:s.departure}));
  const base=outT[0].departure, run=outT[outT.length-1].arrival-base;
  const retT=ttdReverse(srcStops);
  const deps=[]; let D=first, guard=0;
  while(D<=last && guard++<5000){ deps.push({t:D, peak:ttdInPeak(D,wins)}); D += (ttdInPeak(D,wins)?peakH:offH); }
  const vehCycle = round ? (2*run+2*layover) : (run+layover);
  const trains=[]; const trips=[];
  deps.forEach((d,idx)=>{
    let ti=trains.findIndex(f=>f<=d.t);
    if(ti<0){ ti=trains.length; trains.push(0); }
    trains[ti]=d.t+vehCycle;
    trips.push({dir:'out', train:ti+1, peak:d.peak, run:idx+1, stops:ttdBuildTrip(outT,d.t)});
    if(round){ trips.push({dir:'ret', train:ti+1, peak:d.peak, run:idx+1, stops:ttdBuildTrip(retT, d.t+run+layover)}); }
  });
  const stationY={}; outT.forEach(s=>{ stationY[s.station]=s.arrival-base; });
  const board={}; outT.forEach(s=>board[s.station]=[]);
  trips.forEach(tp=>tp.stops.forEach(s=>{ if(board[s.station]==null) board[s.station]=[]; board[s.station].push({t:s.dep, dir:tp.dir, peak:tp.peak}); }));
  Object.values(board).forEach(a=>a.sort((x,y)=>x.t-y.t));
  const spans=deps.map((d,i)=> i? d.t-deps[i-1].t:null).filter(x=>x!=null);
  TTD.plan={ template:r.id, line:r.name, color:r.color, round, run, layover, fleet:trains.length,
    trips, board, stationY, stations:outT.map(s=>s.station),
    deps, first, last, peakH, offH, wins,
    tripsPerDay: trips.length, minGap: spans.length?Math.min(...spans):0, maxGap: spans.length?Math.max(...spans):0 };
  ttdRender();
  toast(`已生成：${r.name} · ${trips.length} 车次 · 需 ${trains.length} 列车`);
}
function ttdRender(){
  const p=TTD.plan, box=$('#ttd-results'); if(!p||!box) return;
  box.hidden=false;
  const svg=ttdMarey(p);
  const metrics=`<div class="ttd-metrics">
    <div class="metric-card"><small>理论车数</small><b>${p.fleet}</b><em>列（含折返 ${(p.layover/60).toFixed(1)}分）</em></div>
    <div class="metric-card"><small>日车次</small><b>${p.tripsPerDay}</b><em>${p.round?'往返':'单向'}</em></div>
    <div class="metric-card"><small>班距</small><b>${(p.peakH/60)}/${(p.offH/60)}</b><em>高峰/平峰 分</em></div>
    <div class="metric-card"><small>模板运行</small><b>${durText(p.run)}</b><em>循环 ${durText(p.round?2*p.run+2*p.layover:p.run+p.layover)}</em></div>
  </div>`;
  const boards=ttdBoards(p);
  box.innerHTML = '<h3>'+escapeHtml(p.line)+'</h3>'+metrics + `<div class="ttd-diagram-wrap">${svg}</div>` + boards + ttdChecklist(p);
  $('#ttd-exports').hidden=false;
}
function ttdChecklist(p){
  const wins = p.wins.length ? p.wins.map(w=>`${secToClock(w[0])}–${secToClock(w[1]%86400)}`).join('、') : '（无高峰时段）';
  const steps = [
    `先确认 <b>${escapeHtml(p.line)}</b> 的模板站序是否已含返程或环线。当前方案${p.round?'补充了与去程对称的返程；真实返程可能不同':'按模板运行，不自动补齐车辆回到起点的路径'}。`,
    `目标首班 <b>${secToClock(p.first)}</b>，末班上限 <b>${secToClock(p.last%86400)}</b>${p.last>=86400?'（次日）':''}；高峰 ${p.peakH/60} 分一班（${wins}），平峰 ${p.offH/60} 分。最后一班不一定恰好落在末班上限。`,
    `本页假设每次折返/模板结束等待 ${(p.layover/60).toFixed(1)} 分，理论配车 ${p.fleet} 列；不含备用、出入库和线路冲突。`,
    `可将各段首班时间和间隔带入分时段预设，核对车辆与回库安排后另存。理论方案 JSON 仅供参考。`,
    `回游戏加载副本，检查首末班、高峰切换、实际返程及次日接续。车库接班扩展不能代替出入库路径、信号或回库指令。`,
  ];
  return `<details class="ttd-board ttd-check" open><summary>方案假设与下一步</summary><div class="ttd-check-body"><ol>${steps.map(s=>`<li>${s}</li>`).join('')}</ol><p class="repair-note">理论运行图 ≠ 游戏实测结果。列车实际运行还受载客、进路、信号、寻路和接班条件影响。</p></div></details>`;
}
function ttdMarey(p){
  const W=980, padL=150, padR=24, padT=28, padB=42, rowH=26;
  const stns=p.stations, H=padT+padB+Math.max(1,stns.length-1)*rowH + rowH;
  const yMax=Math.max(1,...stns.map(s=>p.stationY[s]));
  const t0=p.first, t1=Math.max(...p.trips.flatMap(tp=>tp.stops.map(s=>s.dep)));
  const span=Math.max(600,t1-t0);
  const xOf=t=>padL+(t-t0)/span*(W-padL-padR);
  const yOf=s=>padT+(p.stationY[s]/yMax)*((stns.length-1)*rowH);
  const col=lineColor(p.color);
  let g='';
  for(let s=stns.length,hh=Math.floor(t0/3600); hh*3600<=t1; hh++){ const x=xOf(hh*3600); if(x<padL-1)continue; g+=`<line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${padT+(stns.length-1)*rowH}" class="ttd-grid-v"/><text x="${x.toFixed(1)}" y="${padT+(stns.length-1)*rowH+16}" class="ttd-xlab">${String(hh%24).padStart(2,'0')}</text>`; }
  stns.forEach(s=>{ const y=yOf(s); g+=`<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W-padR}" y2="${y.toFixed(1)}" class="ttd-grid-h"/><text x="${padL-8}" y="${(y+3).toFixed(1)}" class="ttd-ylab">${escapeHtml(s.length>18?s.slice(0,17)+'…':s)}</text>`; });
  let lines='';
  p.trips.forEach(tp=>{ const pts=tp.stops.map(s=>`${xOf(s.dep).toFixed(1)},${yOf(s.station).toFixed(1)}`).join(' '); lines+=`<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="${tp.peak?1.8:1.1}" opacity="${tp.dir==='ret'?0.5:0.9}"/>`; });
  return `<svg id="ttd-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" class="ttd-svg"><rect width="${W}" height="${H}" fill="var(--surface)"/><text x="${padL}" y="18" class="ttd-title">${escapeHtml(p.line)} · 运行图（Marey）</text>${g}${lines}</svg>`;
}
function ttdBoards(p){
  const rows=p.stations.map(s=>{ const list=(p.board[s]||[]).map(e=>`<span class="ttd-dep ${e.dir==='ret'?'ret':''} ${e.peak?'peak':''}">${secToClock(e.t)}</span>`).join(''); return `<tr><th>${escapeHtml(s)}</th><td>${list||'—'}</td></tr>`; }).join('');
  return `<details class="ttd-board"><summary>逐站发车时刻板（${p.round?'含往返':'单向'}）</summary><div class="ttd-board-scroll"><table><tbody>${rows}</tbody></table></div></details>`;
}
function ttdExportCsv(){ const p=TTD.plan; if(!p) return toast('请先生成时刻表',true);
  let csv='trip,train,direction,band,station,arrival,departure\n';
  p.trips.forEach(tp=>tp.stops.forEach(s=>{ csv+=`${tp.run},${tp.train},${tp.dir},${tp.peak?'peak':'offpeak'},"${(s.station||'').replace(/"/g,'""')}",${secToClock(s.arr)},${secToClock(s.dep)}\n`; }));
  ttdDownload(csv,`${p.line.replace(/[\\/:*?"<>|]/g,'_')}_timetable.csv`,'text/csv');
}
function ttdExportJson(){ const p=TTD.plan; if(!p) return toast('请先生成时刻表',true);
  const out={ line:p.line, direction:p.round?'round':'single', fleet_required:p.fleet, trips_per_day:p.tripsPerDay, run_seconds:p.run, layover_seconds:p.layover, peak_headway_min:p.peakH/60, offpeak_headway_min:p.offH/60, peak_windows:p.wins.map(w=>`${secToClock(w[0])}-${secToClock(w[1]%86400)}`), stations:p.stations, trips:p.trips.map(t=>({run:t.run,train:t.train,dir:t.dir,band:t.peak?'peak':'offpeak',stops:t.stops.map(s=>({station:s.station,arrival:secToClock(s.arr),departure:secToClock(s.dep)}))})) };
  ttdDownload(JSON.stringify(out,null,2),`${p.line.replace(/[\\/:*?"<>|]/g,'_')}_timetable.json`,'application/json');
}
function ttdExportSvg(){ const svg=$('#ttd-svg'); if(!svg) return toast('请先生成运行图',true); const s=new XMLSerializer().serializeToString(svg); ttdDownload(s,`${(TTD.plan?.line||'line').replace(/[\\/:*?"<>|]/g,'_')}_stringline.svg`,'image/svg+xml'); }
function ttdDownload(text,name,type){ const blob=new Blob([text],{type}); const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),500); }
$('#ttd-read')?.addEventListener('click',()=>{ const save=$('#save-select')?.value; if(!save) return toast('请先选择存档',true); startTask('line-timetable',{save}); });
for(const event of ['input','change']){
  for(const input of $$('.ttd-form input,.ttd-form select'))input.addEventListener(event,clearTheory);
  for(const input of $$('input[id^="plan-"]'))input.addEventListener(event,clearOffsetPlan);
  $('#headway-target').addEventListener(event,clearHeadways);
}
$('#headway-line').onchange=()=>{clearHeadways();const v=$('#headway-line').value;
  if(v&&v!=='all')$('#headway-target').value=Math.max(.5,Math.ceil(headwayCandidates()[+v].h/30)/2);
};
$('#headway-only-service').onchange=refreshHeadways;
$('#headway-read').onclick=()=>$('#scan-button').click();
for(const kind of ['compare','netdiff'])for(const side of ['before','after'])$('#'+kind+'-'+side).onchange=()=>invalidateComparison(kind);
$('#export-select').addEventListener('change',clearExportResults);
$('#save-select').addEventListener('change',()=>{clearExportResults();clearOffsetPlan();});
clearOffsetPlan();
$('#ttd-line')?.addEventListener('change',()=>{ ttdSyncRun(); ttdSyncWriteLine(); });
$('#ttd-generate')?.addEventListener('click',ttdCompute);
$('#ttd-export-csv')?.addEventListener('click',ttdExportCsv);
$('#ttd-export-json')?.addEventListener('click',ttdExportJson);
$('#ttd-export-svg')?.addEventListener('click',ttdExportSvg);
$('#ttd-backfill')?.addEventListener('click',ttdBackfill);
$('#ttd-dwell')?.addEventListener('input',()=>{ ttdSyncRun(); });
$('#ttd-w-line')?.addEventListener('change',()=>{ ttdWriteRenderStops(); ttdWriteRefreshOutput(); });
$('#ttd-w-mode')?.addEventListener('change',()=>{ ttdWriteRenderStops(); ttdWriteRefreshOutput(); });
$('#ttd-w-stop')?.addEventListener('input',ttdWriteRefreshOutput);
$('#save-select')?.addEventListener('change',ttdWriteRefreshOutput);
$('#ttd-w-write')?.addEventListener('click',ttdWrite);
$('#ttd-w-perstop')?.addEventListener('click',(e)=>{
  const btn=e.target.closest('[data-fill]'); if(!btn) return;
  const r=ttdWriteRoute(); const stops=ttdWriteStops(r);
  document.querySelectorAll('#ttd-w-stoplist input[data-i]').forEach((inp,i)=>{
    if(btn.dataset.fill==='clear') inp.value='';
    else { const s=stops[i]; inp.value=s.input_seconds??Math.round(s.dwell??(s.departure-s.arrival)); }
  });
});
function onTimetableWriteDone(res){
  const box=$('#ttd-w-result');
  const file=(res.output_save||'').split(/[\\/]/).pop()||'新存档';
  toast(`已写入新存档：${file}`);
  if(!box) return;
  box.hidden=false; box.className='ttd-write-result ok';
  let head;
  if(res.mode==='per-stop' && Array.isArray(res.per_stop_seconds)){
    const man=res.after?.manual||[];
    const parts=res.per_stop_seconds.map((s,i)=> man[i]===false? `<span class="inh">站${i+1}:继承</span>` : `<span>站${i+1}:${s}s</span>`);
    head=`<b>✓ 逐站写入成功</b><br>线路「${escapeHtml(res.line_name||'')}」：<span class="ttd-w-chips">${parts.join('')}</span>`;
  } else {
    const secs=res.stop_time_seconds; const b=res.before?.default_seconds;
    head=`<b>✓ 写入成功</b><br>线路「${escapeHtml(res.line_name||'')}」停站时间 ${b??'?'}s → <b>${secs}s</b>（默认值 + ${res.stops_edited} 个每站副本，共 ${res.fields_written} 个字段）。`;
  }
  box.innerHTML=head
    +`<br>字节级回环校验✓ · 其它线路零波及✓ · 压缩回读✓`
    +`<br>新存档：<code>${escapeHtml(file)}</code>`
    +`<br><small>加载后即生效；实际停站 ≈ 设定值 + 上下客时间。只创建了新存档，原档未改动。</small>`;
}
async function ttdWrite(){
  const save=$('#save-select')?.value; if(!save) return toast('请先选择存档',true);
  const r=ttdWriteRoute(); if(!r) return toast('请先“直读线路”并选择线路',true);
  ttdWriteRefreshOutput();
  const output=$('#ttd-w-output')?.value; if(!output) return toast('无法生成输出文件名',true);
  if(r.dwell_editable===false)return toast('途经点或停站字段未通过写入校验，仅供查看',true);
  const source=state.lineTimetable;
  if(source?.save!==save || !source.fingerprint || source.fingerprint!==state.sourceFingerprint)
    return toast('请重新读取当前存档后再写入',true);
  const payload={ save, output, route: (r.id||r.name), fingerprint:source.fingerprint };
  if(ttdWriteMode()==='perstop'){
    const list=ttdWriteCollectList();
    if(!list.length) return toast('该线路没有可设置的停站',true);
    if(list.every(v=>v===null)) return toast('请至少给一个停站填入秒数（其余留空＝继承）',true);
    for(const v of list){ if(v!==null && !(v>=1 && v<=3600)) return toast('逐站停站时间需在 1–3600 秒之间',true); }
    payload.dwell_list=list.map(v=>v===null?'':v);
  } else {
    const stop=+$('#ttd-w-stop')?.value;
    if(!(stop>=1 && stop<=600)) return toast('停站时间需在 1–600 秒之间',true);
    payload.dwell=stop;
  }
  const box=$('#ttd-w-result'); if(box){ box.hidden=false; box.className='ttd-write-result'; box.textContent='正在写入新存档…'; }
  await startTask('timetable-write',payload);
}

/* ===== Custom persisted timetable editor ===== */
const OPR = { groups:[], selected:null, original:null, draft:null, activeGroup:0, copiedGroup:null, lines:[], dirty:false, baseSave:null };
const OPR_DAYS = [['一',1],['二',2],['三',4],['四',8],['五',16],['六',32],['日',64]];
function opruleClone(value){ return JSON.parse(JSON.stringify(value)); }
function opruleCurrent(){
  const id=$('#oprule-schedule')?.value;
  return OPR.groups.find(g=>opruleKey(g)===id) || null;
}
function opruleFormatTime(seconds){
  if(seconds==null || !Number.isFinite(+seconds)) return '';
  const half=Math.round(+seconds*2), total=half/2, h=Math.floor(total/3600), m=Math.floor((total%3600)/60), s=total%60;
  const base=`${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;
  if(!s) return base;
  return `${base}:${String(Math.floor(s)).padStart(2,'0')}${s%1?'.5':''}`;
}
function opruleParseTime(value){
  const m=/^(\d{1,2}):([0-5]\d)(?::([0-5]\d)(?:\.(5))?)?$/.exec((value||'').trim());
  if(!m) return null;
  const seconds=(+m[1])*3600+(+m[2])*60+(+(m[3]||0))+(m[4]?0.5:0);
  return seconds<=172800 ? seconds : null;
}
function opruleDayText(mask){
  if(mask===127) return '每天'; if(mask===31) return '工作日'; if(mask===96) return '周末';
  return OPR_DAYS.filter(([,bit])=>mask&bit).map(([name])=>name).join('') || '未选择';
}
function opruleRefreshOutput(){
  const el=$('#oprule-output'); if(!el) return;
  const save=OPR.baseSave||$('#save-select')?.value;
  if(!save){el.value='';return;}
  const slash=Math.max(save.lastIndexOf('\\'),save.lastIndexOf('/')), dir=save.slice(0,slash+1), base=save.slice(slash+1).replace(/\.nimbyrails5$/i,'');
  el.value=`${dir}${base}_CustomTimetable_${timestamp()}.nimbyrails5`;
}
function opruleSetDirty(value=true){
  OPR.revision=(OPR.revision||0)+1;
  OPR.dirty=!!value;
  const label=$('#oprule-dirty');
  if(label){ label.textContent=OPR.dirty?'有未保存修改':'未修改'; label.classList.toggle('dirty',OPR.dirty); }
  const reset=$('#oprule-reset'); if(reset) reset.disabled=!OPR.dirty;
  if (value) window.workspaceDraftChanged?.();
}
function opruleEntryEditable(entry,index){
  const p=entry.order_parameters||{};
  const out={ order_id:entry.order_id??null, line_id:entry.line_id, time_seconds:entry.time_seconds, days_mask:entry.days_mask,
    offset_group_index:entry.offset_group_index, repeat_is_max:!!entry.repeat_is_max,
    repeat_count:entry.repeat_is_max?null:Number(entry.repeat_count||1), continue_into_next:!!entry.continue_into_next,
    timing_event:Number(entry.timing_event??p.timing_event??2), enter_selector:Number(entry.enter_selector??p.enter_selector??1),
    exit_selector:Number(entry.exit_selector??p.exit_selector??1), timing_selector:Number(entry.timing_selector??p.timing_selector??1),
    timing_loop_bias:Number(entry.timing_loop_bias??p.timing_loop_bias??0),
    stacked_entries:(entry.stacked_entries||[]).map(child=>opruleEntryEditable(child)) };
  if(index!=null) out.index=index;
  return out;
}
function opruleDistributionEditable(group,index){
  return { group_index:index, mode:group.mode, fixed_interval_seconds:Number(group.fixed_interval_seconds||0),
    manual_duration_seconds:Number(group.manual_duration_seconds||0), duration_line_id:group.duration_line_id||null };
}
function opruleSyncEntries(){
  if(!OPR.draft) return [];
  $$('#oprule-entry-list [data-record-path]').forEach(row=>{
    const entry=opruleRecordAt(row.dataset.recordPath); if(!entry)return;
    let days=0; row.querySelectorAll('[data-day]:checked').forEach(ch=>{days|=+ch.dataset.day;});
    const repeatMax=!!row.querySelector('[data-repeat-max]')?.checked;
    const lineId=row.querySelector('[data-line]')?.value||entry.line_id;
    Object.assign(entry,{ line_id:lineId, line_name:OPR.lines.find(line=>line.id===lineId)?.name||lineId,
      time_seconds:opruleParseTime(row.querySelector('[data-time]')?.value), days_mask:days,
      offset_group_index:+row.querySelector('[data-offset-group]')?.value,
      offset_group_number:(+row.querySelector('[data-offset-group]')?.value)+1,
      repeat_is_max:repeatMax, repeat_count:repeatMax?null:+row.querySelector('[data-repeat-count]')?.value,
      continue_into_next:!!row.querySelector('[data-continue]')?.checked,
      timing_event:+row.querySelector('[data-timing-event]')?.value,
      enter_selector:+row.querySelector('[data-enter-selector]')?.value,
      exit_selector:+row.querySelector('[data-exit-selector]')?.value,
      timing_selector:+row.querySelector('[data-timing-selector]')?.value });
  });
  return OPR.draft.entries.map((entry,index)=>opruleEntryEditable(entry,index));
}
function opruleRecordAt(path){
  if(!OPR.draft||path==null)return null;
  const parts=String(path).split(':').map(Number), top=OPR.draft.entries[parts[0]];
  return parts.length===1?top:top?.stacked_entries?.[parts[1]]||null;
}
function opruleLine(selected){ return OPR.lines.find(line=>line.id===selected)||null; }
function opruleDeferredLine(entry){
  if(OPR.lines.length<100)return opruleEntryLineOptions(entry.line_id);
  const line=opruleLine(entry.line_id);
  return `<option value="${escapeHtml(entry.line_id)}">${escapeHtml(line?.name||entry.line_id)} · ${line?.stop_count??"?"}站</option>`;
}
function opruleEntryLineOptions(selected){
  const lines=[...OPR.lines]; if(selected&&!lines.some(line=>line.id===selected))lines.push({id:selected,name:selected,selectors:[]});
  return lines.map(line=>`<option value="${escapeHtml(line.id)}" ${line.id===selected?'selected':''}>${escapeHtml(line.name||line.id)} · ${line.stop_count??'?'}站</option>`).join('');
}
function opruleSelectorOptions(entry,kind){
  const line=opruleLine(entry.line_id), selected=Number(entry[`${kind}_selector`]??entry.order_parameters?.[`${kind}_selector`]??1);
  const sentinel={enter:'〈线路起点〉',exit:'〈线路终点〉',timing:'〈与进入站相同〉'}[kind];
  let html=`<option value="1" ${selected===1?'selected':''}>${sentinel}</option>`;
  for(const option of line?.selectors||[]){
    html+=`<option value="${option.selector}" ${selected===option.selector?'selected':''}>${option.route_index+1}. ${escapeHtml(option.station_name||option.station_id||option.selector)}</option>`;
  }
  if(selected!==1&&!(line?.selectors||[]).some(option=>option.selector===selected)){
    html+=`<option value="${selected}" selected>⚠ 旧选择 ${selected}（保留）</option>`;
  }
  return html;
}
function opruleRenderRecord(entry,path,{stacked=false}={}){
  const p=entry.order_parameters||{}, topIndex=+String(path).split(':')[0];
  const checks=OPR_DAYS.map(([label,bit])=>`<label title="星期${label}"><input type="checkbox" data-day="${bit}" ${(entry.days_mask&bit)?'checked':''}>${label}</label>`).join('');
  const groups=Array.from({length:10},(_,i)=>`<option value="${i}" ${entry.offset_group_index===i?'selected':''}>组 ${i+1}</option>`).join('');
  const timing=Number(entry.timing_event??p.timing_event??2), isNew=entry.order_id==null;
  return `<div class="oprule-entry ${stacked?'stacked':''}" data-record-path="${path}" data-entry="${topIndex}">`
    +(stacked?`<span class="oprule-stack-glyph" title="堆积子指令">↳</span>`:`<label class="oprule-rowpick" title="加入批量操作"><input type="checkbox" data-row-select checked></label>`)
    +`<label class="oprule-field oprule-line">线路 / Line<select data-line>${opruleDeferredLine(entry)}</select><small>${stacked?'堆积':''}指令 · Order ${isNew?'自动分配':escapeHtml(entry.order_id)} · ${escapeHtml(entry.line_id)}</small></label>`
    +`<label class="oprule-field">时间<input type="text" data-time value="${opruleFormatTime(entry.time_seconds)}" placeholder="HH:MM[:SS.5]"></label>`
    +`<div class="oprule-dayblock"><span class="oprule-days">${checks}</span><span class="oprule-day-presets"><button type="button" data-row-days="127">每天</button><button type="button" data-row-days="31">工作日</button><button type="button" data-row-days="96">周末</button></span></div>`
    +`<label class="oprule-field">偏移组<select data-offset-group>${groups}</select></label>`
    +`<div class="oprule-field oprule-repeat">重复<div class="oprule-repeat-controls"><label><input type="checkbox" data-repeat-max ${entry.repeat_is_max?'checked':''}>∞</label><input type="number" min="1" max="10000" step="1" data-repeat-count value="${entry.repeat_count||1}" ${entry.repeat_is_max?'disabled':''}></div></div>`
    +`<label class="oprule-continue"><input type="checkbox" data-continue ${entry.continue_into_next?'checked':''}>继续下一指令</label>`
    +`<div class="oprule-routing">`
    +`<label class="oprule-field">校时方式<select data-timing-event><option value="0" ${timing===0?'selected':''}>准确到达</option><option value="2" ${timing===2?'selected':''}>准确发车</option><option value="4" ${timing===4?'selected':''}>不迟于此时到达</option></select></label>`
    +`<label class="oprule-field">从哪站进入<select data-enter-selector>${opruleSelectorOptions(entry,'enter')}</select></label>`
    +`<label class="oprule-field">在哪站结束<select data-exit-selector>${opruleSelectorOptions(entry,'exit')}</select></label>`
    +`<label class="oprule-field">以哪站校时<select data-timing-selector>${opruleSelectorOptions(entry,'timing')}</select></label>`
    +`</div><div class="oprule-entry-actions">`
    +(!stacked?`<button type="button" class="text-button" data-icon="add" data-entry-insert="${path}">在后插入</button><button type="button" class="text-button" data-icon="box" data-entry-stack="${path}">添加堆积</button>`:'')
    +(isNew?`<button type="button" class="text-button danger" data-icon="minus" data-entry-remove="${path}">移除新增</button>`:'')
    +`</div><details class="oprule-advanced"><summary>结构详情 · ${isNew?'Order ID 将在写入时自动生成':`Order ${escapeHtml(entry.order_id)}`}</summary><div class="oprule-raw-grid">`
    +`<span>Order List ID (raw)<b>${escapeHtml(OPR.draft?.order_list_id_raw ?? "—")}</b></span><span>Line ID<b>${escapeHtml(entry.line_id)}</b></span><span>Loop bias<b>${escapeHtml(entry.timing_loop_bias??p.timing_loop_bias??0)}</b></span><span>堆积数量<b>${(entry.stacked_entries||[]).length}</b></span><span>原始参数<b>${escapeHtml(entry.order_parameters_hex||'新增')}</b></span>`
    +`</div></details></div>`;
}
function opruleRenderEntries(){
  const list=$('#oprule-entry-list'); if(!list||!OPR.draft) return;
  list.innerHTML=OPR.draft.entries.map((entry,index)=>`<div class="oprule-entry-block" data-entry-block="${index}">${opruleRenderRecord(entry,String(index))}<div class="oprule-stack-list">${(entry.stacked_entries||[]).map((child,childIndex)=>opruleRenderRecord(child,`${index}:${childIndex}`,{stacked:true})).join('')}</div></div>`).join('');
  window.ToolkitIcons?.mount(list);
}
function opruleRenderSummary(){
  const box=$('#oprule-summary'); if(!box||!OPR.draft) return;
  const entries=OPR.draft.entries, all=entries.flatMap(entry=>[entry,...(entry.stacked_entries||[])]), valid=all.filter(e=>e.time_seconds!=null), times=valid.map(e=>e.time_seconds);
  const used=new Set(all.map(e=>e.offset_group_index)).size, dayTypes=new Set(all.map(e=>e.days_mask)).size;
  const audit=opruleAudit(all), status=audit.errors.length?`${audit.errors.length} 项错误`:audit.warnings.length?`${audit.warnings.length} 项提醒`:'全部通过';
  box.innerHTML=[['顶层 / 堆积',`${entries.length} / ${all.length-entries.length}`,''],['时间范围',times.length?`${opruleFormatTime(Math.min(...times))}–${opruleFormatTime(Math.max(...times))}`:'待修正',''],['星期 / 偏移组',`${dayTypes} / ${used}`,''],['智能校验',status,'']]
    .map(([label,value,unit])=>`<div><small>${label}</small><b>${escapeHtml(value)}${unit||''}</b></div>`).join('');
  const auditBox=$('#oprule-audit'); if(auditBox){
    const messages=[...audit.errors.map(text=>`<span class="error">${escapeHtml(text)}</span>`),...audit.warnings.map(text=>`<span>${escapeHtml(text)}</span>`)];
    auditBox.classList.toggle('has-error',!!audit.errors.length);
    auditBox.innerHTML=messages.length?messages.join(''):'<span class="ok">未发现字段缺失或同刻指令重叠；尚未验证空驶接续、轨道占用和实际调度。</span>';
  }
}
function opruleAudit(entries){
  const errors=[],warnings=[],slots=new Map();
  for(const entry of entries){
    if(entry.time_seconds==null)errors.push('存在无法识别的时间');
    if(!entry.days_mask)errors.push('存在未选择星期的指令');
    if(!entry.line_id)errors.push('存在未选择 Line 的指令');
    const line=opruleLine(entry.line_id), selectors=line?.selectors||[];
    for(const [label,value] of [['Enter',entry.enter_selector],['Exit',entry.exit_selector],['Timing',entry.timing_selector]]){
      if(value!==1&&!selectors.some(option=>option.selector===Number(value)))warnings.push(`${label} ${value} 是该 Line 的旧站点选择；不改 Line 时会原样保留`);
    }
    if(entry.time_seconds!=null){
      const key=`${entry.time_seconds}`;
      for(const other of slots.get(key)||[]){if(other.days_mask&entry.days_mask)warnings.push(`${opruleFormatTime(entry.time_seconds)} 有星期重叠的并发指令`);}
      slots.set(key,[...(slots.get(key)||[]),entry]);
    }
  }
  return {errors:[...new Set(errors)],warnings:[...new Set(warnings)]};
}
function opruleRenderTimeline(){
  const box=$('#oprule-timeline'); if(!box||!OPR.draft) return;
  const records=OPR.draft.entries.flatMap((entry,index)=>[{entry,path:String(index),stacked:false},...(entry.stacked_entries||[]).map((child,childIndex)=>({entry:child,path:`${index}:${childIndex}`,stacked:true}))]);
  const markers=records.map(({entry,path,stacked})=>{
    if(entry.time_seconds==null) return '';
    const day=Math.floor(entry.time_seconds/86400), left=Math.max(1,Math.min(99,((entry.time_seconds%86400)/86400)*100));
    return `<button type="button" class="oprule-time-marker ${stacked?'stacked':''}" data-jump-record="${path}" data-position="${left}" style="left:${left}%" title="${escapeHtml(entry.line_name||entry.line_id)}"><b>${opruleFormatTime(entry.time_seconds)}</b><em>${stacked?'堆积 · ':''}${day?`+${day}日 · `:''}${escapeHtml(entry.line_name||entry.line_id)}</em></button>`;
  }).join('');
  box.innerHTML='<div class="oprule-time-axis"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div><div class="oprule-time-track">'+markers+'</div>';
  requestAnimationFrame(opruleLayoutTimeline);
}
function opruleLayoutTimeline(){
  const box=$('#oprule-timeline'),track=box?.querySelector('.oprule-time-track'); if(!box||!track)return;
  const markers=[...track.querySelectorAll('.oprule-time-marker')], width=track.clientWidth; if(!width)return;
  const laneEnds=[];
  const measured=markers.map(marker=>{
    marker.style.left='0px'; marker.style.top='8px';
    const markerWidth=Math.min(width-8,marker.offsetWidth||120), position=(+marker.dataset.position||0)/100*width;
    return {marker,markerWidth,position};
  }).sort((a,b)=>a.position-b.position);
  for(const item of measured){
    const half=item.markerWidth/2, center=Math.max(half+4,Math.min(width-half-4,item.position));
    const start=center-half, end=center+half; let lane=laneEnds.findIndex(right=>start>=right+10);
    if(lane<0){lane=laneEnds.length;laneEnds.push(end);}else laneEnds[lane]=end;
    item.marker.style.left=`${center}px`; item.marker.style.top=`${8+lane*48}px`; item.marker.style.setProperty('--stem',`${8+lane*48}px`);
    item.marker.dataset.lane=String(lane);
  }
  box.style.minHeight=`${Math.max(112,58+Math.max(1,laneEnds.length)*48)}px`;
}
function opruleModeSummary(group){
  if(group.mode==='fixed') return group.fixed_interval_seconds?`${group.fixed_interval_seconds/60}分`:'0分';
  if(group.mode==='manual-duration') return group.manual_duration_seconds?`${group.manual_duration_seconds/60}分总长`:'0分总长';
  return '线路时长';
}
function opruleRenderGroupTabs(){
  const box=$('#oprule-group-tabs'); if(!box||!OPR.draft) return;
  const used=Array(10).fill(0); OPR.draft.entries.flatMap(e=>[e,...(e.stacked_entries||[])]).forEach(e=>{if(e.offset_group_index>=0&&e.offset_group_index<10)used[e.offset_group_index]++;});
  const button=(group,index)=>`<button type="button" class="oprule-group-tab ${used[index]?'used':''} ${OPR.activeGroup===index?'active':''}" data-offset-tab="${index}"><b>组 ${index+1}</b><small>${used[index]}项 · ${escapeHtml(opruleModeSummary(group))}</small></button>`;
  const shown=[],unused=[];OPR.draft.offset_distributions.forEach((group,index)=>{(used[index]||OPR.activeGroup===index?shown:unused).push(button(group,index));});
  box.innerHTML=shown.join('')+(unused.length?`<details><summary>未使用的 ${unused.length} 个偏移组</summary>${unused.join('')}</details>`:'');
}
function opruleLineOptions(selected){
  const lines=[...OPR.lines];
  if(selected&&!lines.some(x=>x.id===selected)) lines.push({id:selected,name:selected});
  return '<option value="">未设置</option>'+lines.map(line=>`<option value="${escapeHtml(line.id)}" ${line.id===selected?'selected':''}>${escapeHtml(line.name||line.id)}</option>`).join('');
}
function opruleRenderGroupEditor(){
  const box=$('#oprule-group-editor'); if(!box||!OPR.draft) return;
  const group=OPR.draft.offset_distributions[OPR.activeGroup]; if(!group) return;
  const mins=value=>Number((Number(value||0)/60).toFixed(6));
  box.innerHTML=`<label class="oprule-field">分布方式<select data-group-mode><option value="fixed" ${group.mode==='fixed'?'selected':''}>固定间隔</option><option value="manual-duration" ${group.mode==='manual-duration'?'selected':''}>按手动总时长均分</option><option value="line-duration" ${group.mode==='line-duration'?'selected':''}>按线路运行时长均分</option></select></label>`
    +`<label class="oprule-field">固定间隔（分钟）<input type="number" min="0" max="1440" step="any" data-group-fixed value="${mins(group.fixed_interval_seconds)}"><small>${group.mode==='fixed'?'当前生效':'保留值'}</small></label>`
    +`<label class="oprule-field">手动总时长（分钟）<input type="number" min="0" max="1440" step="any" data-group-manual value="${mins(group.manual_duration_seconds)}"><small>${group.mode==='manual-duration'?'当前生效':'保留值'}</small></label>`
    +`<label class="oprule-field">时长来源线路<select data-group-line>${opruleLineOptions(group.duration_line_id)}</select><small>${group.mode==='line-duration'?'当前模式必须选择':'固定/手动模式不使用'}</small></label>`
    +`<div class="oprule-quick-intervals">快速固定间隔：${[1,2,5,7,10,15,30].map(x=>`<button type="button" class="text-button" data-fixed-min="${x}">${x}分</button>`).join('')}</div>`
    +`<div class="oprule-group-note">三个输入会分别保存在存档中，切换模式不会丢失暂不生效的值。固定间隔是列车在同一指令上的逐车偏移，不是线路站间运行时间。</div>`;
  const shared=OPR.draft.order_list_count>1;
  const copy=$('#oprule-copy-group'); if(copy) copy.disabled=shared;
  if(shared){
    box.querySelectorAll('input,select,button').forEach(el=>el.disabled=true);
    box.querySelector('.oprule-group-note').textContent='多个指令列表共用偏移组，偏移设置只读。仍可编辑当前列表的运营指令。';
  }
}
function opruleRenderDerived(){ opruleRenderSummary(); window.renderOrderDiff?.(); opruleRenderTimeline(); opruleRenderGroupTabs(); }
function showOrderCapacity(){
  const hint=$('#oprule-capacity');if(!hint||!OPR.draft)return;
  const start=opruleParseTime($('#oprule-smart-start').value),end=opruleParseTime($('#oprule-smart-end').value);
  const gap=Number($('#oprule-smart-headway').value)*60,left=128-OPR.draft.entries.length;
  const n=start==null||end==null||end<start||gap<30||gap>86400?0:Math.floor((end-start)/gap)+1;
  hint.textContent=n?`将追加 ${n} 条 · 剩余 ${left} / 128`+(n>left?' · 超出上限，可用分时段预设':''):'请检查起止时间和间隔';
  $('#oprule-smart-generate').disabled=!n||n>left;
}
function opruleRenderAll(){
  showOrderCapacity();
  const editor=$('#oprule-editor'); if(!editor) return;
  editor.hidden=!OPR.draft;
  if(!OPR.draft) return;
  const smartLine=$('#oprule-smart-line'); if(smartLine){const selected=smartLine.value||OPR.draft.entries.at(-1)?.line_id;smartLine.innerHTML=opruleEntryLineOptions(selected);}
  opruleRenderEntries(); opruleRenderDerived(); opruleRenderGroupEditor(); opruleRefreshOutput();
  const result=$('#oprule-result'); if(result) result.hidden=true;
}
function opruleLoadGroup(group){
  OPR.selected=opruleKey(group)||null; OPR.original=group?opruleClone(group):null; OPR.draft=group?opruleClone(group):null; OPR.activeGroup=0; OPR.copiedGroup=null;
  opruleSetDirty(false); const paste=$('#oprule-paste-group'); if(paste) paste.disabled=true; opruleRenderAll();
  window.workspaceDraftLoad?.();
}
function renderOperatingRules(res){
  OPR.fingerprint=res.fingerprint||null;
  OPR.groups=(res.groups||[]).filter(g=>g.editable);
  OPR.lines=res.lines||[];
  OPR.baseSave=res.save||$('#save-select')?.value||null;
  if(!OPR.lines.length){
    const map=new Map(); OPR.groups.forEach(g=>g.entries.forEach(e=>map.set(e.line_id,e.line_name||e.line_id)));
    OPR.lines=[...map].map(([id,name])=>({id,name}));
  }
  OPR.groups.sort((a,b)=>(a.entries.length>1?0:1)-(b.entries.length>1?0:1)||a.schedule_name.localeCompare(b.schedule_name,globalThis.document?.documentElement?.lang || 'en'));
  const sel=$('#oprule-schedule'); if(!sel) return;
  sel.disabled=!OPR.groups.length;
  sel.innerHTML=OPR.groups.length?OPR.groups.map(g=>`<option value="${escapeHtml(opruleKey(g))}">${escapeHtml(opruleLabel(g))} · ${escapeHtml(g.entries.map(e=>e.line_name||e.line_id).join(' → '))}</option>`).join(''):'<option value="">未找到可安全编辑的运营规则</option>';
  const airport=OPR.groups.findIndex(g=>g.schedule_name==='OT Line 4 Daily'); if(airport>=0) sel.selectedIndex=airport;
  ['#oprule-export','#oprule-import'].forEach(id=>{const el=$(id);if(el)el.disabled=!OPR.groups.length;});
  opruleLoadGroup(opruleCurrent());
  toast(`已读取 ${OPR.groups.length} 个运营规则对象（含线路模板）和 ${OPR.lines.length} 条线路`);
}
function opruleSelectedRows(){ return $$('#oprule-entry-list [data-record-path]:not(.stacked)').filter(row=>row.querySelector('[data-row-select]')?.checked); }
function opruleApplyDays(rows,mask){
  rows.forEach(row=>row.querySelectorAll('[data-day]').forEach(ch=>{ch.checked=!!(mask&+ch.dataset.day);}));
  opruleSyncEntries(); opruleSetDirty(); opruleRenderDerived();
}
function opruleApplyShift(direction){
  const amount=+$('#oprule-shift')?.value;
  if(!(amount>=0.5&&amount<=1440)) return toast('平移分钟需在 0.5–1440 之间',true);
  const rows=opruleSelectedRows(); if(!rows.length) return toast('请先选择要平移的指令',true);
  const pending=[];
  for(const row of rows){
    const input=row.querySelector('[data-time]'), current=opruleParseTime(input?.value); if(current==null) return toast('请先修正选中指令的时间',true);
    let next=current+direction*amount*60; while(next<0)next+=86400; while(next>172800)next-=86400;
    pending.push([input,opruleFormatTime(next)]);
  }
  for(const [input,value] of pending)input.value=value;
  opruleSyncEntries(); opruleSetDirty(); opruleRenderDerived();
}
function opruleNewRecord(source,timeSeconds){
  const record=opruleEntryEditable(source);
  record.order_id=null; record.timing_loop_bias=0; record.time_seconds=Math.min(172800,Math.max(0,timeSeconds)); record.stacked_entries=[];
  record.enter_selector=1; record.exit_selector=1; record.timing_selector=1;
  record.repeat_is_max=false; record.repeat_count=1;
  record.line_name=opruleLine(record.line_id)?.name||record.line_id;
  return record;
}
function opruleInsertAfter(path){
  opruleSyncEntries(); const index=+String(path).split(':')[0], source=OPR.draft?.entries[index]; if(!source)return;
  if(OPR.draft.entries.length>=128)return toast('顶层指令已达到安全上限 128 条',true);
  const next=OPR.draft.entries[index+1], current=Number(source.time_seconds||0);
  const suggested=next?.time_seconds>current+1?(current+next.time_seconds)/2:current+1800;
  OPR.draft.entries.splice(index+1,0,opruleNewRecord(source,Math.round(suggested*2)/2));
  opruleSetDirty(); opruleRenderAll();
}
function opruleAddStack(path){
  opruleSyncEntries(); const index=+String(path).split(':')[0], parent=OPR.draft?.entries[index]; if(!parent)return;
  parent.stacked_entries=parent.stacked_entries||[]; if(parent.stacked_entries.length>=32)return toast('该指令已达到 32 条堆积上限',true);
  const source=parent.stacked_entries.at(-1)||parent;
  let interval=420;
  if(parent.stacked_entries.length>=2){
    const a=parent.stacked_entries.at(-2).time_seconds,b=parent.stacked_entries.at(-1).time_seconds;
    if(b>a)interval=b-a;
  }else{
    const group=OPR.draft.offset_distributions?.[source.offset_group_index];
    if(group?.mode==='fixed'&&group.fixed_interval_seconds>0)interval=group.fixed_interval_seconds;
  }
  parent.stacked_entries.push(opruleNewRecord(source,Number(source.time_seconds||0)+interval));
  opruleSetDirty(); opruleRenderAll();
}
function opruleRemoveNew(path){
  opruleSyncEntries(); const parts=String(path).split(':').map(Number), record=opruleRecordAt(path); if(!record||record.order_id!=null)return toast('已存在于存档的 Order 不能在安全模式中删除',true);
  if(parts.length===1){if(OPR.draft.entries.length<=1)return toast('时刻表至少需要一条顶层指令',true);OPR.draft.entries.splice(parts[0],1);}
  else OPR.draft.entries[parts[0]].stacked_entries.splice(parts[1],1);
  opruleSetDirty(); opruleRenderAll();
}
function opruleSortEntries(){
  opruleSyncEntries(); OPR.draft.entries=OPR.draft.entries.map((entry,index)=>({entry,index})).sort((a,b)=>(a.entry.time_seconds??Infinity)-(b.entry.time_seconds??Infinity)||a.index-b.index).map(item=>item.entry);
  opruleSetDirty(); opruleRenderAll(); toast('已按时间重排顶层指令；堆积子指令保持在父指令下');
}
function opruleGenerateSmart(){
  if(!OPR.draft)return; opruleSyncEntries();
  const lineId=$('#oprule-smart-line')?.value, start=opruleParseTime($('#oprule-smart-start')?.value), end=opruleParseTime($('#oprule-smart-end')?.value);
  const headway=(+$('#oprule-smart-headway')?.value)*60, days=+$('#oprule-smart-days')?.value, offset=+$('#oprule-smart-group')?.value;
  if(!lineId||start==null||end==null||end<start)return toast('请检查智能生成的线路和起止时间',true);
  if(!(headway>=30&&headway<=86400))return toast('发车间隔需在 0.5–1440 分钟之间',true);
  const count=Math.floor((end-start)/headway)+1;
  if(count<1||OPR.draft.entries.length+count>128)return toast(`本次将生成 ${count} 条，顶层总数会超过安全上限 128`,true);
  const seed=OPR.draft.entries.find(entry=>entry.line_id===lineId)||OPR.draft.entries[0];
  for(let i=0;i<count;i++){
    const record=opruleNewRecord({...seed,line_id:lineId,days_mask:days,offset_group_index:offset,timing_event:2},start+i*headway);
    record.days_mask=days; record.offset_group_index=offset; record.timing_event=2;
    OPR.draft.entries.push(record);
  }
  OPR.draft.entries.sort((a,b)=>(a.time_seconds??Infinity)-(b.time_seconds??Infinity));
  opruleSetDirty(); opruleRenderAll(); toast(`已生成 ${count} 条目标发车指令；编号在写入时分配，实际发车仍受游戏运行影响`);
}
function opruleSyncGroupFromEditor({target}){
  const group=OPR.draft?.offset_distributions?.[OPR.activeGroup]; if(!group) return;
  // Durations are stored as half-seconds. Do not rewrite inactive fields from rounded display values.
  const seconds=()=>Math.round(Math.max(0,Number(target.value)||0)*120)/2;
  if(target.matches('[data-group-mode]')) group.mode=target.value;
  else if(target.matches('[data-group-fixed]')) group.fixed_interval_seconds=seconds();
  else if(target.matches('[data-group-manual]')) group.manual_duration_seconds=seconds();
  else if(target.matches('[data-group-line]')) group.duration_line_id=target.value||null;
  else return;
  opruleSetDirty(); window.renderOrderDiff?.(); opruleRenderGroupTabs();
  if(target.matches('[data-group-mode]')) opruleRenderGroupEditor();
}
function opruleQuickInterval(event){
  const button=event.target.closest('[data-fixed-min]');
  const group=OPR.draft?.offset_distributions?.[OPR.activeGroup];
  if(!button||!group)return;
  group.mode='fixed';
  group.fixed_interval_seconds=Number(button.dataset.fixedMin)*60;
  opruleSetDirty(); window.renderOrderDiff?.(); opruleRenderGroupTabs(); opruleRenderGroupEditor();
}
function opruleDiff(){
  const entries=opruleSyncEntries(), all=entries.flatMap(entry=>[entry,...entry.stacked_entries]);
  if(all.some(e=>e.time_seconds==null)) throw new Error('时间格式应为 HH:MM、HH:MM:SS 或 HH:MM:SS.5');
  if(all.some(e=>!e.days_mask)) throw new Error('每条指令至少选择一天');
  if(all.some(e=>!e.repeat_is_max&&!(e.repeat_count>=1&&e.repeat_count<=10000))) throw new Error('重复次数需在 1–10000 之间，或选择 ∞');
  if(all.some(e=>![0,2,4].includes(e.timing_event)))throw new Error('存在无效的 Timing 事件');
  if(all.some(e=>!OPR.lines.some(line=>line.id===e.line_id)))throw new Error('存在不属于当前存档的 Line ID');
  const distributions=OPR.draft.offset_distributions.map(opruleDistributionEditable);
  for(const group of distributions){
    if(group.fixed_interval_seconds<0||group.fixed_interval_seconds>86400||group.manual_duration_seconds<0||group.manual_duration_seconds>86400) throw new Error(`偏移组 ${group.group_index+1} 的分钟数超出范围`);
    if(group.group_index===0&&OPR.original.offset_distributions[0].duration_line_id&&!group.duration_line_id) throw new Error('偏移组 1 必须保留时长来源线路');
    if(group.mode==='line-duration'&&!group.duration_line_id) throw new Error(`偏移组 ${group.group_index+1} 使用线路时长时必须选择来源线路`);
  }
  const beforeEntries=OPR.original.entries.map(opruleEntryEditable);
  const beforeGroups=OPR.original.offset_distributions.map(opruleDistributionEditable);
  const entryChanged=JSON.stringify(entries)!==JSON.stringify(beforeEntries);
  return { entry_plan:entryChanged?entries:null, entry_changes:entryChanged?all.length:0, distributions:distributions.filter((group,i)=>JSON.stringify(group)!==JSON.stringify(beforeGroups[i])) };
}
async function opruleWrite(){
  const save=OPR.baseSave||$('#save-select')?.value;
  if(!save) return toast('请先选择存档',true); if(!OPR.draft) return toast('请先读取并选择时刻表',true);
  if (!OPR.fingerprint || OPR.selected!==opruleKey(OPR.draft)) return toast('请重新读取当前存档后再写入',true);
  let changes; try{ changes=opruleDiff(); }catch(e){ return toast(e.message,true); }
  if(!changes.entry_plan&&!changes.distributions.length) return toast('当前方案没有实际修改',true);
  opruleRefreshOutput(); const output=$('#oprule-output')?.value; if(!output) return toast('无法生成输出文件名',true);
  if(window.renderOrderDiff){
    window.renderOrderDiff();
    const details=$('#oprule-diff');
    if(!details.open){details.open=true;details.scrollIntoView({block:'center'});return toast('请核对差异，再次点击写入');}
  }
  const newCount=(changes.entry_plan||[]).flatMap(entry=>[entry,...entry.stacked_entries]).filter(entry=>entry.order_id==null).length;
  if(!confirm(`将写入完整指令计划${newCount?`（新增 ${newCount} 个 Order ID）`:''}、修改 ${changes.distributions.length} 个偏移组，并创建新存档。\n原存档不会被覆盖。继续吗？`)) return;
  const box=$('#oprule-result'); if(box){box.hidden=false;box.className='ttd-write-result';box.textContent='正在创建并验证自定义时刻表存档…';}
  await startTask('operating-rule-write',{save,output,fingerprint:OPR.fingerprint,schedule:opruleKey(OPR.draft),entry_plan:changes.entry_plan,distributions:changes.distributions},
    {revision:OPR.revision, schedule:OPR.selected, fingerprint:OPR.fingerprint, save:OPR.baseSave});
}
function oprulePlan(){
  const diff=opruleDiff();
  return { format:'nimby-custom-timetable-v2', exported_at:new Date().toISOString(), schedule_id:OPR.draft.schedule_id, selection_key:opruleKey(OPR.draft), schedule_name:OPR.draft.schedule_name,
    entries:OPR.draft.entries.map(opruleEntryEditable), offset_distributions:OPR.draft.offset_distributions.map(opruleDistributionEditable), changed:diff };
}
function opruleExportPlan(){
  if(!OPR.draft) return;
  let plan; try{plan=oprulePlan();}catch(e){return toast(e.message,true);}
  const blob=new Blob([JSON.stringify(plan,null,2)],{type:'application/json'}), url=URL.createObjectURL(blob), link=document.createElement('a');
  link.href=url; link.download=`${OPR.draft.schedule_name.replace(/[\\/:*?"<>|]/g,'_')}_自定义时刻表.json`; link.click(); URL.revokeObjectURL(url); toast('已发起排班方案下载；请确认文件已保存，文件可在本编辑器导入');
}
async function opruleImportPlan(file){
  if(!file||!OPR.draft) return;
  const revision=OPR.revision;
  try{
    const plan=JSON.parse(await file.text());
    if(revision!==OPR.revision)throw new Error('请重新读取当前存档后再写入');
    if(!['nimby-custom-timetable-v1','nimby-custom-timetable-v2'].includes(plan.format)||!Array.isArray(plan.entries)||!Array.isArray(plan.offset_distributions)) throw new Error('不是本工具导出的自定义时刻表方案');
    if(plan.offset_distributions.length!==10) throw new Error('方案必须包含 10 个偏移组');
    const candidate=opruleClone(OPR.draft);
    if(plan.entries.some(e=>[e,...(e.stacked_entries||[])].some(x=>
      (x.repeat_count!=null&&(!Number.isInteger(x.repeat_count)||x.repeat_count<1||x.repeat_count>10000))||
      ['continue_into_next','repeat_is_max'].some(k=>k in x&&typeof x[k]!=='boolean'))))
      throw new Error('方案中的指令参数无效');
    if(plan.selection_key&&plan.selection_key!==OPR.selected)throw new Error('方案与当前指令列表不匹配');
    if(plan.format==='nimby-custom-timetable-v1'){
      if(plan.entries.length!==OPR.draft.entries.length)throw new Error('旧版方案的指令数量与当前时刻表不一致');
      plan.entries.forEach((entry,index)=>Object.assign(candidate.entries[index],opruleEntryEditable({...candidate.entries[index],...entry},index)));
    }else{
      const persisted=new Set(OPR.original.entries.flatMap(entry=>[entry,...(entry.stacked_entries||[])]).map(entry=>entry.order_id).filter(id=>id!=null));
      const imported=plan.entries.flatMap(entry=>[entry,...(entry.stacked_entries||[])]);
      if(plan.entries.length<1||plan.entries.length>128||imported.length>128)throw new Error('方案超过 128 条顶层 / 128 条总记录的安全上限');
      const ids=new Set(imported.map(entry=>entry.order_id).filter(id=>id!=null));
      if([...persisted].some(id=>!ids.has(id))||[...ids].some(id=>!persisted.has(id)))throw new Error('方案必须完整保留当前存档中已有的 Order ID');
      if(imported.some(entry=>!OPR.lines.some(line=>line.id===entry.line_id)))throw new Error('方案引用了当前存档不存在的 Line ID');
      candidate.entries=plan.entries.map((entry,index)=>opruleEntryEditable(entry,index));
    }
    const orderKeys=entries=>entries.flatMap(e=>[
      ...(e.order_id==null?[]:[String(e.order_id)]),
      ...(e.stacked_entries||[]).filter(c=>c.order_id!=null).map(c=>String(e.order_id)+'/'+c.order_id)
    ]).sort();
    if(JSON.stringify(orderKeys(candidate.entries))!==JSON.stringify(orderKeys(OPR.original.entries)))
      throw new Error('原指令及子指令归属必须保持完整');
    const originalRows=new Map(OPR.original.entries.flatMap(e=>[e,...(e.stacked_entries||[])]).map(e=>[e.order_id,e]));
    const finite=(n,max)=>Number.isFinite(n)&&n>=0&&n<=max&&Number.isInteger(n*2);
    for(const entry of candidate.entries){
      if((entry.stacked_entries||[]).length>32)throw new Error('堆积子指令超出上限');
      for(const row of [entry,...(entry.stacked_entries||[])]){
        const line=opruleLine(row.line_id),old=originalRows.get(row.order_id);
        if(!line||!finite(row.time_seconds,172800)||!Number.isInteger(row.days_mask)||row.days_mask<1||row.days_mask>127||
           !Number.isInteger(row.offset_group_index)||row.offset_group_index<0||row.offset_group_index>9||
           ![0,2,4].includes(row.timing_event)||row.timing_loop_bias!==(old?.timing_loop_bias??0)||
           (!row.repeat_is_max&&(!Number.isInteger(row.repeat_count)||row.repeat_count<1||row.repeat_count>10000))||
           (row!==entry&&row.stacked_entries?.length))throw new Error('方案中的指令参数无效');
        for(const field of ['enter_selector','exit_selector','timing_selector']){
          if(row[field]!==1&&!line.selectors?.some(s=>s.selector===row[field])&&
             !(old?.line_id===row.line_id&&old[field]===row[field]))throw new Error('站点选择与线路不匹配');
        }
        row.line_name=line.name||line.id;
      }
    }
    const distributions=plan.offset_distributions.map((g,i)=>{
      if(!g||(g.group_index!=null&&g.group_index!==i)||!['fixed','manual-duration','line-duration'].includes(g.mode)||
         !finite(g.fixed_interval_seconds,86400)||!finite(g.manual_duration_seconds,86400)||
         ((g.mode==='line-duration'||(!i&&OPR.original.offset_distributions[0].duration_line_id))&&!g.duration_line_id)||
         (g.duration_line_id&&!opruleLine(g.duration_line_id)&&OPR.original.offset_distributions[i].duration_line_id!==g.duration_line_id))
        throw new Error('偏移组参数无效');
      return {...candidate.offset_distributions[i],...opruleDistributionEditable(g,i)};
    });
    if(OPR.original.order_list_count>1&&JSON.stringify(distributions.map(opruleDistributionEditable))!==JSON.stringify(OPR.original.offset_distributions.map(opruleDistributionEditable)))
      throw new Error('共用偏移组需要勾选整表并确认');
    candidate.offset_distributions=distributions;
    OPR.draft=candidate;
    opruleSetDirty(); opruleRenderAll(); toast(`已导入方案：${plan.schedule_name||file.name}`);
  }catch(e){toast(`导入失败：${e.message}`,true);}
  finally{const input=$('#oprule-import');if(input)input.value='';}
}
function onOperatingRuleWriteDone(res, context){
  if(!context || context.revision!==OPR.revision || context.schedule!==OPR.selected ||
     context.schedule!==opruleKey(res.after) || context.fingerprint!==OPR.fingerprint || context.save!==OPR.baseSave){
    const pending=$('#oprule-result');
    if(pending) pending.hidden=true;
    toast('新存档已创建，保留当前编辑内容 · '+res.output_save);
    return;
  }
  OPR.fingerprint=res.output_file_sha256||null;
  const box=$('#oprule-result'), after=res.after||{}, file=(res.output_save||'').split(/[\\/]/).pop()||'新存档';
  const index=OPR.groups.findIndex(g=>opruleKey(g)===opruleKey(after)); if(index>=0) OPR.groups[index]=after;
  OPR.baseSave=res.output_save||OPR.baseSave; OPR.original=opruleClone(after); OPR.draft=opruleClone(after); opruleSetDirty(false); opruleRenderEntries(); opruleRenderDerived(); opruleRenderGroupEditor(); opruleRefreshOutput();
  window.workspaceDraftLoad?.();
  toast(`自定义时刻表存档已创建：${file}`); if(!box)return;
  const rows=(after.entries||[]).map(e=>`${escapeHtml(e.line_name||e.line_id)} ${opruleFormatTime(e.time_seconds)} · ${opruleDayText(e.days_mask)} · 组 ${e.offset_group_number} · ${e.repeat_is_max?'∞':`x${e.repeat_count}`}`).join('<br>');
  box.hidden=false; box.className='ttd-write-result ok'; box.innerHTML=`<b>✓ 自定义时刻表写入成功</b><br>${rows}<br>指令参数回读✓ · 十个偏移组回读✓ · 其它时刻表零波及✓ · 压缩回读✓<br>新存档：<code>${escapeHtml(file)}</code><br><small>原存档未改动；继续编辑会以上述新存档为基础。请在游戏暂停状态加载并核对“指令 / 偏移 / 时刻表”页。</small>`;
}
function opruleKey(g){return g?.selection_key||g?.schedule_id;}
function opruleLabel(g){
  const suffix=g.order_list_count>1?' · '+g.group_name+' #'+g.order_list_id_raw:'';
  return g.schedule_name+suffix+' · '+(g.kind==='template'?'线路模板':'独立运营表')+' · '+g.schedule_id;
}
$('#oprule-read')?.addEventListener('click',()=>{const save=$('#save-select')?.value;if(!save)return toast('请先选择存档',true);startTask('operating-rules',{save});});
$('#oprule-schedule')?.addEventListener('change',event=>{if(OPR.dirty&&!confirm('切换到另一张表？自动保存成功的草稿可在同一存档中恢复；失败时请先导出方案。')){event.target.value=OPR.selected;return;}opruleLoadGroup(opruleCurrent());});
function opruleExpandLine(event){
  const target=event.target;
  if(target.matches('[data-line]')&&target.options.length===1&&OPR.lines.length>=100)
    target.innerHTML=opruleEntryLineOptions(target.value);
}
for(const type of ['focusin','pointerdown'])$('#oprule-entry-list')?.addEventListener(type,opruleExpandLine);
$('#oprule-entry-list')?.addEventListener('input',event=>{
  if(event.target.matches('[data-row-select]'))return; const row=event.target.closest('[data-record-path]'); if(!row)return;
  if(event.target.matches('[data-repeat-max]'))row.querySelector('[data-repeat-count]').disabled=event.target.checked;
  opruleSyncEntries();
  if(event.target.matches('[data-line]')){
    const record=opruleRecordAt(row.dataset.recordPath); if(record){record.enter_selector=1;record.exit_selector=1;record.timing_selector=1;record.line_name=opruleLine(record.line_id)?.name||record.line_id;}
    opruleRenderEntries();
  }
  opruleSetDirty();opruleRenderDerived();
});
$('#oprule-entry-list')?.addEventListener('click',event=>{
  const days=event.target.closest('[data-row-days]'); if(days)return opruleApplyDays([days.closest('[data-record-path]')],+days.dataset.rowDays);
  const insert=event.target.closest('[data-entry-insert]'); if(insert)return opruleInsertAfter(insert.dataset.entryInsert);
  const stack=event.target.closest('[data-entry-stack]'); if(stack)return opruleAddStack(stack.dataset.entryStack);
  const remove=event.target.closest('[data-entry-remove]'); if(remove)return opruleRemoveNew(remove.dataset.entryRemove);
});
$('#oprule-select-all')?.addEventListener('change',event=>$$('#oprule-entry-list [data-row-select]').forEach(ch=>{ch.checked=event.target.checked;}));
$$('[data-op-days]').forEach(button=>button.addEventListener('click',()=>{const rows=opruleSelectedRows();if(!rows.length)return toast('请先选择指令',true);opruleApplyDays(rows,+button.dataset.opDays);}));
$$('[data-op-shift]').forEach(button=>button.addEventListener('click',()=>opruleApplyShift(+button.dataset.opShift)));
$('#oprule-timeline')?.addEventListener('click',event=>{const marker=event.target.closest('[data-jump-record]');if(marker)document.querySelector(`#oprule-entry-list [data-record-path="${marker.dataset.jumpRecord}"]`)?.scrollIntoView({behavior:'smooth',block:'center'});});
$('#oprule-sort')?.addEventListener('click',opruleSortEntries);
for(const id of ['start','end','headway'])$('#oprule-smart-'+id)?.addEventListener('input',showOrderCapacity);
$('#oprule-smart-generate')?.addEventListener('click',opruleGenerateSmart);
$('#oprule-group-tabs')?.addEventListener('click',event=>{const tab=event.target.closest('[data-offset-tab]');if(!tab)return;OPR.activeGroup=+tab.dataset.offsetTab;opruleRenderGroupTabs();opruleRenderGroupEditor();});
$('#oprule-group-editor')?.addEventListener('input',opruleSyncGroupFromEditor);
$('#oprule-group-editor')?.addEventListener('click',opruleQuickInterval);
$('#oprule-copy-group')?.addEventListener('click',()=>{if(!OPR.draft)return;OPR.copiedGroup=opruleClone(OPR.draft.offset_distributions[OPR.activeGroup]);$('#oprule-paste-group').disabled=false;toast(`已复制偏移组 ${OPR.activeGroup+1}`);});
$('#oprule-paste-group')?.addEventListener('click',()=>{if(!OPR.copiedGroup||!OPR.draft)return;const index=OPR.activeGroup,current=OPR.draft.offset_distributions[index],pasted=opruleClone(OPR.copiedGroup);if(index===0&&!pasted.duration_line_id)pasted.duration_line_id=current.duration_line_id;OPR.draft.offset_distributions[index]={...pasted,group_index:index,group_number:index+1};opruleSetDirty();window.renderOrderDiff?.();opruleRenderGroupTabs();opruleRenderGroupEditor();});
$('#oprule-reset')?.addEventListener('click',()=>{if(!OPR.original||!confirm('撤销这张时刻表的全部未保存修改？'))return;OPR.draft=opruleClone(OPR.original);OPR.activeGroup=0;opruleSetDirty(false);opruleRenderAll();window.workspaceDraftChanged?.();});
$('#oprule-export')?.addEventListener('click',opruleExportPlan);
$('#oprule-import')?.addEventListener('change',event=>opruleImportPlan(event.target.files?.[0]));
$('#oprule-write')?.addEventListener('click',opruleWrite);
$('#save-select')?.addEventListener('change',()=>{OPR.revision=(OPR.revision||0)+1;OPR.fingerprint=null;OPR.selected=null;OPR.lines=[];OPR.copiedGroup=null;OPR.groups=[];OPR.original=null;OPR.draft=null;OPR.dirty=false;OPR.baseSave=null;const sel=$('#oprule-schedule');if(sel){sel.disabled=true;sel.innerHTML='<option value="">请重新读取</option>';}const ed=$('#oprule-editor');if(ed)ed.hidden=true;opruleRefreshOutput();});
window.addEventListener('resize',()=>requestAnimationFrame(opruleLayoutTimeline));

$('#update-check')?.addEventListener('click', () => checkToolkitUpdate(true));
$('#update-install')?.addEventListener('click', installToolkitUpdate);
$('#update-dismiss')?.addEventListener('click', () => { $('#update-banner').hidden = true; });
$$('[data-auto-update]').forEach(control=>control.addEventListener('change',async event=>{
  const enabled=event.target.checked, controls=$$('[data-auto-update]');
  controls.forEach(el=>{el.checked=enabled;el.disabled=true;});
  try {
    await api('/api/settings', { method: 'POST', body: JSON.stringify({ auto_check_updates: enabled }) });
    toast(enabled ? '已开启启动时自动检查更新' : '已关闭自动检查；仍可随时手动检查');
  } catch (error) {
    controls.forEach(el=>{el.checked=!enabled;});
    toast(error.message, true);
  } finally {controls.forEach(el=>{el.disabled=false;});}
}));

setInterval(()=>fetch(`/api/ping?ready=${state.bootstrapReady?1:0}&_=${Date.now()}`,{cache:'no-store'}).catch(()=>{}),5000);
loadBootstrap().catch(e=>{window.toolkitStartup?.fail(e.name==='AbortError'?'读取启动数据超时，请重新加载界面。':e.message);toast(e.message,true);});
