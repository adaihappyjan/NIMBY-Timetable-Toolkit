/* Demand weights from a validated save snapshot or a separate curve TSV. */
(() => {
  'use strict';
  const hours = Array.from({length:168}, (_, i) => i);
  const km = [];
  for (const [end, step] of [[100,5],[500,20],[2500,100],[10000,500],[20000,1000]]) {
    for (let n = (km.at(-1) || 0) + step; n <= end; n += step) km.push(n);
  }
  function parse(text) {
    const invalid = () => { throw Error("Select a complete in-game demand curve with 168 hours and 85 distance points."); };
    const rows = text.replace(/^\ufeff/, '').trimEnd().split(/\r?\n/).map(r => r.replace(/\t+$/, '').split('\t'));
    if (rows.length < 171 + km.length || rows[0].join('\t') !== 'hour\torigin\tdestination' ||
        rows[169].join() !== '' || rows[170].join('\t') !== 'km\tdemand') invalid();
    const data = {origin:[], destination:[], distance:[]};
    function row(fields, index, keys) {
      if (fields.length !== keys.length+1 || fields[0] !== String(index)) invalid();
      keys.forEach((k,i) => {
        const v = fields[i+1];
        if (!/^(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(v) || !(+v >= 0 && +v <= 100)) invalid();
        data[k].push(v);
      });
    }
    hours.forEach(i => row(rows[i+1], i, ['origin','destination']));
    km.forEach((n,i) => row(rows[i+171], n, ['distance']));
    // Keep 1.20 return and commuter settings in their original order and units.
    let pos = 171+km.length;
    const seen = new Set();
    while (pos < rows.length) {
      if (rows[pos].join() === '') ++pos;
      const header = rows[pos++] || [], key = header[1];
      if (header.length !== 2 || header[0] !== 'hour' || !['return_s','commuter_p'].includes(key) || seen.has(key)) invalid();
      seen.add(key);
      data[key] = [];
      for (const i of hours) {
        const r = rows[pos++] || [];
        if (r.length !== 2 || r[0] !== String(i) || !/^\d+(?:\.\d+)?$/.test(r[1]) || !Number.isFinite(+r[1])) invalid();
        if (key === 'commuter_p' && +r[1] > 100) invalid();
        data[key].push(r[1]);
      }
    }
    if (seen.size) data.extra = rows.slice(171+km.length).map(r => r.join('\t'));
    return data;
  }
  function serialize(data) {
    return ['hour\torigin\tdestination', ...hours.map(i => [i,data.origin[i],data.destination[i]].join('\t')),
      '', 'km\tdemand', ...km.map((n,i) => n+'\t'+data.distance[i]), ...(data.extra || []), ''].join('\r\n');
  }
  function adjust(data, {field, day, from, to, mode, amount}) {
    const distance = field === 'distance';
    const limit = field === 'return_s' ? 86400 : 100;
    if (!['distance','origin','destination','commuter_p','return_s'].includes(field) ||
        !data[field] || !['scale','set'].includes(mode) ||
        !Number.isFinite(amount) || amount < 0 || amount > (mode === 'scale' ? 10 : limit))
      throw Error("Use a factor from 0 to 10, a percentage from 0 to 100, or a return interval from 0 to 1440 minutes.");
    if (distance ? !km.includes(from) || !km.includes(to) || from > to :
        !Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from >= to || to > 24 ||
        !/^(?:all|work|weekend|[0-6])$/.test(day)) throw Error("Choose a valid range.");
    let changed = 0, clipped = 0;
    const values = data[field].map((v,i) => {
      const d = Math.floor(i/24);
      const matches = day === 'all' || String(d) === day || (day === 'work' && d < 5) || (day === 'weekend' && d >= 5);
      if (distance ? km[i] < from || km[i] > to : !matches || i%24 < from || i%24 >= to) return v;
      const n = mode === 'scale' ? +v * amount : amount;
      if (n === +v) return v;
      if (n > limit) ++clipped;
      const next = Math.min(limit,n).toFixed(8).replace(/\.?0+$/, '') || '0';
      if (+next === +v) return v;
      ++changed;
      return next;
    });
    const next = {...data,[field]:values};
    if (data.extra && ['commuter_p','return_s'].includes(field)) {
      const start = data.extra.indexOf('hour\t'+field);
      if (start < 0) throw Error("Invalid demand value or range. Read the curve again.");
      next.extra = data.extra.slice();
      values.forEach((value,i)=>{next.extra[start+1+i]=i+'\t'+value;});
    }
    return {data:next, changed, clipped};
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {parse, serialize, adjust, km};
    return;
  }

  const el = name => document.getElementById('dc-' + name);
  const weekdays = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
  const clock = n => String(n).padStart(2,'0') + ':00';
  const history = [];
  let original, current, pending, sequence = 0, saveData, selected, plan;
  const source = $('#save-select');
  const pax = window.paxEditor;
  const labels = {origin:"Origin demand",destination:"Destination attraction",distance:"Distance weight",
    commuter_p:"Commuter share",return_s:"Return interval"};
  const fields = Object.keys(labels);
  const duration = n => {
    const s = Math.round(n);
    return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(v=>String(v).padStart(2,'0')).join(':');
  };
  weekdays.forEach((d,i) => el('day').add(new Option(d, i)));
  function draw() {
    const field = el('field').value, distance = field === 'distance';
    const x = distance ? km : hours;
    const label = i => distance ? km[i] + ' km' : weekdays[Math.floor(i/24)] + ' ' + clock(i%24);
    const time = field === 'return_s';
    const fmt = v => time ? duration(v) : Number(Number(v).toFixed(5));
    const series = (data, color) => '<polyline fill="none" stroke="' + color + '" stroke-width="2" points="' +
      x.map((_,i) => (35 + i*690/(x.length-1)).toFixed(1) + ',' + (117 - Number(data[field][i])/(time?864:1)).toFixed(2)).join(' ') + '"/>';
    const ticks = distance ? [0,19,39,59,74,84] : [0,24,48,72,96,120,144];
    el('chart').innerHTML = '<svg viewBox="0 0 770 150" aria-hidden="true"><g fill="currentColor" font-size="11">' +
      [0,50,100].map(n => '<path stroke="currentColor" opacity=".2" d="M35 '+(117-n)+'h690"/><text y="'+(121-n)+'">'+(time?n*.24+' h':n+'%')+'</text>').join('') +
      ticks.map(i => '<text x="'+(35+i*690/(x.length-1))+'" y="139" text-anchor="middle">'+(distance ? label(i) : weekdays[i/24])+'</text>').join('') +
      '</g>' + series(original, 'var(--muted)') + series(pending || current, 'var(--aqua)') + '</svg>';
    el('table').innerHTML = '<table><thead><tr><th>'+(distance ? "Distance" : "Time")+"</th><th>Original</th><th>Added</th><th>Preview</th></tr></thead><tbody>" +
      x.map((_,i) => '<tr><td>'+label(i)+'</td><td>'+fmt(original[field][i])+'</td><td>'+fmt(current[field][i])+'</td><td>'+fmt((pending || current)[field][i])+'</td></tr>').join('') + '</tbody></table>';
  }
  function hasChanges() {
    return current && (pax.changes().length || fields.some(k => current[k]?.some((v,i) => +v !== +original[k][i])));
  }
  function invalidate() {
    ++sequence;
    plan = null;
    el('changes').hidden = el('write').disabled = true;
    el('preview').disabled = !hasChanges();
    el('status').textContent = '';
  }
  function preview() {
    if (!current) return;
    invalidate();
    pending = null;
    el('apply').disabled = true;
    el('undo').disabled = el('reset').disabled = !history.length;
    el('export').disabled = !hasChanges() || !!saveData;
    el('status').textContent = '';
    el('state').textContent = '';
    try {
      const result = adjust(current,{field:el('field').value, day:el('day').value,
        from:+el('from').value, to:+el('to').value, mode:el('mode').value,
        amount:el('value').valueAsNumber * (el('mode').value === 'set' && el('field').value === 'return_s' ? 60 : 1)});
      pending = result.data;
      el('apply').disabled = !result.changed || !!selected?.linked;
      el('state').textContent = "Added " + history.length + " · Preview changes " + result.changed +
        " · Capped " + result.clipped + " · Gray shows the original, teal shows the preview";
    } catch (e) { el('status').textContent = e.message; }
    draw();
  }
  function ranges() {
    const distance = el('field').value === 'distance';
    el('days').hidden = distance;
    el('from-label').textContent = distance ? "Shortest distance" : "Start time";
    el('to-label').textContent = distance ? "Longest distance" : "End time";
    const list = distance ? km : hours.slice(0,25);
    for (const id of ['from','to']) {
      const values = distance ? list : id === 'from' ? list.slice(0,-1) : list.slice(1);
      el(id).replaceChildren(...values.map(i => new Option(distance ? i+' km' : clock(i), i)));
    }
    el('to').value = String(list.at(-1));
    preview();
  }
  function mode(factor = '1.2') {
    const scale = el('mode').value === 'scale';
    const time = el('field').value === 'return_s';
    el('label').textContent = scale ? "Multiplier" : time ? "min" : "Percent";
    el('value').max = scale ? 10 : time ? 1440 : 100;
    el('value').value = scale ? factor : time ? '480' : '50';
    preview();
  }
  function example(start,end,factor){
    if(!current||selected?.linked)return;
    el('field').value='origin';el('day').value='work';el('mode').value='scale';
    ranges();el('from').value=start;el('to').value=end;mode(factor);
  }
  el('morning').onclick=()=>example(7,9,'1.2');
  el('midday').onclick=()=>example(10,16,'0.8');
  el('field').onchange = () => { ranges(); mode('1'); };
  el('mode').onchange = () => mode();
  for (const name of ['day','from','to','value']) el(name).oninput = preview;
  function open(data, name) {
    original = current = data;
    history.length = 0;
    el('name').textContent = name + (saveData?.save_release ? ' · '+saveData.save_release : '');
    pax.reset(saveData?.pax, selected, invalidate, saveData?.pax_warning);
    el('field').replaceChildren(...fields.filter(k=>data[k]).map(k=>new Option(labels[k],k)));
    el('controls').hidden = false;
    el('examples').hidden=!!selected?.linked;
    el('mode').disabled = el('value').disabled = !!selected?.linked;
    el('field').value = 'origin';
    el('day').value = 'all';
    el('mode').value = 'scale';
    el('source').hidden = !saveData;
    el('copy').hidden = !saveData || (selected.linked && !saveData.pax);

    el('export').hidden = !!saveData;
    el('guide').textContent = saveData ? (selected.linked ?
      "Time and distance values in mod curves are read-only. Clone the curve in game, save a copy and reopen it." :
      "Passenger settings are included automatically. Add curve edits before reviewing. ID 0x0 is the population curve.") :
      "Only applied changes are exported. Assign the curve to population or points of interest in the game. The original file stays unchanged.";
    ranges();
    mode('1');
  }
  const mayDiscard = () => !hasChanges() || confirm("Loading another curve will discard these adjustments. Continue?");
  function choose() {
    selected = saveData.curves[el('curve').selectedIndex];
    open(selected.data, saveData.save.split(/[\\/]/).pop());
  }
  el('curve').onchange = () => {
    if (mayDiscard()) choose();
    else el('curve').value = selected.id;
  };
  source.addEventListener('change', () => {
    ++sequence;
    if (!saveData) return;
    saveData = selected = current = original = plan = null;
    pax.reset(null);
    el('source').hidden = el('controls').hidden = true;
    el('name').textContent = '';
    el('status').textContent = "Save changed. Reload the data";
  });
  function task(req) {
    return startTask('workspace', {operation:'demand', save:source.value, ...req}, {demand:true, sequence, req});
  }
  el('save').onclick = () => {
    if (!source.value) return window.demandError("Select a save first");
    if (state.taskActive) return toast("A task is running; wait for completion or cancel it first.",true);
    task({});
  };
  el('preview').onclick = () => {
    if (!saveData || !hasChanges() || source.value !== saveData.save) return;
    if ((!pending || !el('apply').disabled) && !confirm("The current preview is pending. Review only applied changes?")) return;
    const changes = [];
    fields.forEach(k => current[k]?.forEach((s,i) => {
      const scale = k === 'return_s' ? 1 : 100;
      if (Math.fround(+s/scale) !== Math.fround(+original[k][i]/scale)) changes.push([k,i,+s]);
    }));
    let pax_changes;
    try { pax_changes=pax.changes(true); } catch(e) { return window.demandError(e.message); }
    if (!changes.length && !pax_changes.length) return window.demandError("No changes to write.");
    task({fingerprint:saveData.fingerprint, curve:selected.id, changes, pax_changes});
  };
  el('write').onclick = () => {
    if (!plan || saveData.save !== source.value || !confirm("Write the reviewed demand adjustments to a new copy?")) return;
    const request = {...plan, apply:true, output:outputPath('Demand')};
    el('write').disabled = true;
    plan = null;
    task(request);
  };
  window.demandError = message => {
    el('status').textContent = message;
    el('write').disabled = true;
    plan = null;
  };
  window.demandResult = async (r, context) => {
    if (r.output_save) {
      await refreshFileLists();
      const message = "Copy created. Load it in the game to verify." + ' ' + r.output_save;
      if (sequence === context.sequence) el('status').textContent = message;
      else toast(message);
      return;
    }
    if (sequence !== context.sequence) return;
    if (r.preview) {
      el('changes').innerHTML = '<table><tbody>' + pax.report(r.pax_changes) + r.changes.map(c => {
        const value = n => c.field==='return_s' ? duration(n) : Number(n.toFixed(5)) + '%';
        const i = c.index, x = c.field === 'distance' ? km[i]+' km' : weekdays[Math.floor(i/24)]+' '+clock(i%24);
        return '<tr><td>'+labels[c.field]+'</td><td>'+x+'</td><td>'+value(c.before)+' → '+value(c.after)+'</td></tr>';
      }).join('') + '</tbody></table>';
      el('changes').hidden = el('write').disabled = false;
      el('status').textContent = r.name+' · '+r.curve+' · '+(r.changes.length+r.pax_changes.length);
      plan = {...context.req, preview_hash:r.preview_hash};
    } else if (r.save === source.value && mayDiscard()) {
      saveData = r;
      el('curve').replaceChildren(...r.curves.map(t => new Option(t.name+' · '+t.id+(t.linked?' · MOD':''), t.id)));
      choose();
    }
  };
  el('load').onclick = () => el('file').click();
  el('file').onchange = async () => {
    const file = el('file').files[0];
    if (!file) return;
    el('file').value = '';
    const token = ++sequence;
    try {
      if (file.size > 256000) throw Error("File too large. Select a demand curve TSV.");
      const data = parse(await file.text());
      if (token !== sequence || (hasChanges() && !confirm("Loading another curve will discard these adjustments. Continue?"))) return;
      saveData = selected = null;
      open(data, file.name);
    } catch (e) {
      if (token === sequence) el('status').textContent = e.message;
    }
  };
  el('apply').onclick = () => {
    if (!pending || el('apply').disabled) return;
    history.push(current);
    current = pending;
    el('mode').value = 'scale';
    mode('1');
  };
  el('undo').onclick = () => { if (history.length) {current = history.pop(); preview();} };
  el('reset').onclick = () => { history.length = 0; current = original; el('mode').value = 'scale'; mode('1'); };
  el('export').onclick = () => {
    if (saveData || !hasChanges()) return;
    if ((!pending || !el('apply').disabled) && !confirm("This preview has not been applied. Export only the adjustments already applied?")) return;
    const text = serialize(current);
    if (JSON.stringify(parse(text)) !== JSON.stringify(current)) return window.demandError("Invalid demand value or range. Read the curve again.");
    ttdDownload(text, 'NIMBY-Demand-' + timestamp() + '.tsv', 'text/tab-separated-values;charset=utf-8');
  };
})();
