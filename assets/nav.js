/* ============================================================
   GPU Explorer v2 — nav.js
   Injects the sticky site nav (header.site-nav) at the top of
   <body> and the footer (mono colophon + prev/next act chips)
   before </body>. Configures itself from its own script tag:

     <script src="../assets/nav.js"
             data-page="home|act|lab|atlas"
             data-act="01"
             data-prev="acts/01-two-machines.html|01 · Latency vs. Throughput"
             data-next="acts/03-machine-room.html|03 · SMs, Warps & Latency Hiding"></script>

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
    { href: pre + 'map.html',        label: 'Machine',  match: 'map' },
    { href: pre + 'atlas.html',      label: 'Atlas',    match: 'atlas' },
    { href: pre + 'lab.html',        label: 'Lab',      match: 'lab' }
  ];

  /* Breadcrumb names for the non-act pages (acts derive theirs from
     their own <title> so no per-page config is needed). */
  var CRUMB = { map: 'The Machine', atlas: 'Atlas', lab: 'Lab' };

  /* ---- theme (light paper default, "Night Lab" dark) ---- */
  var THEME_KEY = 'gpux2-theme';
  function applyTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem(THEME_KEY, t); } catch (e) { /* private mode */ }
    var btn = document.querySelector('.theme-toggle');
    if (btn) {
      btn.setAttribute('aria-pressed', String(t === 'dark'));
      btn.setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
      btn.innerHTML = t === 'dark' ? SUN_SVG : MOON_SVG; /* trusted constants */
    }
  }

  /* "href|label" -> { href, label }, or null when absent.
     Chip hrefs are written repo-root-relative ("acts/05-tile.html",
     "lab.html"); pages living in a subdirectory need the ../ prefix
     prepended so they resolve — never /acts/acts/… 404s. */
  function parseChip(raw) {
    if (!raw) { return null; }
    var i = raw.indexOf('|');
    var href = i === -1 ? raw : raw.slice(0, i);
    var label = i === -1 ? raw : raw.slice(i + 1);
    if (pre && !/^(\.\.\/|https?:)/.test(href)) { href = pre + href; }
    return { href: href, label: label };
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) { node.className = cls; }
    if (text != null) { node.textContent = text; }
    return node;
  }

  /* ---- shared chrome styles base.css doesn't own ----
     The breadcrumb trail and footer section row are injected here so
     every page (acts included) renders the identical structure. */
  var CHROME_CSS =
    '.breadcrumb{padding:12px 0 2px;font-family:var(--font-mono);font-size:12px;letter-spacing:.02em}' +
    '.breadcrumb .wrap{display:flex;align-items:center;flex-wrap:wrap;gap:8px}' +
    '.breadcrumb a{color:var(--ink-2);text-decoration:none;border-bottom:1px solid transparent;padding-bottom:1px}' +
    '.breadcrumb a:hover{color:var(--ink);border-bottom-color:var(--line-2)}' +
    '.breadcrumb .bc-sep{color:var(--ink-3)}' +
    '.breadcrumb .bc-here{color:var(--ink)}' +
    '.breadcrumb a:focus-visible{outline:2px solid var(--blue);outline-offset:2px;border-radius:3px}' +
    '.footer-links{display:flex;flex-wrap:wrap;gap:6px 22px;margin-top:22px}' +
    '.footer-links a{font-family:var(--font-mono);font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--ink-3);text-decoration:none}' +
    '.footer-links a:hover{color:var(--ink)}' +
    '.footer-links a.active{color:var(--ink)}';

  function injectChromeCss() {
    if (document.getElementById('gx-chrome-css')) { return; }
    var style = el('style');
    style.id = 'gx-chrome-css';
    style.textContent = CHROME_CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  /* Act pages have no breadcrumb config; read their title instead
     ("04 · The Memory Hierarchy — GPU Explorer" -> "04 · The Memory Hierarchy"). */
  function crumbLabel() {
    if (page === 'act') {
      var t = document.title || '';
      var cut = t.indexOf(' \u2014 '); /* " — " */
      var head = cut === -1 ? t : t.slice(0, cut);
      return head || ('Act ' + act);
    }
    return CRUMB[page] || '';
  }

  /* Home > [The Path >] <here> — orientation that follows the book,
     never a dead end (Home is always one click away). */
  function buildBreadcrumb() {
    if (page === 'home') { return null; }
    var label = crumbLabel();
    if (!label) { return null; }

    var nav = el('nav', 'breadcrumb');
    nav.setAttribute('aria-label', 'Breadcrumb');
    var wrap = el('div', 'wrap');
    nav.appendChild(wrap);

    var home = el('a', null, 'Home');
    home.href = pre + 'index.html';
    wrap.appendChild(home);

    if (page === 'act') {
      wrap.appendChild(el('span', 'bc-sep', '\u203a'));
      var pathLink = el('a', null, 'The Path');
      pathLink.href = pre + 'index.html#path';
      wrap.appendChild(pathLink);
    }
    wrap.appendChild(el('span', 'bc-sep', '\u203a'));
    var here = el('span', 'bc-here', label);
    here.setAttribute('aria-current', 'page');
    wrap.appendChild(here);
    return nav;
  }

  /* Small die/SM mark — rounded die face, teal outline, gold pips. */
  var BRAND_SVG =
    '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">' +
      '<rect x="1" y="1" width="18" height="18" rx="5.5" fill="var(--teal-soft)" stroke="var(--teal)" stroke-width="1.5"/>' +
      '<circle cx="6.5" cy="6.5" r="1.9" fill="var(--gold)"/>' +
      '<circle cx="10" cy="10" r="1.9" fill="var(--gold)"/>' +
      '<circle cx="13.5" cy="13.5" r="1.9" fill="var(--gold)"/>' +
    '</svg>';

  /* Theme-toggle glyphs: moon (go dark) / sun (go light). */
  var MOON_SVG =
    '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
      '<path d="M13.5 9.5A6 6 0 0 1 6.5 2.5a6 6 0 1 0 7 7z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>' +
    '</svg>';
  var SUN_SVG =
    '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
      '<circle cx="8" cy="8" r="3.2" fill="none" stroke="currentColor" stroke-width="1.5"/>' +
      '<g stroke="currentColor" stroke-width="1.5" stroke-linecap="round">' +
        '<path d="M8 1v1.6M8 13.4V15M1 8h1.6M13.4 8H15M2.9 2.9l1.2 1.2M11.9 11.9l1.2 1.2M13.1 2.9l-1.2 1.2M4.1 11.9l-1.2 1.2"/>' +
      '</g>' +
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
          n === 0 ? 'PROLOGUE'
                  : 'ACT ' + (n < 10 ? '0' + n : '' + n) + '/10');
        inner.appendChild(readout);
      }
    }

    /* Theme switch — last element on the right. */
    var toggle = el('button', 'theme-toggle');
    toggle.type = 'button';
    toggle.innerHTML = MOON_SVG; /* painted properly by applyTheme */
    toggle.addEventListener('click', function () {
      applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    });
    inner.appendChild(toggle);
    var current = document.documentElement.dataset.theme || 'light';
    toggle.setAttribute('aria-pressed', String(current === 'dark'));
    toggle.setAttribute('aria-label', current === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    toggle.innerHTML = current === 'dark' ? SUN_SVG : MOON_SVG;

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

    /* Full-site section row — every page ends with the same map of
       the book, so no page is a cul-de-sac. */
    var links = el('nav', 'footer-links');
    links.setAttribute('aria-label', 'Site sections');
    var activeKey = page === 'act' ? 'path' : page;
    LINKS.forEach(function (link) {
      var a = el('a', link.match === activeKey ? 'active' : null, link.label);
      a.href = link.href;
      links.appendChild(a);
    });
    wrap.appendChild(links);

    return footer;
  }

  function init() {
    injectChromeCss();
    var header = buildHeader();
    document.body.insertBefore(header, document.body.firstChild);
    var crumbs = buildBreadcrumb();
    if (crumbs) { header.parentNode.insertBefore(crumbs, header.nextSibling); }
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
