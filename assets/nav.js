/* ============================================================
   GPU Explorer v2 — nav.js
   Injects the sticky site nav (header.site-nav) at the top of
   <body> and the footer (mono colophon + prev/next act chips)
   before </body>. Configures itself from its own script tag:

     <script src="../assets/nav.js"
             data-page="home|act|lab|atlas"
             data-act="01"
             data-prev="acts/01-two-machines.html|01 · Two Machines"
             data-next="acts/03-machine-room.html|03 · The Machine Room"></script>

   data-act marks an act page: renders "ACT 04/10" in the nav and
   auto-marks GPUProgress ('act' + NN). Load progress.js first.
   ============================================================ */
(function () {
  'use strict';

  var script = document.currentScript;
  if (!script) { return; }

  /* Read config synchronously (currentScript is only valid now). */
  var page = script.getAttribute('data-page') || '';
  var act  = script.getAttribute('data-act') || '';
  var prev = script.getAttribute('data-prev') || '';
  var next = script.getAttribute('data-next') || '';

  /* Act pages live in acts/, so fixed links need a ../ prefix. */
  var pre = /\/acts\//.test(window.location.pathname) ? '../' : '';

  var LINKS = [
    { href: pre + 'index.html',      label: 'Home',     match: 'home' },
    { href: pre + 'index.html#path', label: 'The Path', match: 'path' },
    { href: pre + 'atlas.html',      label: 'Atlas',    match: 'atlas' },
    { href: pre + 'lab.html',        label: 'Lab',      match: 'lab' }
  ];

  /* "href|label" -> { href, label }, or null when absent. */
  function parseChip(raw) {
    if (!raw) { return null; }
    var i = raw.indexOf('|');
    return i === -1
      ? { href: raw, label: raw }
      : { href: raw.slice(0, i), label: raw.slice(i + 1) };
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) { node.className = cls; }
    if (text != null) { node.textContent = text; }
    return node;
  }

  /* Small die/SM mark — rounded die face, teal outline, gold pips. */
  var BRAND_SVG =
    '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">' +
      '<rect x="1" y="1" width="18" height="18" rx="5.5" fill="var(--teal-soft)" stroke="var(--teal)" stroke-width="1.5"/>' +
      '<circle cx="6.5" cy="6.5" r="1.9" fill="var(--gold)"/>' +
      '<circle cx="10" cy="10" r="1.9" fill="var(--gold)"/>' +
      '<circle cx="13.5" cy="13.5" r="1.9" fill="var(--gold)"/>' +
    '</svg>';

  function buildHeader() {
    var header = el('header', 'site-nav');
    var inner = el('div', 'wrap');
    header.appendChild(inner);

    var brand = el('a', 'nav-brand');
    brand.href = pre + 'index.html';
    brand.innerHTML = BRAND_SVG; /* trusted constant */
    brand.appendChild(document.createTextNode('GPU Explorer'));
    inner.appendChild(brand);

    var nav = el('nav', 'nav-links');
    nav.setAttribute('aria-label', 'Site');
    var activeKey = page === 'act' ? 'path' : page; /* acts live on The Path */
    LINKS.forEach(function (link) {
      var a = el('a', null, link.label);
      a.href = link.href;
      if (link.match === activeKey) { a.className = 'active'; }
      nav.appendChild(a);
    });
    inner.appendChild(nav);

    if (act) {
      var n = parseInt(act, 10);
      if (isFinite(n)) {
        var readout = el('span', 'nav-act',
          'ACT ' + (n < 10 ? '0' + n : '' + n) + '/10');
        inner.appendChild(readout);
      }
    }

    return header;
  }

  function buildFooter() {
    var footer = el('footer', 'site-footer');
    var wrap = el('div', 'wrap');
    footer.appendChild(wrap);
    wrap.appendChild(el('p', 'footer-mono',
      'GPU EXPLORER — a field guide to the silicon'));

    var chipPrev = parseChip(prev);
    var chipNext = parseChip(next);
    if (chipPrev || chipNext) {
      var actNav = el('div', 'act-nav');
      [chipPrev && { chip: chipPrev, dir: 'PREV', cls: 'prev' },
       chipNext && { chip: chipNext, dir: 'NEXT', cls: 'next' }].forEach(function (entry) {
        if (!entry) { return; }
        var a = el('a', 'act-link ' + entry.cls);
        a.href = entry.chip.href;
        a.appendChild(el('span', 'kicker', entry.dir));
        a.appendChild(el('span', 'act-title', entry.chip.label));
        actNav.appendChild(a);
      });
      wrap.appendChild(actNav);
    }

    return footer;
  }

  function init() {
    document.body.insertBefore(buildHeader(), document.body.firstChild);
    document.body.appendChild(buildFooter());

    /* Auto-mark reading progress on act pages. */
    if (act && window.GPUProgress) {
      window.GPUProgress.mark('act' + act);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
