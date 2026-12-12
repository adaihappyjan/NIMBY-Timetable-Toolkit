/* Language changes reload presentation assets, never rewrite player data. */
(() => {
  const language = document.documentElement.lang === 'zh-CN' ? 'zh-CN' : 'en';
  window.NimbyLocale = {language};
  document.addEventListener('DOMContentLoaded', () => {
    const select = document.getElementById('language-select');
    if (!select) return;
    const preference = select.dataset?.preference || language;
    select.value = preference;
    select.addEventListener('change', async () => {
      const next = select.value;
      select.value = preference;
      if (next === preference || select.disabled) return;
      const zh = language === 'zh-CN';
      const dock = document.getElementById('task-dock');
      if ((typeof state !== 'undefined' && (state.taskActive || state.updating || state.cleanupBusy)) || (dock && !dock.hidden)) {
        alert(zh ? '请等待当前任务完成后再切换语言。' : 'Wait for the current task to finish before changing language.');
        return;
      }
      if (!confirm(zh ? '切换语言需要重新加载界面。尚未保存的输入和预览将丢失；游戏存档不会改变。继续吗？' :
        'Changing language reloads the interface. Unsaved inputs and previews will be lost; game saves will not change. Continue?')) return;
      select.disabled = true;
      try {
        const response = await fetch('/api/settings', {method:'POST',headers:{'Content-Type':'application/json','X-NIMBY-Language':language},body:JSON.stringify({language:next})});
        const result = await response.json();
        if (!response.ok || !result.ok) throw new Error(result.error || 'Could not save language preference.');
        const url = new URL(location.href);
        if (next === 'auto') url.searchParams.delete('lang');
        else url.searchParams.set('lang',next);
        location.replace(url.href);
      } catch (error) { select.disabled = false; alert(error.message); }
    });
  });
})();
