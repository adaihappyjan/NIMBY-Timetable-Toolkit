(() => {
  'use strict';
  const field = name => document.getElementById('ls-' + name);
  const source = $('#save-select'), escape = escapeHtml;
  const selected = new Set(), assigned = new Map(), history = [];
  let data, icons, tags, groups, lines, preview, initialQuery = '', revision = 0, opened = false;
  const basename = path => path.split(/[\\/]/).pop();
  const option = (key, name) => '<option value="' + escape(key) + '">' + escape(name) + '</option>';
  const label = key => !key ? "Default icon" : icons.get(key)?.name || basename(key);
  const tagPath = id => {
    const chain = [], seen = new Set();
    while (tags.has(id) && !seen.has(id)) {
      seen.add(id);
      chain.unshift(tags.get(id).name);
      id = tags.get(id).parent;
    }
    return chain.join(' / ') || id;
  };
  const findLine = line => [line.name, line.code, line.id, line.schedule, ...line.tags.map(tagPath),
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
    key:'line-groups:' + save.replace(/(?:_Icons_\d{8}_\d{6})+(?=\.nimbyrails5$)/i, ''), patch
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
    const used = [...new Set(data.lines.flatMap(row => row.tags))];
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
          type === 't' && !row.tags.includes(key)) return false;
      return !query || findLine(row).includes(query);
    });
  }
  function targets() {
    return new Set([...assigned.keys(), ...(field('mode').value === 'keep' ? [] : selected)]);
  }
  function counts() {
    const rows = visible(), n = selected.size;
    const hidden = n - rows.filter(row => selected.has(row.id)).length;
    field('total').textContent = rows.length + ' / ' + data.lines.length;
    field('count').textContent = "Selected " + n + (hidden ? ' · ' + hidden + " hidden" : '');
    for (const id of ['group','ungroup','none']) field(id).disabled = !n;
    const mode = field('mode').value;
    field('default').disabled = !n;
    field('undo').disabled = !history.length;
    field('instruction').textContent = mode === 'keep'
      ? "Select lines and click an icon. The selection clears after each assignment. Repeat and export all changes together."
      : "Tags apply only to the checked lines. Assigning an icon keeps them selected.";
    field('summary').textContent = assigned.size ? "Pending icons " + assigned.size : '';
    const branch = data.lines.some(row => selected.has(row.id) && (row.parent || row.children.length));
    const warning = mode !== 'keep' && branch;
    field('hint').textContent = warning ? "Branches can inherit tags. Select independent lines to edit tags." :
      mode === 'clear' ? "This removes all game tags from the selected lines." : "Only a new copy will be written. The original is preserved.";
    field('preview').disabled = (mode === 'keep' ? !assigned.size : !n) || warning ||
      (!['keep','clear'].includes(mode) && !field('tags').querySelector(':checked'));
  }
  function list() {
    field('list').innerHTML = visible().map(row => {
      const extra = [row.code, row.depot ? "Depot" : '', row.parent ? "Branch" : '',
        row.children.length ? "Parent" : '', ...row.tags.map(t => tags.get(t)?.name || t)].filter(Boolean);
      const key = assigned.get(row.id) ?? row.icon;
      const badge = key ? thumbnail(key) : '<span class="ls-badge" style="--route:' +
        row.color + '">' + escape((row.code || row.name).split(/[- /]/).pop().slice(0,4)) + '</span>';
      return '<label class="ls-row" title="' + escape([row.id, row.schedule, row.icon].join(' · ')) +
        '"><input type="checkbox" value="' + row.id + '" ' + (selected.has(row.id) ? 'checked' : '') +
        '>' + badge + '<span><b>' + escape(row.name) + '</b><small>' + escape(extra.join(' · ')) +
        '</small>' + (groups[row.id] ? '<em>★ ' + escape(groups[row.id]) + '</em>' : '') +
        (assigned.has(row.id) ? '<em>→ ' + escape(label(key)) + '</em>' : '') +
        (row.paired ? '' : "<em>Read-only icon</em>") + '</span></label>';
    }).join('') || "<p>No matching lines</p>";
    counts();
  }
  function gallery() {
    const q = field('find').value.trim().toLowerCase(), group = field('pack').value;
    const items = data.icons.filter(i => (!group || i.group === group) &&
      (i.name + ' ' + i.pack + ' ' + i.group).toLowerCase().includes(q));
    field('size').textContent = items.length + ' / ' + data.icons.length;
    field('gallery').innerHTML = items.map(i => '<button type="button" data-key="' + escape(i.key) +
      '" title="' + escape(i.pack + ' · ' + i.key) + '">' +
      thumbnail(i.key) + '<span>' + escape(i.name.replaceAll('_',' ')) + '</span></button>').join('') ||
      (data.icons.length ? "<p>No icons found</p>" : "<p>Enable a Workshop line icon pack in the game, save a copy and read it again.</p>");
  }
  function renderAssignments() {
    invalidate();
    field('queue').hidden = !assigned.size;
    field('pending').textContent = assigned.size;
    field('assignments').innerHTML = [...assigned].map(([id,key]) => {
      const line = lines.get(id);
      return '<div title="' + escape(id) + '">' + thumbnail(key) + '<span><b>' +
        escape(line.name) + '</b><small>' + escape(label(line.icon)) + ' → ' + escape(label(key)) +
        '</small></span><button data-remove="' + escape(id) + "\">Unassign</button></div>";
    }).join('');
    list();
    if (assigned.size) window.holdLiveInputs?.();
    status(assigned.size ? "Pending icons " + assigned.size + ' · ' + "Only a new copy will be written. The original is preserved." : "No changes to write.");
  }
  function assign(ids, key) {
    if (!data || state.taskActive) return;
    if (!ids.length) return toast("Select lines first", true);
    if (ids.some(id => !lines.get(id).paired)) return toast("Deselect lines with read-only icons first", true);
    const previous = new Map();
    for (const id of ids) {
      const original = lines.get(id).icon;
      const next = key == null || key === original ? undefined : key;
      if (assigned.get(id) === next) continue;
      previous.set(id, assigned.get(id));
      if (next === undefined) assigned.delete(id);
      else assigned.set(id, next);
    }
    if (previous.size) {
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
  function read() {
    if (!source.value || state.taskActive) return toast("Select a save and wait for the current task to finish.", true);
    if (assigned.size && !confirm("Discard the current icon assignments and continue?")) return;
    invalidate();
    data = null;
    selected.clear();
    assigned.clear();
    history.length = 0;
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
    if (apply) {
      payload.output = outputPath('Icons');
      payload.preview_hash = preview;
      if (!confirm("Write changes to a new copy and keep the original." + '\n' + payload.output)) return;
    }
    invalidate();
    return startTask('workspace', payload, {lineStyle:true,revision});
  }
  window.lineStyleResult = async (result, context) => {
    if (result.output_save) {
      await refreshFileLists();
      updateSources();
      status("Copy created. Load it in the game to verify." + ' ' + basename(result.output_save));
      return;
    }
    if (context?.revision !== revision) return;
    if (result.preview) {
      preview = result.preview_hash;
      const describe = row => [row.paired ? label(row.icon) : "Read-only icon", ...row.tags.map(id => tags.get(id)?.name || id)].join(' · ');
      field('changes').innerHTML = result.changes.map(({id,name,before,after}) => '<div><b>' + escape(name) + ' · ' + escape(id) +
        '</b><s>' + escape(describe(before)) + '</s><strong>→ ' + escape(describe(after)) + '</strong></div>').join('') || "No changes to write.";
      field('write').disabled = !result.changes.length;
      status("Preview ready. Lines changed " + result.changes.length + ' / ' + targets().size);
      return;
    }
    if (result.save !== source.value) return;
    let local;
    try { local = (await prefs(result.save)).value; }
    catch (error) { return status(error.message,true); }
    if (context.revision !== revision) return;
    data = result;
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
    field('pack').innerHTML = option('', "All icons") + [...new Set(data.icons.map(i => i.group))].map(g => option(g,g)).join('');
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
    field('content').hidden = false;
    status([data.lines.length + " lines", data.tags.length + " tags",
      data.icons.length + " icons", ...new Set(data.icons.map(i => i.pack))].join('   ·   '));
  };
  field('save').onchange = () => {
    if (assigned.size && !confirm("Discard the current icon assignments and continue?")) return updateSources();
    source.value = field('save').value;
    source.dispatchEvent(new Event('change'));
  };
  source.addEventListener('change', () => {
    invalidate();
    data = null;
    assigned.clear();
    history.length = 0;
    field('content').hidden = true;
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
        read();
      }
    }
    updateSources();
  };
  field('load').onclick = read;
  field('query').oninput = list;
  field('filter').onchange = field('kind').onchange = list;
  field('visible').onclick = () => { visible().forEach(l => selected.add(l.id)); invalidate(); list(); };
  field('none').onclick = () => { selected.clear(); invalidate(); list(); };
  field('list').onchange = event => {
    const el = event.target;
    if (el.checked) selected.add(el.value);
    else selected.delete(el.value);
    invalidate();
    counts();
  };
  field('group').onclick = () => saveGroup(false);
  field('ungroup').onclick = () => saveGroup(true);
  field('pack').onchange = gallery;
  field('find').oninput = gallery;
  field('gallery').onclick = event => {
    const button = event.target.closest('[data-key]');
    if (button) assign([...selected], button.dataset.key);
  };
  field('default').onclick = () => assign([...selected], '');
  field('assignments').onclick = event => {
    const button = event.target.closest('[data-remove]');
    if (button) assign([button.dataset.remove], null);
  };
  field('reset').onclick = () => assign([...assigned.keys()], null);
  field('undo').onclick = () => {
    if (!data || state.taskActive || !history.length) return;
    for (const [id, key] of history.pop()) {
      if (key === undefined) assigned.delete(id);
      else assigned.set(id, key);
    }
    renderAssignments();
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
