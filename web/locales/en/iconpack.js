(() => {
  'use strict';
  const el = id => document.getElementById('ic-' + id);
  const limit = 128;
  const items = [];
  let lines = [], deleted = [], bundle, busy = false, supportsTrash = false;
  let current = null, editing = null, replacing = null, dirty = false, listed = false;
  const local = (action, payload={}) => api('/api/icons/local',{
    method:'POST',body:JSON.stringify({...payload,action})
  });
  const status = (text, failed=false) => {
    el('status').textContent = text;
    el('status').classList.toggle('ls-error', failed);
  };
  const undo=[], redo=[];
  let last, restoring=false, timer, journal=Promise.resolve(), epoch=0;
  const ref=()=>current?.mod_id||'new';
  const draftCall=(id,content)=>api('/api/icons/draft',{method:'POST',body:JSON.stringify({ref:id,content})});
  function snapshot(){
    // Canvases are replaced, never mutated. Undo shares unchanged pixel data.
    return {name:el('name').value,author:el('author').value,model:el('model').value,recolor:el('recolor').checked,
      icons:items.map(item=>({...item,badge:item.badge&&{...item.badge}}))};
  }
  function resetHistory(){
    clearTimeout(timer);epoch++;last=snapshot();undo.length=redo.length=0;
    el('state').textContent='';
  }
  function installState(data){
    editing=replacing=null;
    items.splice(0,items.length,...data.icons.map(item=>({...item})));
    el('name').value=data.name;el('author').value=data.author;el('recolor').checked=data.recolor;
    el('model').value=data.model || current?.model || 'line,schedule,station';
  }
  function remember(){
    if(!restoring&&last){
      undo.push(last);
      if(undo.length>20)undo.shift();
      redo.length=0;
    }
    last=snapshot();
    clearTimeout(timer);
    el('state').textContent="Saving draft…";
    const stamp=++epoch;
    timer=setTimeout(()=>{if(epoch===stamp)storeDraft();},450);
  }
  function storeDraft(){
    clearTimeout(timer);
    const id=ref(), stamp=epoch;
    const data=draft();
    data.name=el('name').value;data.author=el('author').value;
    data.icons.forEach((icon,i)=>icon.name=items[i].name);
    journal=journal.catch(()=>{}).then(()=>draftCall(id,data));
    return journal.then(()=>{if(epoch===stamp)el('state').textContent="Draft saved locally";})
      .catch(e=>{if(epoch===stamp)el('state').textContent=e.message;});
  }
  function history(from,to){
    if(!from.length||editing||busy)return;
    to.push(snapshot());restoring=true;
    try{installState(from.pop());render();}finally{restoring=false;}
  }
  function decodeDraft(data){
    if(!data||data.mod_id!==current?.mod_id||data.revision!==current?.revision||
       !Array.isArray(data.icons)||data.icons.length>limit)throw Error("No matching draft for this revision");
    const icons=data.icons.map(icon=>{
      if(icon.original){
        const item=current?.icons.find(x=>x.original===icon.original);
        if(!item)throw Error("Original icon unavailable. Reopen the local pack.");
        return {...icon,badge:item.badge,canvas:originalImages.get(item.original)};
      }
      const buf=Uint8ClampedArray.from(atob(icon.rgba),x=>x.charCodeAt(0));
      if(buf.length!==16384)throw Error("Invalid draft image");
      const c=canvas();c.getContext('2d').putImageData(new ImageData(buf,64,64),0,0);
      return {...icon,canvas:c};
    });
    if(icons.some(x=>!x.canvas))throw Error("Invalid draft image");
    return {...data,icons};
  }
  const originalImages=new Map();
  function controls() {
    el('build').disabled = busy || !items.length || !!editing;
    el('clear').disabled = busy || !items.length;
    el('lines').disabled = busy || !lines.length || items.length >= limit || !!editing;
    el('add').disabled = busy || (!editing && items.length >= limit);
    el('drop').disabled = busy || items.length >= limit;
    el('install').disabled = busy;
    el('new').disabled = el('restore').disabled = el('cancel').disabled = busy;
    el('reload').disabled = busy;
    el('delete').disabled = el('undelete').disabled = busy || !supportsTrash;
    el('service-warning').hidden = !listed || supportsTrash;
    el('delete').hidden = el('workshop').hidden = !current;
    el('materials').hidden = dirty || !!editing;
    el('workshop-dirty').hidden = !dirty && !editing;
    for (const id of ['copy-title','copy-desc','cover-download']) el(id).disabled = busy || dirty || !!editing;
    el('save').hidden = el('edit-hint').hidden = !current;
    el('save').disabled = busy || !items.length || !!editing || (!dirty && !current?.legacy);
    el('build').textContent = current ? "Export pack" : "Build icon pack";
    el('build').className = current ? 'secondary-button' : 'primary-button';
    el('restore').hidden = !current?.can_restore;
    el('cancel').hidden = !editing;
    el('add').textContent = editing ? "Apply badge" : "Add badge";
    el('count').textContent = items.length + ' / ' + limit + ' · ' + items.filter(i=>i.picked).length + " Selected";
    el('undo').disabled=busy||!!editing||!undo.length;
    el('redo').disabled=busy||!!editing||!redo.length;
    for(const id of ['store','resume','all','none','style','swap','sort','rename','reverse'])el(id).disabled=busy||!!editing;
    for (const field of el('studio').querySelectorAll('input, select, #ic-items button')) field.disabled = busy;
  }
  window.iconStudioSelection = selected => { lines = selected; controls(); };
  function invalidate(changed=true) {
    if (changed) {dirty=true;remember();}
    bundle = null;
    el('install').hidden = el('download').hidden = true;
    el('download').removeAttribute('href');
    status('');
    controls();
  }
  function open(show) {
    el('studio').hidden = !show;
    el('open').setAttribute('aria-expanded', String(show));
    if (document.getElementById('view-linestyle')?.classList.contains('active')) window.ToolkitIcons?.mark('linestyle',show?'maker':'');
    if (show && !listed) run(async () => {
      const packs = await refreshPacks();
      const name = new URLSearchParams(location.hash.split('?')[1]).get('edit');
      const matches = packs.filter(p => p.name === name);
      if (matches.length === 1) await loadPack(await local('open',{mod_id:matches[0].mod_id}));
    });
  }
  function mode(image) {
    el('badge').hidden = image;
    el('import').hidden = !image;
    el('text').setAttribute('aria-pressed', String(!image));
    el('image').setAttribute('aria-pressed', String(image));
  }
  function canvas() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    return c;
  }
  function badge(c, text, bg, fg, shape=el('shape').value) {
    const ctx = c.getContext('2d');
    ctx.clearRect(0,0,64,64);
    ctx.fillStyle = bg;
    ctx.beginPath();
    if (shape === 'circle') ctx.arc(32,32,31,0,2*Math.PI);
    if (shape === 'round') ctx.roundRect(1,1,62,62,12);
    if (shape === 'pill') ctx.roundRect(0,11,64,42,21);
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const width = shape === 'plain' ? 62 : 53;
    const height = shape === 'pill' ? 30 : 44;
    for (let size=54; size>=9; size--) {
      ctx.font = 'bold ' + size + 'px "Segoe UI", "Microsoft YaHei", sans-serif';
      const m = ctx.measureText(text);
      if (size === 9 || (m.width <= width && m.actualBoundingBoxAscent + m.actualBoundingBoxDescent <= height)) {
        ctx.fillText(text,32,32+(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2,width);
        break;
      }
    }
    return c;
  }
  function draw() {
    badge(el('canvas'), el('label').value.trim(), el('bg').value, el('fg').value);
  }
  const recipe = (text,bg,fg) => ({text,bg,fg,shape:el('shape').value});
  function editBadge(item) {
    if (editing && editing !== item && !confirm("Discard unapplied badge changes?")) return;
    editing = item;
    mode(false);
    const style = item.badge;
    if (style) {
      el('label').value = style.text;
      el('shape').value = style.shape;
      el('bg').value = style.bg;
      el('fg').value = style.fg;
    } else {
      el('label').value = Array.from(item.name).slice(0,4).join('');
    }
    draw();
    render(false);
    el('label').focus();
  }
  function contrast(hex) {
    const [r,g,b] = hex.slice(1).match(/../g).map(x => {
      const n = parseInt(x,16)/255;
      return n <= .04045 ? n/12.92 : ((n+.055)/1.055)**2.4;
    });
    return .2126*r + .7152*g + .0722*b > .18 ? '#10191e' : '#ffffff';
  }
  function add(c, name, badge=null) {
    const stem = name.replace(/[\x00-\x1f\\/:*?"<>|#;=\[\]]/g,'_').trim().replace(/\.+$/,'').slice(0,40) || 'Icon';
    const used = new Set(items.map(i=>i.name.toLowerCase()));
    let suffix = 2, unique = stem;
    while (used.has(unique.toLowerCase())) unique = stem + '_' + suffix++;
    items.push({canvas:c, name:unique, badge});
  }
  function render(changed=true) {
    invalidate(changed);
    el('items').replaceChildren();
    if (!items.length) el('items').textContent = "Add badges or images to preview and rename them here.";
    for (const item of items) {
      const row = document.createElement('div');
      row.classList.toggle('ic-editing', editing === item);
      const input = document.createElement('input');
      input.maxLength = 48;
      input.value = item.name;
      input.setAttribute('aria-label',"Icon name");
      input.oninput = () => {item.name = input.value; invalidate();};
      const remove = document.createElement('button');
      remove.dataset.icon = 'close';
      remove.title = "Unassign";
      remove.setAttribute('aria-label',remove.title + ' ' + item.name);
      remove.onclick = () => {
        if (item === editing) editing = null;
        items.splice(items.indexOf(item),1);
        render();
      };
      const actions = document.createElement('div');
      actions.className = 'ic-buttons';
      const replace = document.createElement('button');
      replace.dataset.icon = 'photo';
      replace.textContent = "Replace";
      replace.onclick = () => { replacing = item; el('replacement').click(); };
      const revise = document.createElement('button');
      revise.dataset.icon = 'maker';
      revise.textContent = item.badge ? "Edit badge" : "Make badge";
      revise.onclick = () => editBadge(item);
      actions.append(replace,revise);
      const pick=document.createElement('input');
      pick.type='checkbox';pick.checked=!!item.picked;
      pick.setAttribute('aria-label',"Select icon "+item.name);
      pick.onchange=()=>{item.picked=pick.checked;controls();};
      const sample=document.createElement('button');
      sample.dataset.icon='copy';
      sample.textContent="Sample";sample.title="Copy badge style";sample.hidden=!item.badge;
      sample.onclick=()=>{
        if(!item.badge)return;
        mode(false);
        for(const k of ['shape','bg','fg'])el(k).value=item.badge[k];
        draw();
      };
      actions.append(sample);
      row.append(pick,item.canvas,input,actions,remove);
      el('items').append(row);
    }
    window.ToolkitIcons?.mount(el('items'));
    controls();
  }
  async function run(fn) {
    if (busy) return;
    busy = true;
    controls();
    try { await fn(); }
    catch (error) { status(error.message,true); }
    finally { busy = false; controls(); }
  }
  function importFiles(list, target=null) {
    const files = Array.from(list);
    if (!files.length) return;
    if (!target && files.length + items.length > limit) return status("Each pack supports 1 to 128 icons.",true);
    return run(async () => {
      const failed = [];
      status("Processing images…");
      for (const file of files) {
        let image;
        try {
          if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 8*1024*1024) throw Error();
          image = await createImageBitmap(file);
          const c = canvas(), ctx = c.getContext('2d');
          const scale = 64 / Math.max(image.width,image.height);
          const w = Math.max(1, Math.round(image.width*scale)), h = Math.max(1, Math.round(image.height*scale));
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(image, Math.floor((64-w)/2), Math.floor((64-h)/2), w, h);
          if (!ctx.getImageData(0,0,64,64).data.some((v,i)=>i%4===3 && v)) throw Error();
          if (target) {
            target.canvas = c;
            delete target.original;
            delete target.badge;
            if (target === editing) editing = null;
          } else add(c,file.name.replace(/\.[^.]+$/,''));
        } catch { failed.push(file.name); }
        finally { image?.close(); }
      }
      if (failed.length !== files.length) render();
      if (failed.length) status("Skipped invalid, transparent or oversized images" + ' · ' + failed.join(', '),true);
    });
  }
  el('store').onclick=()=>run(storeDraft);
  el('resume').onclick=()=>run(async()=>{
    if(dirty&&!confirm("Replace current edits with the draft?"))return;
    const {content}=await draftCall(ref());
    const data=decodeDraft(content);
    installState(data);render();
  });
  el('undo').onclick=()=>history(undo,redo);
  el('redo').onclick=()=>history(redo,undo);
  for(const [id,value] of [['all',true],['none',false]])el(id).onclick=()=>{
    for(const item of items)item.picked=value;
    render(false);
  };
  el('sort').onclick=()=>{items.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));render();};
  el('reverse').onclick=()=>{items.reverse();render();};
  function bulk(fn){
    if(!items.some(i=>i.picked))return status("Select icons first",true);
    try{
      let n=0;
      const next=items.map(item=>item.picked?fn({...item},n++):item);
      const names=next.map(item=>item.name.trim().normalize('NFC').toLowerCase());
      if(new Set(names).size!==names.length||names.some(name=>!name||name.length>48))throw Error("Check name lengths and duplicates");
      items.splice(0,items.length,...next);render();
    }catch(e){status(e.message,true);}
  }
  el('rename').onclick=()=>{
    const first=el('first').valueAsNumber;
    if(!Number.isInteger(first)||first<0||first>99999)return status("Invalid starting number",true);
    bulk((item,n)=>({...item,name:(el('prefix').value||'Line ')+(first+n)}));
  };
  function styled(item,style){
    const c=badge(canvas(),style.text,style.bg,style.fg,style.shape);
    delete item.original;
    return {...item,badge:style,canvas:c};
  }
  el('style').onclick=()=>bulk(item=>{
    if(!item.badge)throw Error("Styles can only be applied to badges");
    return styled(item,recipe(item.badge.text,el('bg').value,el('fg').value));
  });
  el('swap').onclick=()=>{
    const old=el('old').value.toLowerCase(),color=el('new-color').value;
    const rgb=hex=>hex.slice(1).match(/../g).map(x=>parseInt(x,16));
    const a=rgb(old),b=rgb(color);
    bulk(item=>{
      if(item.badge){
        const style={...item.badge};
        if(!['bg','fg'].some(k=>style[k].toLowerCase()===old))return item;
        for(const k of ['bg','fg'])if(style[k].toLowerCase()===old)style[k]=color;
        return styled(item,style);
      }
      const pixels=item.canvas.getContext('2d').getImageData(0,0,64,64), data=pixels.data;
      let changed=false;
      for(let i=0;i<data.length;i+=4){
        if(!data[i+3]||a.some((v,j)=>v!==data[i+j]))continue;
        data.set(b,i);changed=true;
      }
      if(changed){
        item.canvas=canvas();item.canvas.getContext('2d').putImageData(pixels,0,0);
        delete item.original;
      }
      return item;
    });
  };
  el('open').onclick = () => open(el('studio').hidden);
  el('close').onclick = () => open(false);
  el('image').onclick = () => { if (!editing) mode(true); else el('label').focus(); };
  el('cancel').onclick = () => {editing=null; render(false);};
  el('text').onclick = () => mode(false);
  for (const id of ['label','shape','bg','fg']) el(id).oninput = draw;
  for (const id of ['name','author','recolor','model']) el(id).oninput = () => invalidate();
  el('add').onclick = () => {
    const text = el('label').value.trim();
    if (!text) return status("Enter badge text.",true);
    const style = recipe(text,el('bg').value,el('fg').value);
    const image = badge(canvas(),text,style.bg,style.fg);
    if (editing) {
      editing.canvas = image;
      editing.badge = style;
      delete editing.original;
      editing = null;
    } else add(image,text,style);
    render();
  };
  el('lines').onclick = () => {
    if (lines.length + items.length > limit) return status("Each pack supports 1 to 128 icons.",true);
    for (const row of lines) {
      const code = (row.code || row.name).trim();
      const text = Array.from(code.split(/[- /]+/).filter(Boolean).pop() || code).slice(0,5).join('');
      const color = el('shape').value==='plain' ? row.color : contrast(row.color);
      add(badge(canvas(),text,row.color,color),code,recipe(text,row.color,color));
    }
    render();
  };
  el('clear').onclick = () => {
    if (confirm("Remove all icons from this pack?")) { items.length = 0; editing=null; render(); }
  };
  el('drop').onclick = () => el('file').click();
  el('file').onchange = () => {importFiles(el('file').files); el('file').value = '';};
  el('replacement').onchange = () => {
    if (items.includes(replacing)) importFiles(el('replacement').files,replacing);
    replacing = null;
    el('replacement').value = '';
  };
  el('drop').ondragover = e => {e.preventDefault(); el('drop').classList.add('ic-over');};
  el('drop').ondragleave = () => el('drop').classList.remove('ic-over');
  el('drop').ondrop = e => {
    e.preventDefault();
    el('drop').classList.remove('ic-over');
    importFiles(e.dataTransfer.files);
  };
  function draft() {
    const name = el('name').value.trim() || el('name').placeholder;
    const icons = items.map(item => {
      if (item.original) return {name:item.name.trim(),original:item.original};
      const bytes = item.canvas.getContext('2d').getImageData(0,0,64,64).data;
      return {name:item.name.trim(), badge:item.badge, rgba:btoa(String.fromCharCode(...bytes))};
    });
    return {name,author:el('author').value.trim(),model:el('model').value,recolor:el('recolor').checked,icons,
      mod_id:current?.mod_id,revision:current?.revision};
  }
  function workshop(pack) {
    el('title').value = pack.name;
    el('description').value = [
      pack.name + ' · NIMBY Rails 1.20+',
      (pack.model === 'pax_category' ? "Passenger category icons" : pack.model?.includes('pax_category') ? "Line, schedule, station and passenger category icons" : "Line, schedule and station icons") + ' × ' + pack.count,
      pack.recolor ? "Supports in-game recoloring" : "Original icon colors",
      "Author" + ' · ' + pack.author
    ].join('\n');
    const ctx = el('cover').getContext('2d', {alpha:false});
    ctx.fillStyle = '#101d2b';
    ctx.fillRect(0,0,512,512);
    ctx.fillStyle = '#60e3cb';
    ctx.font = 'bold 18px "Segoe UI", sans-serif';
    ctx.fillText('NIMBY RAILS    /    ICONS',32,48);
    ctx.textAlign = 'right';
    ctx.fillText('× ' + pack.count,480,48);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f2f6ff';
    ctx.font = 'bold 40px "Segoe UI", "Microsoft YaHei", sans-serif';
    const title = Array.from(pack.name);
    if (ctx.measureText(pack.name).width > 520) {
      const cut = Math.ceil(title.length/2);
      ctx.font = 'bold 27px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.fillText(title.slice(0,cut).join(''),32,83,448);
      ctx.fillText(title.slice(cut).join(''),32,115,448);
    } else ctx.fillText(pack.name,32,103,448);
    const sample = items.slice(0,9);
    const cols = Math.ceil(Math.sqrt(sample.length)), rows = Math.ceil(sample.length/cols);
    const tile = Math.min(328, Math.floor(348/Math.max(rows,cols)));
    for (let i=0; i<sample.length; i++) {
      const row = Math.floor(i/cols), n = Math.min(cols,sample.length-row*cols);
      const x = 256 + (i%cols - n/2)*tile, y = 306 + (row - rows/2)*tile;
      ctx.fillStyle = '#2a4358';
      ctx.beginPath();
      ctx.roundRect(x+5,y+5,tile-10,tile-10,18);
      ctx.fill();
      ctx.drawImage(sample[i].canvas,x+tile*.15,y+tile*.15,tile*.7,tile*.7);
    }
  }
  el('cover-download').onclick = () => {
    const link = document.createElement('a');
    link.download = current.name.replace(/[\\/:*?"<>|]/g,'_') + ' - Workshop.jpg';
    link.href = el('cover').toDataURL('image/jpeg',.93);
    if (!link.href.startsWith('data:image/jpeg;') || link.href.length > 1_330_000)
      return status("Could not generate a cover. Choose a different JPG image.",true);
    link.click();
  };
  function copyField(id) {
    return async () => {
      try { await navigator.clipboard.writeText(el(id).value); toast("Copied"); }
      catch { el(id).select(); toast("Copy the selected text manually"); }
    };
  }
  el('copy-title').onclick = copyField('title');
  el('copy-desc').onclick = copyField('description');
  async function refreshPacks() {
    const {packs,deleted:trash} = await local('list');
    // A running desktop backend can predate the web assets on disk.
    // An empty trash array is supported. A missing field means the old API.
    supportsTrash = Array.isArray(trash);
    deleted = supportsTrash ? trash : [];
    el('trash').hidden = !deleted.length;
    el('deleted').replaceChildren(...deleted.map((p,i) => new Option(
      [p.name,p.author,new Date(p.deleted_ms).toLocaleString()].join(' · '),String(i))));
    const entries = [new Option("New pack",'')];
    for (const pack of packs) {
      const duplicate = packs.filter(other=>other.name===pack.name).length > 1;
      const suffix = duplicate ? ' · ' + pack.author + ' · ' + pack.count : '';
      entries.push(new Option(pack.name + suffix,pack.mod_id));
    }
    el('local').replaceChildren(...entries);
    el('local').value = current?.mod_id || '';
    listed = true;
    return packs;
  }
  async function loadPack(pack) {
    const loaded = await Promise.all((pack?.icons || []).map(async icon => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + icon.png;
      await image.decode();
      const c = canvas();
      c.getContext('2d').drawImage(image,0,0,64,64);
      return {name:icon.name,original:icon.original,canvas:c,badge:icon.badge};
    }));
    let order=[];
    if(pack){
      const result=await api('/api/workspace/state',{method:'POST',body:JSON.stringify({key:'icon-order:'+pack.revision})}).catch(()=>null);
      order=result?.value?.order||[];
    }
    if(Array.isArray(order)&&order.length)loaded.sort((a,b)=>order.indexOf(a.name)-order.indexOf(b.name));
    originalImages.clear();for(const i of loaded)originalImages.set(i.original,i.canvas);
    items.splice(0,items.length,...loaded);
    current = pack;
    editing = replacing = null;
    dirty = false;
    el('name').value = pack?.name || '';
    el('author').value = pack?.author || '';
    el('recolor').checked = !!pack?.recolor;
    el('model').value = pack?.model || 'line,schedule,station';
    el('local').value = pack?.mod_id || '';
    if (pack) workshop(pack);
    else el('workshop').open = false;
    resetHistory();
    render(false);
  }
  function switchPack(id) {
    el('local').value = current?.mod_id || '';
    if ((dirty || editing) && !confirm("Discard unsaved pack changes?")) return;
    run(async () => {
      if(dirty)await storeDraft();
      await refreshPacks();
      await loadPack(id ? await local('open',{mod_id:id}) : null);
    });
  }
  el('local').onchange = () => switchPack(el('local').value);
  el('new').onclick = () => switchPack('');
  el('reload').onclick = () => switchPack(current?.mod_id || '');
  async function rememberOrder(pack){
    const order=items.map(i=>i.name.trim());
    await api('/api/workspace/state',{method:'POST',body:JSON.stringify({key:'icon-order:'+pack.revision,patch:{order}})})
      .catch(e=>toast(e.message,true));
  }
  async function saved(result, message) {
    await loadPack(result);
    const packs = await refreshPacks();
    status(message + ' · ' + result.name);
    window.lineStylePackChanged?.(result,packs);
  }
  el('delete').onclick = () => run(async () => {
    if (!current || !supportsTrash) return;
    const usage = window.lineStylePackUsage?.(current.mod_id);
    const message = ["Delete local icon pack?" + ' ' + current.name,
      "The pack will move out of the game’s mods folder. You can restore it from Deleted packs. Saves will stay unchanged, but icons from this pack may disappear."];
    const describe = names => names.length + (names.length ? ' · ' + names.slice(0,8).join(' / ') +
      (names.length > 8 ? ' …' : '') : '');
    if (usage) {
      message.push("Lines using this pack in the current save" + ' · ' + describe(usage.saved));
      if (usage.pending.length) message.push("Pending assignments to be removed" + ' · ' + describe(usage.pending));
      message.push("Only the loaded lines and linked depots were checked. Other saves were not checked.");
    } else message.push("No lines loaded. References could not be checked.");
    if (dirty || editing) message.push("Unsaved changes will be lost.");
    if (!confirm(message.join('\n\n'))) return;
    const removed = await local('delete',{mod_id:current.mod_id,revision:current.revision,confirm_delete:true});
    await loadPack(null);
    const packs = await refreshPacks();
    window.lineStylePackChanged?.(removed,packs);
    status("Pack moved to Deleted packs. Reload mods in the game." + ' · ' + removed.name);
  });
  el('undelete').onclick = () => run(async () => {
    const pack = deleted[el('deleted').value];
    if (!pack) return;
    if ((dirty || editing) && !confirm("Discard unsaved pack changes?")) return;
    await saved(await local('undelete',pack),"Pack restored to its original folder. Reload the mod in the game.");
  });
  el('save').onclick = () => run(async () => {
    if (!current) return;
    const payload = draft();
    const removed = current.icons.filter(icon => !payload.icons.some(i=>i.name===icon.name));
    const narrower = current.model.split(',').some(k=>!payload.model.split(',').includes(k));
    const warning = narrower ? '\n' + "Removing an icon use may break icon references in existing saves." : '';
    const missing = removed.length ? '\n' + "These files were removed or renamed. Older saves may no longer find their icons." +
      '\n' + removed.map(i=>i.name).join(', ') : '';
    if (!confirm("Save to the original pack and back up the current version?" + '\n' + current.name + warning + missing)) return;
    payload.confirm_remove = narrower || !!removed.length;
    const result=await local('save',payload);
    await rememberOrder(result);
    await saved(result,"Local pack saved. Reload the mod in the game.");
  });
  el('restore').onclick = () => run(async () => {
    if (!current || !confirm("Restore the last backup? The installed version will be backed up. Unsaved changes will be lost.")) return;
    await saved(await local('restore',{mod_id:current.mod_id,revision:current.revision}),"Previous backup restored.");
  });
  el('build').onclick = () => run(async () => {
    invalidate(false);
    const payload = draft();
    bundle = current ? await local('export',payload) :
      await api('/api/icons/generate',{method:'POST',body:JSON.stringify(payload)});
    el('download').href = bundle.download_url;
    el('download').download = bundle.meta.name.replace(/[\\/:*?"<>|]/g,'_') + '.zip';
    el('download').hidden = false;
    el('install').hidden = !!current;
    status("Icon pack ready" + ' · ' + bundle.meta.group);
  });
  el('install').onclick = () => run(async () => {
    if (!bundle || !confirm("Install in the local mods folder? Existing files are preserved. Enable the pack in the game." + '\n' + bundle.meta.name)) return;
    const installed = bundle.meta;
    await api('/api/workspace/install-mod',{method:'POST',body:JSON.stringify({package:bundle.package})});
    const download = el('download').href;
    const pack=await local('open',{mod_id:installed.mod_id});
    await rememberOrder(pack);
    await loadPack(pack);
    const packs = await refreshPacks();
    window.lineStylePackChanged?.(current,packs);
    el('download').href = download;
    el('download').hidden = false;
    el('install').hidden = true;
    status("Installed. Enable the pack in the game and save a new copy." + ' ' + installed.name);
  });
  draw();
  resetHistory();
  render(false);
  if (new URLSearchParams(location.hash.split('?')[1]).get('studio') === '1') open(true);
})();
