/* Local line icons. The same route key is used in the sidebar, command
   palette, dashboard, workbench tabs and tutorials. All paths use a 24px grid. */
(() => {
  'use strict';
  const paths = {
    dashboard: 'M3 12h4l3-7 4 14 3-7h4',
    linestyle: 'M3 4h9l9 9-8 8-10-10z M9.5 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
    workspace: 'M3 4h7v7H3z M14 4h7v4h-7z M3 15h7v5H3z M14 12h7v8h-7z',
    stations: 'M5 21v-5m14 5v-5M3 5h18v11H3z M7 10.5h6m3 0h1',
    timetable: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 6.5V12l4 2.5',
    extensions: 'M3 7h17l-4-4m4 4-4 4m5 6H4l4 4m-4-4 4-4',
    audit: 'M4 5h16v16H4z M4 10h16M8 3v4m8-4v4M8.5 15.5l2.5 2.5 5-5',
    corridor: 'M7 21v-3c0-4 10-7 10-12V3M7 3v3c0 5 10 8 10 12v3M4 6l3-3 3 3m4 0 3-3 3 3',
    realnet: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18',
    map: 'M7 5h9a3.5 3.5 0 1 1 0 7H8a3.5 3.5 0 1 0 0 7h9 M7 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0M21 19a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    autotrack: 'M8 3 5 21M16 3l3 18M6 5h12M5 9h14M4 14h16M3 19h18',
    direction: 'M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4',
    analytics: 'M3 20h18M6 16v-5m6 5V4m6 12V8',
    history: 'M3 5v5h5M3 10a9 9 0 1 1 1 7M12 7v5l3 2',
    departures: 'M3 6h11M3 12h7M3 18h5M11 15a5 5 0 1 0 10 0 5 5 0 1 0-10 0M16 12v3l2 1',
    extendLine: 'M4 5h10a5 5 0 1 1 0 10H5m3-3-3 3 3 3M4 3v4m13 10v6m-3-3h6',
    deadlock: 'M4 20h8M8 20v-5M5 3h6v12H5zM8 6v.5M8 11v.5M15 7h6v6m0-6-7 7m1 3h6',
    stationOwners: 'M4 3h6v5H4zM7 8v10h6M7 11h6M13 9h7v4h-7zM13 16h7v4h-7z',
    fleetNames: 'M5 17V6q0-3 3-3h8q3 0 3 3v10q0 2-2 2H7q-2 0-2-2M5 10h14M9 14h.5M15 14h.5M8 18l-3 3m11-3 3 3',
    serviceCheck: 'M3 4h15v5M3 8h10M3 13h5M3 18h4M21 16a5.5 5.5 0 1 1-11 0 5.5 5.5 0 1 1 11 0M13 16l2 2 3-4',
    accounting: 'M3 20v-9h6v9m0 0V5h6v15m0 0v-6h6v6zM3 20h18',
    demand: 'M12.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M2.5 20v-1a6.5 6 0 0 1 13 0v1M16 4a3.5 3.5 0 0 1 0 6.5M18 14q4 1 3.5 6',
    binder: 'M9 14a4 4 0 0 0 6 0l5-5a4 4 0 0 0-6-6l-3 3M15 10a4 4 0 0 0-6 0l-5 5a4 4 0 0 0 6 6l3-3',
    vehicle: 'M5 6q0-3 7-3t7 3v8q0 3-3 3H8q-3 0-3-3ZM5 10h14M12 4v6M9 14h.2m5.6 0h.2M9 17l-3 4m9-4 3 4M8 20h8',
    scripts: 'M8 6l-6 6 6 6M16 6l6 6-6 6M14 3l-4 18',
    tilecache: 'M12 3 2 8l10 5 10-5zM3 12l9 4.5 9-4.5M3 16.5 12 21l9-4.5',
    maker: 'M4 3h9v3M4 3v18h16v-8M9 16l1-4 9-9 3 3-9 9zM16 6l3 3',
    diagnostic: 'M15 3a6 6 0 0 0-7 7l-5 6a3 3 0 0 0 4 4l6-5a6 6 0 0 0 7-7l-4 4-5-5z',
    cleanup: 'M3 6h18M9 6V3h6v3M5 6l1.5 15h11L19 6M10 10v7m4-7v7',
    tasks: 'M8 5H5v16h14V5h-3M9 3h6v4H9zM8 14l3 3 5-6',
    learn: 'M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15',
    roadmap: 'M5 5h.3M5 12h.3M5 19h.3M10 5h10M10 12h10M10 19h10',
    author: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21a8 7 0 0 1 16 0',
    stops: 'M12 22S4.5 15 4.5 9.5a7.5 7.5 0 0 1 15 0C19.5 15 12 22 12 22z M15 9.5a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    theory: 'M3 3v18h18M4 16l6-9 5 9 6-12M9 20l3-5m5-7 3 5',
    orders: 'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4h4v4H7zM13 10h4v4h-4zM7 16h4v4H7z',
    headway: 'M3 5v14m18-14v14M6 12h12m-9-3-3 3 3 3m6-6 3 3-3 3',
    offset: 'M3 5h10v3H3zM7 11h10v3H7zM11 17h10v3H11z',
    exports: 'M5 3h9l5 5v13H5zM14 3v6h5M8 14l3 3 5-5',
    batch: 'M3 6h18v14H3zM7 3v5M17 3v5M3 11h18M9 11v9m6-9v9M3 15.5h18',
    // Track structures, junctions and waypoints.
    ground: 'M3 15h18M5 15v-4h14v4M3 19l2-2m3 2 2-2m3 2 2-2m3 2 2-2M4 7h16',
    bridge: 'M2 9h20M4 9V5m16 4V5M4 9v10m16-10v10M4 17a8 6 0 0 1 16 0M2 19h4m12 0h4',
    tunnel: 'M3 20v-9a9 9 0 0 1 18 0v9M7 17v-6a5 5 0 0 1 10 0v6M11 15l-2 6m4-6 2 6m-5-3h4',
    turnout: 'M6 21V3m0 14c0-8 12-6 12-14M3 7h6M3 12h6m-6 5h6m5-12 5 4m-9-1 4 5',
    join: 'M3 7h7v10H3M21 7h-7v10h7M3 12h3m12 0h3M10 12h4',
    shield: 'M12 3Q8 6 4 6v6q0 6 8 10 8-4 8-10V6q-4 0-8-3zM8.5 12l2.5 2.5 4.5-5',
    water: 'M2 8q2.5-3 5 0t5 0 5 0 5 0M2 13q2.5-3 5 0t5 0 5 0 5 0M2 18q2.5-3 5 0t5 0 5 0 5 0',
    pin: 'M12 21v-6m6-6a6 6 0 1 1-12 0 6 6 0 1 1 12 0M8 21h8',
    flag: 'M5 21V4q4-2 7 0t7 0v10q-4 2-7 0t-7 0',
    // Shared actions.
    update: 'M12 16V3M7 8l5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
    refresh: 'M20.5 10a9 9 0 0 0-15-4L3 9m0-5v5h5M3.5 14a9 9 0 0 0 15 4l2.5-3m0 5v-5h-5',
    search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
    panel: 'M3 4h18v16H3zM10 4v16M6 8h1m-1 4h1',
    menu: 'M3 5h18M3 12h18M3 19h18',
    folder: 'M3 18V5h7l2 3h9v3M3 19l3-8h16l-3 8z',
    read: 'M3 8V5h7l2 3h9v12H3zM12 10v7m-3-3 3 3 3-3',
    save: 'M4 3h12l4 4v14H4zM8 3v6h7V3M8 21v-8h8v8',
    write: 'M5 3h9l5 5v3M14 3v6h5M5 3v18h6M17 14v7m-3.5-3.5h7',
    import: 'M3 14v6h18v-6M12 3v13m-5-5 5 5 5-5',
    export: 'M14 3h7v7M21 3 11 13M10 5H4v15h15v-6',
    preview: 'M2 12q4-7 10-7t10 7q-4 7-10 7T2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    undo: 'M9 4 3 10l6 6M3 10h11q7 0 7 7v2',
    redo: 'M15 4l6 6-6 6M21 10H10q-7 0-7 7v2',
    copy: 'M9 9h12v12H9zM5 15H3V3h12v2',
    paste: 'M8 5H5v16h14V5h-3M9 3h6v4H9zM9 12h6m-6 4h4',
    check: 'M4 12l5 5L20 6',
    select: 'M3 3h18v18H3zM7 12l3 3 7-7',
    none: 'M4 4h16v16H4z',
    close: 'M5 5l14 14M19 5 5 19',
    add: 'M4 12h16M12 4v16',
    minus: 'M4 12h16',
    up: 'M12 20V4M5 11l7-7 7 7',
    down: 'M12 4v16m-7-7 7 7 7-7',
    next: 'M4 12h16m-7-7 7 7-7 7',
    back: 'M20 12H4m7-7-7 7 7 7',
    zoomIn: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6M7 10h6m-3-3v6',
    zoomOut: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6M7 10h6',
    fit: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6M7 12h10m-5-5v10',
    locate: 'M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0M12 2v5m0 10v5M2 12h5m10 0h5M12 12h.1',
    warning: 'M12 3 2 21h20zM12 10v4m0 3v.3',
    compare: 'M12 3v18M8 6H3v12h5m8-12h5v12h-5',
    sort: 'M3 5h12M3 10h8M3 15h4M17 9v12m-4-4 4 4 4-4',
    filter: 'M3 4h18l-7 8v6l-4 2v-8z',
    power: 'M12 3v9M7 5a9 9 0 1 0 10 0',
    start: 'M6 4v16l14-8z',
    stop: 'M5 5h14v14H5z',
    restore: 'M3 4v6h6M3 10a9 9 0 1 1 1 7',
    box: 'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10M8 4.5l9 5',
    photo: 'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M16 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
    type: 'M4 7V4h16v3M12 4v16m-4 0h8',
    calc: 'M5 3h14v18H5zM8 7h8M9 12h.2m5.6 0h.2M9 16h.2m5.6 0h.2',
    scan: 'M3 8V4h5m8 0h5v4M3 16v4h5m8 0h5v-4M3 12h4l2-4 4 8 3-4h5',
    wait: 'M12 3a9 9 0 1 1-9 9',
  };
  // Only local path constants can enter the SVG markup.
  function svg(key) {
    if (!Object.hasOwn(paths, key)) return '';
    return '<svg class="ui-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="' +
      paths[key] + '"/></svg>';
  }

  function decorate(el) {
    const {icon, view, jump, go, wsTab, learnView} = el.dataset;
    const key = icon || view || jump || go || wsTab || learnView;
    if (!key || el.querySelector(':scope > .ui-icon')) return;
    el.insertAdjacentHTML('afterbegin', svg(key));
  }
  function mount(root) {
    root.querySelectorAll('[data-icon], #main-nav [data-view], button[data-jump], button[data-go], [data-ws-tab], [data-learn-view]').forEach(decorate);
  }

  const sidebar = document.querySelector('.sidebar');
  const nav = document.getElementById('main-nav');
  const toggle = document.getElementById('nav-toggle');
  const hint = document.getElementById('nav-hint');
  const narrow = matchMedia('(max-width:1050px)');
  const mobile = matchMedia('(max-width:760px)');
  const groups = [...nav.querySelectorAll('details')];
  const buttons = [...nav.querySelectorAll('button')];
  let expandedGroups, current, compact, menuOpen = false;
  let forcedCompact = null;
  let hinted;

  function mark(view, task) {
    current = buttons.find(b => task && b.dataset.jump === task) || buttons.find(b => b.dataset.view === view);
    if (!current) return;
    for (const button of buttons) {
      button.classList.toggle('active', button === current);
      if (button === current) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    const group = current.closest('details');
    if (group) group.open = true;
    // Scroll only the navigation list. Keep the page and its target anchor still.
    if (!mobile.matches) {
      const box = nav.getBoundingClientRect(), row = current.getBoundingClientRect();
      if (row.top < box.top) nav.scrollTop += row.top - box.top;
      if (row.bottom > box.bottom) nav.scrollTop += row.bottom - box.bottom;
    }
  }
  function hideHint() {
    hint.hidden = true;
    hinted = null;
  }
  function showHint(event) {
    const target = event.target.closest('button');
    if (!compact || !target || event.type === 'focusin' && !target.matches(':focus-visible')) return;
    hinted = target;
    hint.textContent = target.getAttribute('aria-label');
    hint.hidden = false;
    const rect = target.getBoundingClientRect();
    hint.style.left = (sidebar.getBoundingClientRect().right + 6) + 'px';
    hint.style.top = Math.max(4, Math.min(innerHeight - hint.offsetHeight - 4,
      rect.top + (rect.height - hint.offsetHeight) / 2)) + 'px';
  }
  function layout() {
    hideHint();
    compact = !mobile.matches && (forcedCompact ?? narrow.matches);
    const expanded = mobile.matches ? menuOpen : !compact;
    if (compact && !expandedGroups) {
      expandedGroups = groups.filter(group => group.open);
      groups.forEach(group => { group.open = true; });
    } else if (!compact && expandedGroups) {
      groups.forEach(group => { group.open = expandedGroups.includes(group) || group.contains(current); });
      expandedGroups = null;
    }
    document.documentElement.classList.toggle('nav-compact', compact);
    sidebar.classList.toggle('menu-open', menuOpen && mobile.matches);
    toggle.setAttribute('aria-expanded', String(expanded));
    const label = toggle.querySelector(expanded ? '.collapse-label' : '.expand-label').textContent;
    toggle.title = label;
    toggle.setAttribute('aria-label', label);
    for (const button of buttons) {
      if (compact) button.removeAttribute('title');
      else button.title = button.dataset.tip;
    }
    if (current) mark(current.dataset.view, current.dataset.jump);
    // Existing map renderers already respond to viewport resizes.
    window.dispatchEvent(new Event('resize'));
  }
  function closeMenu(focus) {
    if (!menuOpen) return;
    menuOpen = false;
    layout();
    if (focus) toggle.focus({preventScroll:true});
  }
  function init() {
    mount(document);
    // Some buttons replace their text on each preview. Observe only those
    // controls and small regenerated toolbars, never the map or table rows.
    const changed = new MutationObserver(records => {
      for (const target of new Set(records.map(record => record.target))) {
        if (target.matches('[data-icon]')) decorate(target);
        else mount(target);
      }
    });
    for (const el of document.querySelectorAll('button[data-icon], #ready-panel, #ws-stage, #ws-pairs, #ws-acceptance, #at-via-list, #at-leg-results, #binder-result, #veh-preview, #script-validation')) {
      changed.observe(el, {childList:true});
    }
    for (const button of buttons) {
      const name = button.textContent.trim();
      button.dataset.tip = button.title || name;
      button.setAttribute('aria-label', name);
    }
    current = nav.querySelector('.active');
    toggle.addEventListener('click', () => {
      if (mobile.matches) menuOpen = !menuOpen;
      else forcedCompact = !compact;
      layout();
    });
    for (const query of [mobile, narrow]) query.addEventListener('change', () => {
      forcedCompact = null;
      menuOpen = false;
      layout();
    });
    nav.addEventListener('pointerover', showHint);
    nav.addEventListener('focusin', showHint);
    nav.addEventListener('pointerout', hideHint);
    nav.addEventListener('focusout', hideHint);
    nav.addEventListener('scroll', hideHint);
    nav.addEventListener('click', event => {
      hideHint();
      if (event.target.closest('button')) closeMenu(true);
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        if (hinted) hideHint();
        if (document.getElementById('cmdk').hidden) closeMenu(true);
      }
    });
    document.addEventListener('pointerdown', event => {
      if (!sidebar.contains(event.target)) closeMenu(false);
    });
    layout();
  }
  window.ToolkitIcons = {svg, mark, mount};
  document.addEventListener('DOMContentLoaded', init, {once:true});
})();
