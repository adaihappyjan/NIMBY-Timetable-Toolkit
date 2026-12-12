/* Dedicated panel: no save selection, exports, or long-running task dock. */
(() => {
  viewMeta.tilecache = ['LOCAL TILE CACHE', "ORM Map cache"];
  let current = null, busy = false, dirty = false;
  const fields = ['directory', 'port', 'max', 'age', 'offline', 'auto', 'background'];
  let map, canvas, land, area, statusSeq = 0, request = 0, timer, mapBusy = false, lastUpdate = 0;
  const visible = () => $('#view-tilecache').classList?.contains('active') && !document.hidden;
  const percent = (n,total) => total && Number.isFinite(n) ? (100*n/total).toFixed(1)+'%' : '—';
  const stamp = n => n ? new Date(n*1000).toLocaleTimeString() : '—';
  function metrics(d) {
    const on = d.running, legacy = on && d.engine_version < 3;
    $('#tc-hit').textContent = on ? percent(d.hits, d.hits+d.misses) : '—';
    $('#tc-hit-detail').textContent = on ? `${d.hits ?? 0} / ${(d.hits+d.misses)||0} requests` : '';
    $('#tc-valid').textContent = on ? percent(d.fresh, d.count) : '—';
    $('#tc-fresh').textContent = on && d.fresh != null ? `${d.fresh} / ${d.count} fresh tiles` : '';
    $('#tc-speed').textContent = on && d.rate_bps != null ? formatBytes(d.rate_bps)+'/s' : '—';
    $('#tc-saved').textContent = on && d.saved_bytes != null ? formatBytes(d.saved_bytes) : '—';
    const reason = ({limited:"Server rate limit",network:"Could not reach the map server",http:"Unexpected map server response",invalid:"Invalid image format",disk:"Database write failed"})[d.failure_kind] || "Network temporarily unavailable";
    const health = $('#tc-health');
    health.textContent = legacy ? "An older engine is running. Stop and restart the cache to enable new features." :
      !on ? (d.port_conflict ? "Check the cache port" : "Service stopped. Saved coverage is still available.") :
      d.config.offline ? "Offline mode uses only locally cached tiles." :
      d.paused_seconds ? `${reason} · ${d.paused_seconds} s until the next on-demand retry. Older tiles remain available.` :
      d.last_success ? `Last success ${stamp(d.last_success)} · HTTP ${d.last_code} · ${d.average_fetch_ms} ms average network time` :
      "Waiting for map requests. No test tiles are downloaded.";
    health.setAttribute('data-warn',String(!!(legacy || d.port_conflict || d.paused_seconds)));
    $('#tc-diagnostics').textContent = on && !legacy ?
      `Stale hits ${d.stale_hits} · Refreshing ${d.refreshing} · Unchanged ${d.revalidated} · Deferred ${d.deferred} · Offline misses ${d.offline_misses} · Downloaded ${formatBytes(d.downloaded_bytes)} · Last failure ${stamp(d.last_failure)}` : '';
    const layer = d.layer;
    $('#tc-layer').textContent = !layer?.found ? "No unique local standard rail overlay detected." :
      (layer.visible ? "Standard layer visible" : "Standard layer hidden") + ` · Z${layer.from_zoom} ${percent(layer.from_value,1)} → Z${layer.to_zoom} ${percent(layer.to_value,1)}`;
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
      $('#tc-summary').textContent=area.count ? `${area.count} tiles · ${area.fresh} fresh tiles` : "No cached tiles for this filter";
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
    $('#tc-state').textContent = !data.running ? "Stopped" : data.config.offline ? "Running · Read-only cache" : data.paused_seconds ? `Network paused · ${data.paused_seconds} s` : "Running · On-demand cache";
    $('#tc-stats').textContent = data.running ? `${data.count} tiles · Content ${formatBytes(data.bytes)} / ${data.config.max_mb} MB · Disk ${formatBytes(data.disk_bytes)} · Hits ${data.hits} · Download ${data.downloads} · Failed ${data.errors}` : "Start the service to view cached tiles, size and hit statistics.";
    $('#tc-performance').textContent = data.running ? `Pending ${data.pending ?? '—'} · Downloading ${data.active_downloads ?? '—'} · Merge duplicate requests ${data.coalesced ?? '—'} · Queue full ${data.queue_full ?? '—'} · Wait timed out ${data.wait_timeouts ?? '—'} · Average download ${data.average_fetch_ms ?? '—'} ms · Average wait ${data.average_wait_ms ?? '—'} ms` : '';
    $('#tc-error').textContent = data.last_error || '';
    const game = data.game_start || {};
    $('#tc-game-start').textContent = game.enabled ? "Disable launch with game" : "Enable launch with game";
    $('#tc-game-status').textContent = game.enabled ? `Launch with game: on · ${game.watcher_running ? "Watcher running" : "Watcher starting or waiting for login"}${game.error ? ' · ' + game.error : ''}` : "Launch with game: off";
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
    if (action === 'clear' && !confirm("Delete only ORM tiles in this cache database; saves are unchanged. Tiles will need downloading again. Clear the cache?")) return;
    if (action === 'stop' && !confirm("The game's local ORM layer will stop loading. Stop the background cache service?")) return;
    if (action === 'start' && dirty) { toast("Save settings before starting the cache.", true); return; }
    if (action==='opacity' && !confirm("Raise the two opacity settings to at least 45% and 70%, keeping a backup. Continue?")) return;
    if (action==='restore-opacity' && !confirm("Restore only the two original opacity values and keep all other settings. Continue?")) return;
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
      if (action !== 'status') toast(({opacity:"Standard layer opacity increased.",'restore-opacity':"Original opacity restored.",start:"Cache started in the background and remains available after closing the toolkit.",stop:"Cache service stopped.",config:"Cache settings saved.",clear:"Tile cache cleared.",prune:"Cleaned according to size and retention limits.",'game-start':payload.enabled ? "Launch with game enabled; no need to open the toolkit first." : "Launch-with-game disabled and startup entry removed; the running cache service is unaffected."})[action]);
    } catch (error) {
      if (ticket !== statusSeq) return;
      $('#tc-error').textContent = error.message;
      if (!quiet) toast(`Map cache: ${error.message}`, true);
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
    try { await navigator.clipboard.writeText(input.value); toast("Map source URL copied."); }
    catch { input.focus(); input.select(); toast("URL selected; press Ctrl+C to copy."); }
  };
  window.refreshTileCache = () => { poll(); return perform('status'); };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', poll);
})();
