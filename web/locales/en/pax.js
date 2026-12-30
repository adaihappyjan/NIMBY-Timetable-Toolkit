/* Global passenger slots and routing profiles, with per-origin relative weights. */
(() => {
  'use strict';
  const root = document.getElementById('dc-pax');
  const el = id => root.querySelector('#px-' + id);
  const esc = escapeHtml;
  const labels = {
    name:"Category name", profile:"Routing profile", icon:"Category icon", weights:"Category weights",
    path_name:"Plan name", bias:"Price sensitivity (s / $)", delay:"Transfer penalty (s)",
    fare_km:"Fare cap per km($)", fare_allowance:"Extra fare allowance($)",
    speed:"Minimum speed(km/h)", slow_s:"Slow train allowance (s)"
  };
  const limits = {bias:240, delay:600, fare_km:4, fare_allowance:20, speed:200, slow_s:3600};
  const decimal = new Set(['bias','fare_km','fare_allowance']);
  const def = [100, ...Array(19).fill(0)];
  const clean = n => Number(Number(n).toPrecision(7));
  const share = (n,total) => total ? +(100*n/total).toFixed(2)+'%' : '—';
  let base, rows, paths, weights, originalWeights, icons, changed;
  const category = i => "Category " + (i+1);
  const profile = i => "Profile " + (i+1);
  const active = name => name ? ' · ' + name : '';
  const title = i => profile(i) + active(paths[i].path_name);
  const iconName = key => !key ? "Default icon" : key === 'builtin' ? "Built-in icon" :
    icons.has(key) ? icons.get(key).pack + ' / ' + icons.get(key).name : "Keep existing reference" + ' · ' + key;
  const option = (key, name) => '<option value="'+esc(key)+'">'+esc(name)+'</option>';

  function reset(data, curve, invalidate, warning) {
    changed = invalidate;
    base = data;
    root.hidden = !data && !warning;
    root.replaceChildren();
    if (!data) { root.textContent = warning || ''; return; }
    rows = data.categories.map(x=>({...x}));
    paths = data.paths.map(x=>({...x}));
    icons = new Map(data.icons.map(x=>[x.key,x]));
    originalWeights = data.weights[curve.id] || def;
    weights = originalWeights.slice();
    root.innerHTML = "<div class=\"ws-tools\"><b id=\"px-overview\"></b><button id=\"px-reset\" disabled>Reset passenger settings</button></div>" +
      "<p>Categories and routing profiles apply network-wide. Weights are relative to the total for this origin curve. Click a category to edit its name, icon and profile.</p>" +
      '<div class="px-grid">' + rows.map((row,i)=>
        '<div class="px-cell"><button type="button" data-slot="'+i+'"></button>' +
        '<input type="number" min="0" max="100" step="1" data-weight="'+i+'" aria-label="'+category(i)+' · '+labels.weights+'" value="'+weights[i]+'">' +
        '<small></small><i></i></div>').join('') + '</div>' +
      '<div class="ws-fields"><label><span id="px-head"></span><input id="px-name" maxlength="128"></label>' +
      '<label>'+labels.icon+'<select id="px-icon"></select></label>' +
      '<label>'+labels.profile+'<select id="px-profile"></select></label></div>' +
      '<div id="px-note" role="status"></div>' +
      "<details id=\"px-path\"><summary>Edit network-wide routing profiles</summary><p>Changes affect all categories using this profile. Higher sensitivity favors lower fares. Set the fare cap per km or minimum speed to zero to disable that limit.</p>" +
      "<div class=\"ws-fields\"><label>Select profile<select id=\"px-pick\"></select></label>" +
      '<label>'+labels.path_name+'<input id="px-path_name" maxlength="128"></label>' +
      Object.entries(limits).map(([k,max])=>'<label>'+labels[k]+'<input type="number" id="px-'+k+'" min="0" max="'+max+'" step="'+(decimal.has(k)?'any':'1')+'"></label>').join('') +
      '</div><p id="px-info"></p></details>';
    let slot = 0, path = rows[0].profile;
    const cells = [...root.querySelectorAll('.px-cell')];
    const choices = () => paths.map((_,i)=>option(i,title(i))).join('');
    function update() {
      const total = weights.reduce((a,n)=>a+n,0);
      const valid = weights.every(v=>Number.isInteger(v)&&v>=0&&v<=100);
      const used = new Set();
      cells.forEach((cell,i) => {
        const row=rows[i], b=cell.querySelector('button'), icon=icons.get(row.icon);
        if (weights[i]>0) used.add(row.profile);
        b.textContent = (i+1) + ' ' + (row.name || '—');
        b.setAttribute('aria-label',category(i)+active(row.name));
        b.setAttribute('aria-pressed', String(i===slot));
        b.title = [category(i),row.name,title(row.profile),iconName(row.icon)].join(' · ');
        if (icon?.png) {
          const img = new Image(20,20);
          img.src = 'data:image/png;base64,'+icon.png;
          img.alt = '';
          b.prepend(img);
        }
        cell.querySelector('small').textContent = valid ? share(weights[i],total) : '—';
        cell.querySelector('i').style.width = valid && total ? (100*weights[i]/total)+'%' : '0';
      });
      el('overview').textContent = curve.name + ' · ' + "Active categories " + weights.filter(v=>v>0).length +
        '/20 · ' + "Profiles in use " + used.size + '/4 · ' + "Total weight " + (valid ? total : '—');
      const warnings = [];
      if (!valid || !total) warnings.push("Use integer weights from 0 to 100. At least one must be positive.");
      const missing = rows.filter(r=>r.icon && r.icon!=='builtin' && !icons.has(r.icon));
      if (missing.length) warnings.push("Local icon unavailable. Keeping the original reference"+' × '+missing.length);
      if (!icons.size) warnings.push("No mod icons available. Choose passenger categories in the icon pack editor, enable the pack in game and save a copy.");
      const invalid = paths.findIndex(row=>Object.entries(limits).some(([k,max])=>
        !Number.isFinite(row[k]) || row[k]<0 || row[k]>max || (!decimal.has(k)&&!Number.isInteger(row[k])) ||
        (k==='speed' && row[k]>0 && row[k]<5)));
      if (invalid>=0) warnings.push(profile(invalid)+' · '+"Check the settings. Minimum speed must be zero or 5 to 200.");
      el('note').textContent = warnings.join(' · ');
      const p=paths[path];
      el('info').textContent = "Linked categories " + (rows.map((row,i)=>row.profile===path?category(i)+active(row.name):'').filter(Boolean).join(' / ') || '—') +
        ' · ' + "Price sensitivity " + (Number.isFinite(p.bias)?Math.round(p.bias/2.4)+'%':'—') +
        ' · ' + "Example fare cap " + (p.fare_km>0 && Number.isFinite(p.fare_allowance)?'10 km → $'+(10*p.fare_km+p.fare_allowance).toFixed(2):'—') +
        ' · ' + "Slow train allowance " + (p.speed>0 && Number.isFinite(p.slow_s)?clean(p.slow_s/60)+' min':'—');
      el('reset').disabled=!changes().length;
      return valid && total>0 && invalid<0;
    }
    function selectPath(i) {
      path=i;
      el('pick').innerHTML=choices();
      el('pick').value=String(i);
      el('path_name').value=paths[i].path_name;
      for (const k in limits) el(k).value=Number.isFinite(paths[i][k]) ? clean(paths[i][k]) : '';
      update();
    }
    function selectSlot(i) {
      slot=i;
      const row=rows[i];
      el('head').textContent=category(i)+' · '+labels.name;
      el('name').value=row.name;
      el('profile').innerHTML=choices();
      el('profile').value=String(row.profile);
      const keys=new Set(['','builtin',...icons.keys(),base.categories[i].icon]);
      el('icon').innerHTML=Array.from(keys,k=>option(k,iconName(k))).join('');
      el('icon').value=row.icon;
      selectPath(row.profile);
    }
    function dirty(){update();changed();}
    cells.forEach((cell,i)=>{
      cell.querySelector('button').onclick=()=>selectSlot(i);
      const input=cell.querySelector('input');
      input.oninput=()=>{weights[i]=input.valueAsNumber;dirty();};
    });
    el('name').oninput=()=>{rows[slot].name=el('name').value;dirty();};
    el('icon').onchange=()=>{rows[slot].icon=el('icon').value;dirty();};
    el('profile').onchange=()=>{rows[slot].profile=+el('profile').value;selectPath(rows[slot].profile);changed();};
    el('pick').onchange=()=>selectPath(+el('pick').value);
    el('path_name').oninput=()=>{
      paths[path].path_name=el('path_name').value;
      for (const id of ['profile','pick']) el(id).options[path].textContent=title(path);
      dirty();
    };
    for (const k in limits) el(k).oninput=()=>{paths[path][k]=el(k).valueAsNumber;dirty();};
    el('reset').onclick=()=>{reset(data, curve, invalidate);changed();};
    selectSlot(0);
    isValid=update;
  }
  let isValid;
  function changes(validate=false) {
    if (!base) return [];
    if (validate && !isValid()) throw Error(el('note').textContent);
    const list=[];
    for (const [name,items] of [['categories',rows],['paths',paths]]) {
      items.forEach((item,i)=>Object.entries(item).forEach(([k,v])=>{
        const old=base[name][i][k];
        if (decimal.has(k)?Math.fround(v)!==Math.fround(old):v!==old) list.push([k,i,v]);
      }));
    }
    if (weights.some((w,i)=>w!==originalWeights[i])) list.push(['weights',0,weights.slice()]);
    return list;
  }
  function report(items) {
    const tr=(a,b,c,d)=>'<tr><td>'+esc(a)+'</td><td>'+esc(b)+'</td><td>'+esc(c)+' → '+esc(d)+'</td></tr>';
    return items.map(({field:k,index:i,before,after})=>{
      if(k==='weights') {
        const format=(arr,n)=>arr[n]+' ('+share(arr[n],arr.reduce((a,b)=>a+b,0))+')';
        return before.map((v,j)=>format(before,j)===format(after,j)?'':tr(labels[k],category(j)+active(rows[j].name),format(before,j),format(after,j))).join('');
      }
      const format=v=>k==='icon'?iconName(v):k==='profile'?profile(v):decimal.has(k)?clean(v):v===''?'—':v;
      return tr(labels[k],k in rows[0]?category(i):profile(i),format(before),format(after));
    }).join('');
  }
  window.paxEditor={reset,changes,report};
})();
