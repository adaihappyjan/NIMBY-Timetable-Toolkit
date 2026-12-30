(() => {
  'use strict';
  const field = name => document.getElementById('ls-' + name);
  const source = $('#save-select'), escape = escapeHtml;
  const selected = new Set(), assigned = new Map(), history = [], redo = [];
  let assignmentJournal=Promise.resolve(), priorDraft;
  let data, icons, tags, groups, lines, preview, initialQuery = '', revision = 0, opened = false;
  const basename = path => path.split(/[\\/]/).pop();
  const option = (key, name) => '<option value="' + escape(key) + '">' + escape(name) + '</option>';
  const label = key => !key ? "Default icon" : icons.get(key)?.name || basename(key);
  const tagChain = id => {
    const chain = [], seen = new Set();
    while (tags.has(id) && !seen.has(id)) {
      seen.add(id);
      chain.unshift(id);
      id = tags.get(id).parent;
    }
    return chain;
  };
  const tagPath = id => tagChain(id).map(k => tags.get(k).name).join(' / ') || id;
  const lineage = id => {
    const chain = tagChain(id);
    return chain.length ? chain : [id];
  };
  const findLine = line => [line.name, line.code, line.id, line.schedule, line.station_name, line.station_id, ...line.tags.map(tagPath),
    label(line.icon), assigned.has(line.id) ? label(assigned.get(line.id)) : '', groups[line.id]].join(' ').toLowerCase();
  const status = (message, failed=false) => {
    field('status').textContent = message;
    field('status').classList.toggle('ls-error', failed);
  };
  window.lineStyleError = message => status(message, true);
  const thumbnail = key => {
    const item = icons.get(key);
    return item?.png ? '<img alt="" loading="lazy" src="data:image/png;base64,' + item.png + '">' :
      '<span class="ls-fallback">' + escape(item?.name.slice(0, 2) || '—') + '</span>';
  };
  const prefs = (save, patch) => api('/api/workspace/state', {method:'POST', body:JSON.stringify({
    key:'line-groups:' + save.replace(/(?:_(?:Icons|Tags|Demand|CustomTimetable|Workspace)_\d{8}_\d{6})+(?=\.nimbyrails5$)/i, ''), patch
  })});
  function updateSources() {
    field('save').innerHTML = source.innerHTML;
    field('save').value = source.value;
  }
  function invalidate() {
    revision++;
    preview = null;
    field('write').disabled = true;
    field('changes').replaceChildren();
  }
  function filters() {
    const previous = field('filter').value;
    const names = [...new Set(Object.values(groups))].sort();
    field('names').innerHTML = names.map(n => option(n,n)).join('');
    const operators = [...new Set(data.lines.map(row => row.code.split(/[- /]/)[0]).filter(Boolean))].sort();
    const used = [...new Set(data.lines.flatMap(row => row.tags.flatMap(lineage)))];
    field('filter').innerHTML = option('', "All lines") +
      names.map(n => option('g'+n, '★ '+n)).join('') +
      operators.map(n => option('o'+n, n)).join('') +
      used.map(t => option('t'+t, tagPath(t))).join('');
    if ([...field('filter').options].some(o => o.value === previous)) field('filter').value = previous;
  }
  function visible() {
    const query = field('query').value.trim().toLowerCase();
    const [type,...rest] = field('filter').value, key = rest.join('');
    return data.lines.filter(row => {
      const branch = row.parent || row.children.length;
      const kind = field('kind').value;
      if (kind === 'independent' && branch || kind === 'branch' && !branch ||
          kind === 'depot' && !row.depot || kind === 'custom' && !row.icon) return false;
      if (type === 'g' && groups[row.id] !== key || type === 'o' && row.code.split(/[- /]/)[0] !== key ||
          type === 't' && !row.tags.some(id => lineage(id).includes(key))) return false;
      return !query || findLine(row).includes(query);
    });
  }
  function targets() {
    return new Set([...assigned.keys(), ...(field('mode').value === 'keep' ? [] : selected)]);
  }
  function missingDepots() {
    return data.lines.filter(row => row.depot && row.paired && row.station_icon === '' &&
      row.icon && icons.get(row.icon)?.station && !assigned.has(row.id));
  }
  // Normalize only a complete route code or the suffix of a line badge.
  // Never take a pack's sort prefix (e.g. 01) for the route number.
  function matchKey(name, badge=false) {
    const text=String(name||'').normalize('NFKC').trim().toLowerCase();
    const number=badge?text.match(/(?:^|[\s_-])(?:line\s*)?([a-z]?)0*(\d+)(?:\s*\u53f7?\u7ebf)?$/i):
      text.match(/^(?:line\s*)?([a-z]?)0*(\d+)(?:\s*\u53f7?\u7ebf)?$/i);
    return number?number[1]+number[2]:text.replace(/[\x00-\x1f\\/:*?"<>|#;=\[\]]/g,'_');
  }
  function codeMatches() {
    const group = field('pack').value;
    if (!group) return new Map();
    const unique = new Map();
    for (const icon of data.icons) {
      if ((icon.group_id || icon.group) !== group) continue;
      const name = matchKey(icon.name.replace(/\.(png|svg)$/i,''),true);
      unique.set(name, unique.has(name) ? null : icon);
    }
    const normalize = row => matchKey(row.code||row.name);
    const codes = new Set(), repeated = new Set();
    for (const row of data.lines) {
      const code = normalize(row);
      if (codes.has(code)) repeated.add(code);
      codes.add(code);
    }
    const matches = new Map();
    for (const row of data.lines) {
      const code = normalize(row), icon = unique.get(code);
      if (!code || !icon || repeated.has(code) || !row.paired || assigned.has(row.id) ||
          (selected.size && !selected.has(row.id)) || (row.depot && !icon.station)) continue;
      if (row.icon !== icon.key || (row.depot && row.station_icon !== icon.key)) matches.set(row.id,icon.key);
    }
    return matches;
  }
  function showMatches() {
    const count = codeMatches().size;
    field('match').hidden = !count;
    field('auto').textContent = (selected.size ? "Match selected lines" : "Match all lines") + ' (' + count + ')';
  }
  const describeIcon = row => row.depot && row.station_id
    ? "Line icon " + label(row.icon) + ' · ' + "Depot station " + label(row.station_icon)
    : label(row.icon);
  const tagLocked = row=>row.tag_editable===false||row.parent||row.children.length;
  function showSkipped(rows, forTags=false){
    field('skipped').textContent=rows.length?"Skip "+rows.length+' · '+rows.map(r=>r.name+' ('+
      (forTags?"Inherited or read-only tags":!r.paired?"Read-only icon":"Incompatible station icon")+')').join('、'):'';
  }
  function counts() {
    const rows = visible(), n = selected.size;
    const hidden = n - rows.filter(row => selected.has(row.id)).length;
    field('total').textContent = rows.length + ' / ' + data.lines.length;
    const missing = missingDepots().length;
    field('repair').hidden = !missing;
    field('sync').textContent = "Fill missing depot icons" + ' (' + missing + ')';
    showMatches();
    field('count').textContent = "Selected " + n + (hidden ? ' · ' + hidden + " hidden" : '');
    window.iconStudioSelection?.(data.lines.filter(row => selected.has(row.id)));
    for (const id of ['group','ungroup','none']) field(id).disabled = !n;
    const mode = field('mode').value;
    const marked=new Set([...field('tags').querySelectorAll(':checked')].map(el=>el.value));
    const info=field('selection');
    info.hidden=!n;
    info.textContent=data.lines.filter(r=>selected.has(r.id)).slice(0,5).map(r=>{
      const removed=r.tags.filter(k=>mode==='clear'||(mode==='replace'&&!marked.has(k))||(mode==='remove'&&marked.has(k)));
      return r.name+' · '+(r.tags.map(tagPath).join('、')||"No tags")+(removed.length?" · Will remove "+removed.map(tagPath).join('、'):'');
    }).join('\n')+(n>5?'\n… '+(n-5)+" more to check in the preview":'');
    field('default').disabled = !n;
    field('undo').disabled = !history.length;
    field('redo').disabled = !redo.length;
    field('instruction').textContent = mode === 'keep'
      ? "To add tags too, select “Add” above first. For icon-only changes, picking an icon queues the change and clears the selection."
      : "Tags apply only to the checked lines. Assigning an icon keeps them selected.";
    field('summary').textContent = assigned.size ? "Pending icons " + assigned.size : '';
    const branch = data.lines.some(row => selected.has(row.id) && tagLocked(row));
    const warning = mode !== 'keep' && branch;
    field('new-row').hidden=!['add','replace'].includes(mode);
    field('eligible').textContent=mode==='keep'?"Select editable icons only":"Select editable tags only";
    field('hint').textContent = warning ? "Branches can inherit tags. Select independent lines to edit tags." :
      mode === 'clear' ? "This removes all game tags from the selected lines." : "Only a new copy will be written. The original is preserved.";
    field('preview').disabled = (mode === 'keep' ? !assigned.size : !n) || warning ||
      (!['keep','clear'].includes(mode) && !field('tags').querySelector(':checked') && (field('new-row').hidden||!field('new-tag').value.trim()));
  }
  function list() {
    field('list').innerHTML = visible().map(row => {
      const extra = [row.code, row.depot ? "Depot" : '', row.station_name, row.parent ? "Branch" : '',
        row.children.length ? "Parent" : '', ...row.tags.map(tagPath)].filter(Boolean);
      const key = assigned.get(row.id) ?? row.icon;
      const badge = key ? thumbnail(key) : '<span class="ls-badge" style="--route:' +
        row.color + '">' + escape((row.code || row.name).split(/[- /]/).pop().slice(0,4)) + '</span>';
      return '<label class="ls-row" title="' + escape([row.id, row.schedule, label(row.icon)].join(' · ')) +
        '"><input type="checkbox" value="' + row.id + '" ' + (selected.has(row.id) ? 'checked' : '') +
        '>' + badge + '<span><b>' + escape(row.name) + '</b><small>' + escape(extra.join(' · ')) +
        '</small>' + (groups[row.id] ? '<em>★ ' + escape(groups[row.id]) + '</em>' : '') +
        (row.depot && row.station_id && row.icon !== row.station_icon
          ? "<em>Depot station " + escape(label(row.station_icon)) + '</em>' : '') +
        (assigned.has(row.id) ? '<em>→ ' + escape(label(key)) + '</em>' : '') +
        (row.paired ? '' : "<em>Read-only icon · "+escape(row.icon?label(row.icon):"Unverified reference")+'</em>') + '</span></label>';
    }).join('') || "<p>No matching lines</p>";
    counts();
  }
  function gallery() {
    const q = field('find').value.trim().toLowerCase(), group = field('pack').value;
    const items = data.icons.filter(i => (!group || (i.group_id || i.group) === group) &&
      (i.name + ' ' + i.pack + ' ' + i.group).toLowerCase().includes(q));
    field('size').textContent = items.length + ' / ' + data.icons.length;
    field('gallery').innerHTML = items.map(i => '<button type="button" data-key="' + escape(i.key) +
      '" title="' + escape(i.pack + ' · ' + (i.local ? i.name : i.key)) + '">' +
      thumbnail(i.key) + '<span>' + escape(i.name.replaceAll('_',' ')) + '</span></button>').join('') ||
      (data.icons.length ? "<p>No icons found</p>" : "<p>Enable a local or Workshop icon pack in the game, save a copy and read it again.</p>");
  }
  function renderAssignments() {
    invalidate();
    field('queue').hidden = !assigned.size;
    field('pending').textContent = assigned.size;
    field('assignments').innerHTML = [...assigned].map(([id,key]) => {
      const line = lines.get(id);
      return '<div title="' + escape(id) + '">' + thumbnail(key) + '<span><b>' +
        escape(line.name) + '</b><small>' + escape(describeIcon(line)) + ' → ' + escape(label(key)) +
        '</small></span><button data-icon="minus" data-remove="' + escape(id) + "\">Unassign</button></div>";
    }).join('');
    window.ToolkitIcons?.mount(field('assignments'));
    list();
    if (assigned.size) window.holdLiveInputs?.();
    const snapshot=data, patch={assignments:[...assigned]};
    const key='line-draft:'+data.fingerprint;
    assignmentJournal=assignmentJournal.catch(()=>{}).then(()=>api('/api/workspace/state',{
      method:'POST',body:JSON.stringify({key,patch})
    })).catch(error=>{if(data===snapshot)status(error.message,true);});
    status(assigned.size ? "Pending icons " + assigned.size + ' · ' + "Only a new copy will be written. The original is preserved." : "No changes to write.");
  }
  function assign(ids, key, targetsById=null) {
    if (!data || state.taskActive) return;
    if (!ids.length) return toast("Select lines first", true);
    const blocked=ids.filter(id=>{
      const row=lines.get(id), target=targetsById?targetsById.get(id):key;
      return !row?.paired||(row.depot&&target&&!icons.get(target)?.station);
    });
    showSkipped(blocked.map(id=>lines.get(id)));
    if(blocked.length){
      const excluded=new Set(blocked);
      ids=ids.filter(id=>!excluded.has(id));
      if(!ids.length)return status(field('skipped').textContent,true);
    }
    const previous = new Map();
    for (const id of ids) {
      const row = lines.get(id);
      const target = targetsById ? targetsById.get(id) : key;
      const unchanged = target === row.icon && (!row.depot || target === row.station_icon);
      const next = target == null || unchanged ? undefined : target;
      if (assigned.get(id) === next) continue;
      previous.set(id, assigned.get(id));
      if (next === undefined) assigned.delete(id);
      else assigned.set(id, next);
    }
    if (previous.size) {
      redo.length=0;
      history.push(previous);
      if (history.length > 50) history.shift();
    }
    if (key != null && field('mode').value === 'keep') selected.clear();
    renderAssignments();
  }
  async function saveGroup(remove) {
    if (!data) return;
    const name = field('category').value.trim();
    if (!remove && !name) return toast("Enter a category name first", true);
    const next = {...groups}, snapshot = data;
    field('group').disabled = field('ungroup').disabled = true;
    for (const id of selected) {
      if (remove) delete next[id];
      else next[id] = name;
    }
    try {
      await prefs(snapshot.save, {groups:next});
      if (snapshot !== data) return;
      groups = next;
      filters();
      list();
      toast("Category saved locally");
    } catch (error) { status(error.message,true); }
    finally { if (data === snapshot) counts(); }
  }
  function tagLibraryOnly(){
    const version=state.readiness?.save===source.value ? state.readiness.game_version.save_release : state.bootstrap?.files.saves.find(f=>f.path===source.value)?.save_release;
    return version==='1.19.10';
  }
  function read() {
    if (!source.value || state.taskActive) return toast("Select a save and wait for the current task to finish.", true);
    if(tagLibraryOnly()){
      status("This version supports the in-game tag library. To change icons or assign tags, save a copy in 1.20.4 / 1.20.5 and reopen it.");
      $('#tt-panel').hidden?$('#tt-open').click():$('#tt-read').click();
      return;
    }
    if (assigned.size && !confirm("Discard the current icon assignments and continue?")) return;
    invalidate();
    data = null;
    selected.clear();
    window.iconStudioSelection?.([]);
    assigned.clear();
    history.length = redo.length = 0;
    field('content').hidden = true;
    status("Checking lines and icons…");
    return startTask('workspace', {operation:'line-style', save:source.value}, {lineStyle:true,revision});
  }
  function submit(apply) {
    if (state.taskActive || !data || data.save !== source.value || (apply && !preview)) return;
    const mode = field('mode').value;
    const payload = {operation:'line-style', save:data.save, fingerprint:data.fingerprint, apply,
      selected:mode === 'keep' ? [] : [...selected], mode, icon_assignments:Object.fromEntries(assigned),
      tags:['keep','clear'].includes(mode) ? [] : [...field('tags').querySelectorAll(':checked')].map(t => t.value)};
    if(['add','replace'].includes(mode)&&field('new-tag').value.trim())
      payload.new_tag_path=field('new-tag').value.split('>').map(s=>s.trim());
    if (apply) {
      payload.output = outputPath('Icons');
      payload.preview_hash = preview;
      if (!confirm("Write changes to a new copy and keep the original." + '\n' + payload.output)) return;
    }
    invalidate();
    return startTask('workspace', payload, {lineStyle:true,revision});
  }
  function updatePacks() {
    const packs = new Map(data.icons.map(i => [i.group_id || i.group, (i.local ? "Local · " : 'Workshop · ') + (i.pack===i.group?'':i.pack+' / ') + i.group]));
    field('pack').innerHTML = option('', "All icons") + [...packs].map(([g,n]) => option(g,n)).join('');
  }
  window.lineStylePackUsage = mod => {
    if (!data) return null;
    const uses = key => key?.startsWith('local:' + mod + '/');
    return {
      saved:data.lines.filter(row => uses(row.icon) || uses(row.station_icon)).map(row => row.name),
      pending:data.lines.filter(row => uses(assigned.get(row.id))).map(row => row.name)
    };
  };
  function inactivePacks(names) {
    const missing=data.missing||[], unsupported=data.unsupported||[];
    field('diagnostics').open=!!(missing.length||!data.icons.length);
    field('diagnostics').hidden=!(names.length+missing.length+unsupported.length);
    field('diagnostic-summary').textContent="Installed but inactive "+names.length+" · Missing references "+missing.length+" · Unsupported or no usable images "+unsupported.length;
    field('missing').innerHTML=missing.map(k=>'<p>'+escape(k)+(data.backup_files?.[k]?" · Backup "+escape(data.backup_files[k])+' <button type="button" data-icon="copy" data-backup="'+escape(k)+"\">Copy backup path</button>":'')+'</p>').join('')+escape(unsupported.join(' · '));
    window.ToolkitIcons?.mount(field('missing'));
    field('inactive').hidden = !names.length;
    field('inactive').textContent = "Installed but inactive in this save. Enable these packs in the game and save a new copy." + ' ' + names.join(' · ');
  }
  window.lineStylePackChanged = (pack, installed) => {
    if (!data) return;
    const id = 'local:' + pack.mod_id;
    if (installed && data.enabled_icon_packs) {
      inactivePacks(installed.filter(p => !data.enabled_icon_packs.includes(p.mod_id)).map(p => p.name));
    }
    // Never expose a newly installed pack until the loaded save actually enables it.
    if (!data.enabled_icon_packs?.includes(pack.mod_id) && !data.icons.some(i => i.group_id === id)) return;
    const group = field('pack').value;
    const fresh = pack.deleted ? [] : pack.icons.map(i => ({
      key:id + '/' + i.original, group_id:id, group:pack.name, pack:pack.name,
      name:i.name, station:true, recolor:pack.recolor, png:i.png, local:true
    }));
    data.icons = [...fresh, ...data.icons.filter(i => i.group_id !== id)];
    icons = new Map(data.icons.map(i => [i.key,i]));
    const missing = key => key?.startsWith(id + '/') && !icons.has(key);
    for (const [line,key] of assigned) if (missing(key)) assigned.delete(line);
    for (const previous of [...history,...redo]) {
      for (const [line,key] of previous) if (missing(key)) previous.set(line,undefined);
    }
    updatePacks();
    field('pack').value = pack.deleted && group === id ? '' : group;
    gallery();
    renderAssignments();
  };
  window.lineStyleResult = async (result, context) => {
    if (result.output_save) {
      await refreshFileLists();
      updateSources();
      if(context?.revision!==revision || !result.compressed_readback_verified || !result.atomic_write_verified)
        return toast("Check the new copy. Your draft was retained · "+result.output_save);
      assigned.clear();selected.clear();history.length=redo.length=0;priorDraft=[];
      field('new-tag').value='';field('mode').value='keep';field('tags').hidden=true;
      field('tags').querySelectorAll(':checked').forEach(e=>e.checked=false);
      field('resume').hidden=true;
      renderAssignments();
      const next=field('continue');
      next.hidden=false;
      next.onclick=()=>{
        if(assigned.size&&!confirm("Discard the current icon assignments and continue?"))return;
        if(![...source.options].some(o=>o.value===result.output_save))source.add(new Option(basename(result.output_save),result.output_save));
        source.value=result.output_save;
        source.dispatchEvent(new Event('change'));
        read();
      };
      status("Copy created. Load it in the game to verify." + ' ' + basename(result.output_save));
      return;
    }
    if (context?.revision !== revision) return;
    if (result.preview) {
      preview = result.preview_hash;
      const added=new Map((result.additions||[]).map(t=>[t.id,t.path.join(' / ')]));
      const describe = row => [row.paired ? describeIcon(row) : "Read-only icon", ...row.tags.map(k=>added.get(k)||tagPath(k))].join(' · ');
      field('changes').innerHTML = result.changes.map(({id,name,before,after}) => '<div><b>' + escape(name) + ' · ' + escape(id) +
        '</b><s>' + escape(describe(before)) + '</s><strong>→ ' + escape(describe(after)) + '</strong></div>').join('') || "No changes to write.";
      field('write').disabled = !result.changes.length;
      status("Preview ready. Lines changed " + result.changes.length + ' / ' + targets().size);
      return;
    }
    if (result.save !== source.value) return;
    let local;
    let draft;
    try {
      await assignmentJournal;
      local = (await prefs(result.save)).value;
      draft = (await api('/api/workspace/state',{method:'POST',body:JSON.stringify({key:'line-draft:'+result.fingerprint})})).value;
    }
    catch (error) { return status(error.message,true); }
    if (context.revision !== revision) return;
    data = result;
    field('version').textContent=result.save_release;
    field('new-tag').value='';
    showSkipped([]);
    inactivePacks(data.inactive_packs || []);
    lines = new Map(data.lines.map(line => [line.id,line]));
    groups = local.groups || {};
    icons = new Map(data.icons.map(i => [i.key,i]));
    tags = new Map(data.tags.map(i => [i.id,i]));
    data.lines.sort((a,b) => a.name.localeCompare(b.name,undefined,{numeric:true}));
    field('mode').value = 'keep';
    field('mode').disabled = !data.tags.length;
    field('tags').hidden = true;
    field('tags').innerHTML = [...tags.keys()].sort((a,b) => parseInt(a,16)-parseInt(b,16))
      .map(id => '<label><input type="checkbox" value="' + escape(id) + '">' + escape(tagPath(id)) + '</label>').join('');
    updatePacks();
    field('kind').value = 'all';
    for (const id of ['query','filter','find','category']) field(id).value = '';
    field('query').value = initialQuery;
    field('find').value = initialQuery;
    initialQuery = '';
    filters();
    field('queue').hidden = true;
    field('assignments').replaceChildren();
    list();
    gallery();
    priorDraft=Array.isArray(draft?.assignments)?draft.assignments:[];
    field('resume').hidden=!priorDraft.length;
    field('content').hidden = false;
    status([data.lines.length + " lines", data.tags.length + " tags",
      data.icons.length + " icons", ...new Set(data.icons.map(i => i.pack))].join('   ·   '));
  };
  field('missing').onclick=async event=>{
    const file=data?.backup_files?.[event.target.closest('[data-backup]')?.dataset.backup];
    if(!file)return;
    try{await navigator.clipboard.writeText(file);toast("Backup path copied");}
    catch{toast("Please copy the path above manually",true);}
  };
  field('save').onchange = () => {
    if (assigned.size && !confirm("Discard the current icon assignments and continue?")) return updateSources();
    source.value = field('save').value;
    source.dispatchEvent(new Event('change'));
    if(source.value&&!state.taskActive)window.openLineStyle();
  };
  source.addEventListener('change', () => {
    invalidate();
    window.iconStudioSelection?.([]);
    data = null;
    assigned.clear();
    history.length = redo.length = 0;
    field('content').hidden = field('continue').hidden = true;
    updateSources();
    status("Save changed. Reload the data");
  });
  new MutationObserver(updateSources).observe(source, {childList:true});
  window.openLineStyle = () => {
    if (!opened) {
      opened = true;
      const file = new URLSearchParams(location.hash.split('?')[1]).get('save');
      const found = [...source.options].find(o => basename(o.value) === file);
      if (found && found.value !== source.value) {
        source.value = found.value;
        source.dispatchEvent(new Event('change'));
      }
      if (found && !state.taskActive) {
        initialQuery = new URLSearchParams(location.hash.split('?')[1]).get('search') || '';
      }
    }
    updateSources();
    if(!data && $('#ls-save') && window.canAutoRead(tagLibraryOnly()?'workspace/tag-tree':'workspace/line-style')) read();
  };
  field('new-tag').oninput=()=>{invalidate();counts();window.holdLiveInputs?.();};
  field('eligible').onclick=()=>{
    const mode=field('mode').value;
    const pool=selected.size?data.lines.filter(row=>selected.has(row.id)):visible();
    selected.clear();
    const skipped=[];
    for(const row of pool){
      if(mode==='keep'?!row.paired:tagLocked(row))skipped.push(row);
      else selected.add(row.id);
    }
    showSkipped(skipped,mode!=='keep');invalidate();list();
  };
  field('load').onclick = read;
  field('refresh').onclick = async () => {
    if (state.taskActive) return;
    field('refresh').disabled = true;
    try { await refreshFileLists(); updateSources(); toast("Save list refreshed"); }
    catch (error) { status(error.message,true); }
    finally { field('refresh').disabled = false; }
  };
  field('query').oninput = list;
  field('filter').onchange = field('kind').onchange = list;
  field('visible').onclick = () => { showSkipped([]);visible().forEach(l => selected.add(l.id)); invalidate(); list(); };
  field('none').onclick = () => { showSkipped([]);selected.clear(); invalidate(); list(); };
  field('list').onchange = event => {
    const el = event.target;
    if (el.checked) selected.add(el.value);
    else selected.delete(el.value);
    invalidate();
    counts();
  };
  field('group').onclick = () => saveGroup(false);
  field('ungroup').onclick = () => saveGroup(true);
  field('pack').onchange = () => { gallery(); showMatches(); };
  field('find').oninput = gallery;
  field('gallery').onclick = event => {
    const button = event.target.closest('[data-key]');
    if (button) assign([...selected], button.dataset.key);
  };
  field('default').onclick = () => assign([...selected], '');
  function assignBatch(batch) {
    if (batch.size) assign([...batch.keys()], null, batch);
  }
  field('sync').onclick = () => assignBatch(new Map(missingDepots().map(row => [row.id,row.icon])));
  field('auto').onclick = () => assignBatch(codeMatches());
  field('assignments').onclick = event => {
    const button = event.target.closest('[data-remove]');
    if (button) assign([button.dataset.remove], null);
  };
  field('reset').onclick = () => assign([...assigned.keys()], null);
  function moveAssignment(from, to) {
    if (!data || state.taskActive || !from.length) return;
    const inverse = new Map();
    for (const [id, key] of from.pop()) {
      inverse.set(id,assigned.get(id));
      if (key === undefined) assigned.delete(id);
      else assigned.set(id, key);
    }
    to.push(inverse);
    renderAssignments();
  }
  field('undo').onclick = () => moveAssignment(history,redo);
  field('redo').onclick = () => moveAssignment(redo,history);
  field('resume').onclick = () => {
    if(!data||state.taskActive||!priorDraft.length)return;
    const draft=new Map(priorDraft);
    for(const [id,key] of draft){
      const line=lines.get(id);
      if(!line?.paired||(key&&(!icons.has(key)||(line.depot&&!icons.get(key).station))))
        return status("No matching draft for this revision",true);
    }
    if(assigned.size&&!confirm("Replace current edits with the draft?"))return;
    assign([...new Set([...assigned.keys(),...draft.keys()])],null,draft);
  };
  field('mode').onchange = () => {
    field('tags').hidden = ['keep','clear'].includes(field('mode').value);
    invalidate();
    counts();
  };
  field('tags').onchange = () => { invalidate(); counts(); };
  field('preview').onclick = () => submit(false);
  field('write').onclick = () => submit(true);
})();
