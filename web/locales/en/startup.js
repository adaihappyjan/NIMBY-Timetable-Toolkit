// Independent of app.js: a failed UI bundle must not leave a silent dead page.
(() => {
  'use strict';
  const errors = [];
  const reported = new Set();
  let ready = false, timer;
  function report(event, error, url, line) {
    if (!window.fetch || reported.size >= 10) return;
    const script = /\/([a-z-]+)\.js(?:\?|$)/.exec(url || '')?.[1];
    const name = ['Error','TypeError','ReferenceError','RangeError','SyntaxError'].includes(error?.name)
      ? error.name : undefined;
    // Never include an exception message, stack, URL, page text or user input.
    const body = JSON.stringify({phase:ready?'runtime':'startup', event, error:name, script,
      line:Number.isInteger(line) ? String(line) : undefined});
    if (reported.has(body)) return;
    reported.add(body);
    window.fetch('/api/feedback/ui', {method:'POST', headers:{'Content-Type':'application/json'}, body}).catch(()=>{});
  }
  function show(message) {
    if (ready) return;
    const box = document.getElementById('startup-error');
    if (!box) return;
    box.hidden = false;
    document.getElementById('startup-error-detail').textContent = message;
  }
  function failed(reason) {
    const message = String(reason || "Unknown startup error").slice(0, 1200);
    if (errors.length < 10) errors.push(message);
    show("Interface startup incomplete: " + message);
  }
  window.toolkitStartup = {
    errors,
    ready() { ready = true; clearTimeout(timer); const box = document.getElementById('startup-error'); if (box) box.hidden = true; },
    fail: failed,
  };
  window.addEventListener('error', event => {
    const target = event.target;
    if (target?.tagName === 'SCRIPT') report('script', null, target.src);
    else if (event.message) report('error', event.error, event.filename, event.lineno);
    if (ready) return;
    if (target && target.tagName === 'SCRIPT') failed("Interface component failed to load " + (target.src || '').split('/').pop());
    else if (event.message) failed(event.message + (event.lineno ? "(No. " + event.lineno + " rows)" : ''));
  }, true);
  window.addEventListener('unhandledrejection', event => {
    report('rejection', event.reason);
    if (!ready) failed(event.reason?.message || event.reason);
  });
  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('startup-reload')?.addEventListener('click', () => {
      // Never reload automatically: preserve any partially entered form values.
      if (window.confirm("Reload the toolkit page? Unsaved interface inputs will be cleared. The game and saves will not change.")) window.location.reload();
    });
    if (errors.length) show("Interface startup incomplete: " + errors[errors.length - 1]);
    if (!ready) timer = setTimeout(() => show("Loading took more than 25 seconds. Reload the interface. If it still fails, send this message to the project maintainer."), 25000);
  });
})();
