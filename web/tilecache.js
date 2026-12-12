/* Dedicated panel: no save selection, exports, or long-running task dock. */
(() => {
  viewMeta.tilecache = ['LOCAL TILE CACHE', 'ORM 地图缓存'];
  let current = null, busy = false, dirty = false;
  const fields = ['directory', 'port', 'max', 'age', 'offline', 'auto', 'background'];
  let map, canvas, land, area, statusSeq = 0, request = 0, timer, mapBusy = false, lastUpdate = 0;
  const visible = () => $('#view-tilecache').classList?.contains('active') && !document.hidden;
  const percent = (n,total) => total && Number.isFinite(n) ? (100*n/total).toFixed(1)+'%' : '—';
  const stamp = n => n ? new Date(n*1000).toLocaleTimeString() : '—';
  function metrics(d) {
    const on = d.running, legacy = on && d.engine_version < 3;
    $('#tc-hit').textContent = on ? percent(d.hits, d.hits+d.misses) : '—';
    $('#tc-hit-detail').textContent = on ? `${d.hits ?? 0} / ${(d.hits+d.misses)||0} 次请求` : '';
    $('#tc-valid').textContent = on ? percent(d.fresh, d.count) : '—';
    $('#tc-fresh').textContent = on && d.fresh != null ? `${d.fresh} / ${d.count} 块有效` : '';
    $('#tc-speed').textContent = on && d.rate_bps != null ? formatBytes(d.rate_bps)+'/s' : '—';
    $('#tc-saved').textContent = on && d.saved_bytes != null ? formatBytes(d.saved_bytes) : '—';
    const reason = ({limited:'服务器限流',network:'无法连接地图服务器',http:'地图服务器响应异常',invalid:'图片格式无效',disk:'数据库写入异常'})[d.failure_kind] || '联网暂时中断';
    const health = $('#tc-health');
    health.textContent = legacy ? '旧引擎正在运行，请停止并重新启动缓存以启用新功能。' :
      !on ? (d.port_conflict ? '请检查端口占用' : '服务已停止，可查看已有覆盖范围。') :
      d.config.offline ? '离线模式，仅使用本机已有瓦片。' :
      d.paused_seconds ? `${reason} · ${d.paused_seconds} 秒后按需重试，期间优先显示旧图。` :
      d.last_success ? `上次成功 ${stamp(d.last_success)} · HTTP ${d.last_code} · ${d.average_fetch_ms} ms 平均联网耗时` :
      '等待实际看图请求，不主动下载测试瓦片。';
    health.setAttribute('data-warn',String(!!(legacy || d.port_conflict || d.paused_seconds)));
    $('#tc-diagnostics').textContent = on && !legacy ?
      `旧图命中 ${d.stale_hits} · 正在复核 ${d.refreshing} · 未变化 ${d.revalidated} · 延后复核 ${d.deferred} · 离线缺图 ${d.offline_misses} · 已下载 ${formatBytes(d.downloaded_bytes)} · 上次失败 ${stamp(d.last_failure)}` : '';
    const layer = d.layer;
    $('#tc-layer').textContent = !layer?.found ? '尚未识别本机标准铁路图层。' :
      (layer.visible ? '标准图层已启用' : '标准图层已隐藏') + ` · Z${layer.from_zoom} ${percent(layer.from_value,1)} → Z${layer.to_zoom} ${percent(layer.to_value,1)}`;
    $('#tc-opacity').hidden = !layer?.found || (layer.from_value>=.45 && layer.to_value>=.7);
    $('#tc-restore-opacity').hidden = !layer?.restore;
    $('#tc-background').disabled = !!legacy;
  }
  const point = (z,x,y) => map.unproject([x*256,y*256],z);
  function fit(recent) {
    if (!area || !map) return;
    if (recent && area.latest) {
      const [z,x,y] = area.latest;
      map.setView(point(z,x+.5,y+.5),Math.max(1,Math.min(z-3,area.resolution-2,16)));
    } else if (area.cells.length) {
      const bounds = L.latLngBounds([]);
      for (const [z,x,y] of area.cells) bounds.extend(point(z,x,y)).extend(point(z,x+1,y+1));
      map.fitBounds(bounds,{padding:[16,16],maxZoom:16,animate:false});
    } else map.setView([25,0],1);
  }
  function draw() {
    if (!area || !map) return;
    const {x:w,y:h}=map.getSize(), ratio=Math.min(window.devicePixelRatio || 1,2);
    canvas.width=w*ratio; canvas.height=h*ratio;
    canvas.style.width=w+'px'; canvas.style.height=h+'px';
    L.DomUtil.setPosition(canvas,map.containerPointToLayerPoint([0,0]));
    const ctx=canvas.getContext('2d');
    ctx.scale(ratio,ratio);
    const origin=map.project(map.getCenter()).subtract([w/2,h/2]);
    for(const [z,x,y,n,f] of area.cells) {
      const size=256*2**(map.getZoom()-z), left=x*size-origin.x, top=y*size-origin.y;
      if(left>w || top>h || left+size<0 || top+size<0) continue;
      ctx.fillStyle = f===n ? '#2dd4bf' : f===0 ? '#f5ad52' : '#a6a0ff';
      ctx.globalAlpha = size<4 ? .90 : size>35 ? .22 : .53;
      const span=Math.max(2,size-(size>6?1:0));
      ctx.fillRect(left,top,span,span);
    }
  }
  async function coverage(reset=false) {
    if (!visible()) return;
    const seq=++request, style=$('#tc-style').value, zoom=$('#tc-zoom').value;
    mapBusy=true;
    try {
      const [result] = await Promise.all([
        api('/api/tilecache/coverage?style='+encodeURIComponent(style)+'&zoom='+encodeURIComponent(zoom)),
        loadLeaflet(),
        land || (land=fetch('/assets/land-110m.json').then(r=>r.json()))
      ]);
      if (seq!==request || !visible()) return;
      if (!map) {
        map = L.map('tc-map',{zoomAnimation:false,zoomSnap:.25,minZoom:0,maxZoom:19,preferCanvas:true,
          maxBounds:[[-85,-180],[85,180]],maxBoundsViscosity:1,scrollWheelZoom:false}).setView([25,0],1);
        L.geoJSON(await land,{interactive:false,style:{color:'#567689',weight:.7,fillColor:'#294253',fillOpacity:1},
          attribution:'Natural Earth'}).addTo(map);
        canvas=L.DomUtil.create('canvas','tc-cells',map.getPane('overlayPane'));
        map.on('moveend resize',draw);
      }
      map.invalidateSize();
      const initial=!area;
      area=result.coverage;
      $('#tc-summary').textContent=area.count ? `${area.count} 块 · ${area.fresh} 块有效` : '当前筛选没有缓存';
      if (reset || initial) fit(false);
      $('#tc-latest').disabled = !area.latest;
      draw();
      lastUpdate=Date.now();
    } catch(e) {
      if (seq===request) $('#tc-summary').textContent=e.message;
    } finally { if(seq===request) mapBusy=false; }
  }
  function poll() {
    clearTimeout(timer);
    if (!visible()) return;
    timer=setTimeout(async()=>{
      if (!visible()) return;
      if (!busy) {
        await perform('status',true);
        if (!mapBusy && Date.now()-lastUpdate>30000) coverage();
      }
      poll();
    },3000);
  }
  function showURL() {
    $('#tc-url').value = current?.urls?.[$('#tc-style').value] || '';
  }
  function render(data) {
    current = data;
    metrics(data);
    $('#tc-state').textContent = !data.running ? '已停止' : data.config.offline ? '运行中 · 只读缓存' : data.paused_seconds ? `联网暂停 · ${data.paused_seconds} 秒` : '运行中 · 按需缓存';
    $('#tc-stats').textContent = data.running ? `${data.count} 块瓦片 · 内容 ${formatBytes(data.bytes)} / ${data.config.max_mb} MB · 磁盘 ${formatBytes(data.disk_bytes)} · 命中 ${data.hits} · 下载 ${data.downloads} · 失败 ${data.errors}` : '启动后可查看已有缓存、容量与命中统计。';
    $('#tc-performance').textContent = data.running ? `待完成 ${data.pending ?? '—'} · 正在下载 ${data.active_downloads ?? '—'} · 合并重复请求 ${data.coalesced ?? '—'} · 队列满 ${data.queue_full ?? '—'} · 等待超时 ${data.wait_timeouts ?? '—'} · 平均下载 ${data.average_fetch_ms ?? '—'} ms · 平均等待 ${data.average_wait_ms ?? '—'} ms` : '';
    $('#tc-error').textContent = data.last_error || '';
    const game = data.game_start || {};
    $('#tc-game-start').textContent = game.enabled ? '关闭随游戏启动' : '开启随游戏启动';
    $('#tc-game-status').textContent = game.enabled ? `游戏联动：已开启 · ${game.watcher_running ? '检测器运行中' : '检测器启动中或待登录'}${game.error ? ' · ' + game.error : ''}` : '游戏联动：已关闭';
    if (!dirty) {
      $('#tc-directory').value = data.config.directory;
      $('#tc-port').value = data.config.port;
      $('#tc-max').value = data.config.max_mb;
      $('#tc-age').value = data.config.max_age_days;
      $('#tc-background').checked = data.config.background_refresh !== false;
      $('#tc-offline').checked = data.config.offline;
      $('#tc-auto').checked = data.config.autostart;
    }
    for (const id of ['stop', 'prune', 'clear']) $(`#tc-${id}`).disabled = !data.running;
    $('#tc-start').disabled = !!data.running;
    $('#tc-directory').disabled = $('#tc-port').disabled = !!data.running;
    showURL();
  }
  async function perform(action,quiet=false) {
    if (busy) return;
    if (action === 'clear' && !confirm('只删除本缓存数据库中的 ORM 瓦片，不修改存档。删除后需要重新联网下载。确定清空？')) return;
    if (action === 'stop' && !confirm('停止后游戏的本机 ORM 图层将无法加载。确定停止后台缓存服务？')) return;
    if (action === 'start' && dirty) { toast('请先保存设置，再启动缓存。', true); return; }
    if (action==='opacity' && !confirm('将标准图层两端的不透明度至少提高到 45% 和 70%，并保留原配置。继续吗？')) return;
    if (action==='restore-opacity' && !confirm('仅恢复备份中的两项不透明度，保留其他设置。继续吗？')) return;
    const payload = {action};
    if (action === 'game-start') payload.enabled = !current?.game_start?.enabled;
    if (action === 'config') payload.config = {
      directory: $('#tc-directory').value.trim(), port: Number($('#tc-port').value),
      max_mb: Number($('#tc-max').value), max_age_days: Number($('#tc-age').value),
      background_refresh: $('#tc-background').checked, offline: $('#tc-offline').checked, autostart: $('#tc-auto').checked
    };
    const ticket = ++statusSeq;
    if (!quiet) {
      busy = true;
      $('#view-tilecache').setAttribute('aria-busy', 'true');
    }
    const buttons = quiet ? [] : [...$('#view-tilecache').querySelectorAll('button:not(.leaflet-control)')];
    buttons.forEach(b => b.disabled = true);
    try {
      const result = action === 'status' ? await api('/api/tilecache/status') : await api('/api/tilecache/action', {method:'POST', body:JSON.stringify(payload), timeoutMs:60000});
      if (ticket !== statusSeq || (quiet && !visible())) return;
      if (action === 'config') dirty = false;
      render(result.cache);
      if (!quiet) coverage();
      if (action !== 'status') toast(({opacity:'已提高标准图层不透明度。','restore-opacity':'已恢复原不透明度。',start:'缓存已在后台启动，关闭工具箱后仍可使用。',stop:'缓存服务已停止。',config:'缓存设置已保存。',clear:'瓦片缓存已清空。',prune:'已按容量和保留时间清理。','game-start':payload.enabled ? '已开启随游戏启动，无需先打开工具箱。' : '已关闭游戏联动并移除启动项；当前缓存服务不受影响。'})[action]);
    } catch (error) {
      if (ticket !== statusSeq) return;
      $('#tc-error').textContent = error.message;
      if (!quiet) toast(`地图缓存：${error.message}`, true);
    } finally {
      if (!quiet) {
        busy = false;
        $('#view-tilecache').setAttribute('aria-busy', 'false');
      }
      buttons.forEach(b => b.disabled = false);
      if (current && !busy) {
        for (const id of ['stop','prune','clear']) $(`#tc-${id}`).disabled = !current.running;
        $('#tc-start').disabled = !!current.running;
        $('#tc-latest').disabled = !area?.latest;
      }
    }
  }
  for (const id of fields) $(`#tc-${id}`).addEventListener('input', () => {dirty = true;});
  for (const action of ['start','stop','prune','clear','opacity','restore-opacity']) $(`#tc-${action}`).onclick = () => perform(action);
  $('#tc-refresh').onclick = () => perform('status');
  $('#tc-save').onclick = () => perform('config');
  $('#tc-game-start').onclick = () => perform('game-start');
  $('#tc-style').onchange = () => { showURL(); coverage(true); };
  $('#tc-zoom').onchange = () => coverage(true);
  $('#tc-fit').onclick = () => fit(false);
  $('#tc-latest').onclick = () => fit(true);
  $('#tc-copy').onclick = async () => {
    const input = $('#tc-url');
    if (!input.value) return;
    try { await navigator.clipboard.writeText(input.value); toast('地图源地址已复制。'); }
    catch { input.focus(); input.select(); toast('地址已选中，请按 Ctrl+C 复制。'); }
  };
  window.refreshTileCache = () => { poll(); return perform('status'); };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', poll);
})();
