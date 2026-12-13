(() => {
  'use strict';
  const el = name => document.getElementById('tt-' + name);
  const source = $('#save-select');
  const format = 'nimby-tags-v1';
  let data, preview, revision = 0, fileRead = 0, imported = [];
  const status = (message, error = false) => {
    el('status').classList.toggle('ls-error', error);
    el('status').textContent = message;
  };
  function invalidate() {
    ++revision;
    preview = null;
    el('write').disabled = true;
    el('changes').replaceChildren();
    status('');
  }
  function clearFile() {
    ++fileRead;
    imported = [];
    el('file').value = '';
    el('filename').textContent = '';
    el('clear').hidden = true;
    invalidate();
  }
  function reset() {
    clearFile();
    data = null;
    el('content').hidden = el('export').disabled = true;
    el('search').value = el('editor').value = '';
    status('存档已切换，请重新读取');
  }
  function draw() {
    const q = el('search').value.trim().toLowerCase();
    const rows = data.tags.filter(t => (!t.builtin || el('builtins').checked)
      && t.path.join(' › ').toLowerCase().includes(q));
    el('tree').innerHTML = rows.map(t => '<div>' + escapeHtml(t.path.join(' › ')) +
      '<small>' + (t.builtin ? '内置 ' : '') + escapeHtml(t.id) + '</small></div>').join('') ||
      '<p>没有匹配的标签。</p>';
  }
  function read() {
    if (!source.value) return status('请先选择存档', true);
    if (state.taskActive) return toast('已有后台任务，请等待完成或先取消。', true);
    invalidate();
    status('正在核对标签与父子索引…');
    startTask('workspace', {operation:'tag-tree', save:source.value}, {tagTree:true, revision});
  }
  source.addEventListener('change', reset);
  el('open').onclick = () => {
    el('panel').hidden = !el('panel').hidden;
    el('open').setAttribute('aria-expanded', String(!el('panel').hidden));
    if (!el('panel').hidden && !data) read();
  };
  el('read').onclick = read;
  el('search').oninput = el('builtins').onchange = draw;
  el('parent').onchange = el('editor').oninput = invalidate;
  el('clear').onclick = clearFile;
  el('export').onclick = () => {
    const paths = data.tags.filter(t => !t.builtin).map(t => t.path);
    ttdDownload(JSON.stringify({format, paths}, null, 2) + '\n', 'NIMBY-Tags-' + timestamp() + '.json', 'application/json');
  };
  el('import').onclick = () => el('file').click();
  el('file').onchange = async () => {
    const file = el('file').files[0];
    if (!file) return;
    clearFile();
    const current = fileRead;
    try {
      if (file.size > 4000000) throw Error();
      const json = JSON.parse(await file.text());
      if (current !== fileRead) return;
      if (json?.format !== format || !Array.isArray(json.paths) || !json.paths.length ||
          json.paths.length > 4096 || !json.paths.every(path => Array.isArray(path) && path.length &&
          path.length <= 16 && path.every(s => typeof s === 'string' && s.trim() && s.replace(/^\t+/, '') === s.trim()))) throw Error();
      invalidate();
      imported = json.paths;
      el('filename').textContent = file.name + ' · ' + imported.length;
      el('clear').hidden = false;
    } catch {
      if (current === fileRead) status('标签模板无效，请选择工具箱导出的 JSON 文件。', true);
    }
  };
  el('preview').onclick = () => {
    invalidate();
    if (!data || data.save !== source.value) return reset();
    const prefix = data.tags.find(t => t.id === el('parent').value)?.path || [];
    const manual = el('editor').value.split(/\r?\n/).filter(s => s.trim()).map(s => s.split('>').map(v => v.trim()));
    const paths = [...imported, ...manual].map(p => [...prefix, ...p]);
    if (!paths.length) return status('请填写标签路径或导入模板。', true);
    if (new Blob([JSON.stringify(paths)]).size > 990000) return status('请求过大', true);
    const request = {operation:'tag-tree', save:source.value, fingerprint:data.fingerprint, paths};
    startTask('workspace', request, {tagTree:true, revision, request});
  };
  el('write').onclick = () => {
    if (!preview || preview.save !== source.value) return;
    if (!confirm('确认将预览中的新标签写入存档副本？')) return;
    const request = {...preview, apply:true, output:outputPath('Tags')};
    invalidate();
    startTask('workspace', request, {tagTree:true, revision});
  };
  window.tagTreeError = message => { invalidate(); status(message, true); };
  window.tagTreeResult = async (result, context) => {
    if (result.output_save) {
      await refreshFileLists();
      if (revision !== context.revision) return toast('新存档已创建，保留当前编辑内容 · ' + result.output_save);
      status('已生成副本。请选择副本读取线路并分配标签，再到游戏中加载检查。' + ' ' + result.output_save);
      return;
    }
    if (revision !== context.revision) return;
    if (result.preview) {
      el('changes').innerHTML = result.additions.map(t => '<div>＋ ' + escapeHtml(t.path.join(' › ')) + '</div>').join('');
      status('新增 ' + result.additions.length + ' · 复用 ' + result.reused + ' · 合计 ' + result.total);
      if (result.additions.length) {
        preview = {...context.request, preview_hash:result.preview_hash};
        el('write').disabled = false;
      }
      return;
    }
    if (result.save !== source.value) return;
    data = result;
    data.tags.sort((a,b) => a.path.join('\0').localeCompare(b.path.join('\0'), 'zh-Hans-CN'));
    const custom = data.tags.filter(t => !t.builtin);
    el('count').textContent = '自定义 ' + custom.length + ' · 内置 ' + (data.tags.length - custom.length);
    el('export').disabled = !custom.length;
    const previous = el('parent').value;
    el('parent').replaceChildren(new Option('顶层', ''), ...custom.map(t => new Option(t.path.join(' › '), t.id)));
    if (custom.some(t => t.id === previous)) el('parent').value = previous;
    el('content').hidden = false;
    el('preview').disabled=!!data.readonly;
    status(data.readonly?'标签属性暂不支持写入，可查看和导出':'');
    draw();
  };
})();
