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

  var CHAPTERS = [
    { id: 'act00', num: '00', label: 'Hardware, Software & the Words Between', href: 'acts/00-architecture.html' },
    { id: 'act01', num: '01', label: 'Latency vs. Throughput',                 href: 'acts/01-two-machines.html' },
    { id: 'act02', num: '02', label: 'Grids, Blocks & Threads',                href: 'acts/02-launch.html' },
    { id: 'act03', num: '03', label: 'SMs, Warps & Latency Hiding',            href: 'acts/03-machine-room.html' },
    { id: 'act04', num: '04', label: 'The Memory Hierarchy',                   href: 'acts/04-ladder.html' },
    { id: 'act05', num: '05', label: 'Shared-Memory Tiling',                   href: 'acts/05-tile.html' },
    { id: 'act06', num: '06', label: 'Warp Divergence',                        href: 'acts/06-fork.html' },
    { id: 'act07', num: '07', label: 'Memory Coalescing',                      href: 'acts/07-ruler.html' },
    { id: 'act08', num: '08', label: 'Registers & Occupancy',                  href: 'acts/08-cliff.html' },
    { id: 'act09', num: '09', label: 'Floating-Point Precision',               href: 'acts/09-bit.html' },
    { id: 'act10', num: '10', label: 'The DCS Case Study',                     href: 'acts/10-capstone.html' }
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
    '.footer-links a.active{color:var(--ink)}' +
    '.nav-read-bar{position:absolute;left:0;right:0;bottom:-1px;height:2px;pointer-events:none;background:transparent}' +
    '.nav-read-fill{height:100%;width:0%;background:var(--pink);transition:width .08s linear}' +
    '.nav-jump{position:relative;flex:none}' +
    '.nav-act-btn{display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:999px;border:1px solid var(--line);background:var(--card);color:var(--ink-2);font-family:var(--font-mono);font-size:11px;letter-spacing:.1em;cursor:pointer;white-space:nowrap;transition:border-color .15s var(--ease),color .15s var(--ease)}' +
    '.nav-act-btn:hover,.nav-act-btn[aria-expanded="true"]{border-color:var(--ink-2);color:var(--ink)}' +
    '.nav-act-btn:focus-visible{outline:2px solid var(--blue);outline-offset:2px}' +
    '.nav-act-btn svg{width:10px;height:10px;transition:transform .15s var(--ease)}' +
    '.nav-act-btn[aria-expanded="true"] svg{transform:rotate(180deg)}' +
    '.nav-jump-menu{position:absolute;right:0;top:calc(100% + 8px);width:min(330px,calc(100vw - 24px));max-height:72vh;overflow-y:auto;background:var(--card);border:1px solid var(--line-2);border-radius:var(--radius);padding:6px;box-shadow:0 14px 36px -14px rgba(var(--shadow),.35);z-index:80}' +
    '.nav-jump-menu[hidden]{display:none}' +
    '.nav-jump-item{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:8px;text-decoration:none;color:var(--ink-2);font-size:14px;line-height:1.35;transition:background .12s var(--ease),color .12s var(--ease)}' +
    '.nav-jump-item:hover,.nav-jump-item:focus-visible{background:var(--paper-2);color:var(--ink);outline:none}' +
    '.nav-jump-item.here{background:var(--pink-soft);color:var(--ink);font-weight:600}' +
    '.nav-jump-num{flex:none;font-family:var(--font-mono);font-size:11px;color:var(--ink-3);width:20px}' +
    '.nav-jump-dot{flex:none;width:8px;height:8px;border-radius:50%;margin-left:auto;border:1px solid var(--line-2);background:transparent}' +
    '.nav-jump-item.done .nav-jump-dot{background:var(--teal);border-color:var(--teal)}' +
    '.nav-jump-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px;padding:8px 10px 4px;border-top:1px solid var(--line);font-family:var(--font-mono);font-size:11px;color:var(--ink-3)}' +
    '.nav-jump-reset{background:none;border:0;padding:2px 6px;border-radius:4px;font:inherit;color:var(--ink-3);cursor:pointer;text-decoration:underline;text-underline-offset:2px}' +
    '.nav-jump-reset:hover{color:var(--coral)}' +
    '@media(max-width:520px){.nav-act-btn{padding:4px 8px;font-size:10px;letter-spacing:.06em}}';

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
    brand.appendChild(el('span', null, 'GPU Explorer'));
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
        var jumpWrap = el('div', 'nav-jump');
        var actBtn = el('button', 'nav-act-btn');
        actBtn.type = 'button';
        actBtn.setAttribute('aria-expanded', 'false');
        actBtn.setAttribute('aria-haspopup', 'true');
        actBtn.setAttribute('aria-label', 'Jump to another act');
        var actLabel = n === 0 ? 'PROLOGUE' : 'ACT ' + (n < 10 ? '0' + n : '' + n) + '/10';
        actBtn.appendChild(el('span', 'nav-act', actLabel));
        actBtn.insertAdjacentHTML('beforeend',
          '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>');

        var menu = el('div', 'nav-jump-menu');
        menu.hidden = true;
        menu.setAttribute('role', 'navigation');
        menu.setAttribute('aria-label', 'Course chapters');

        function renderJumpItems() {
          menu.textContent = '';
          var curId = 'act' + (n < 10 ? '0' + n : '' + n);
          CHAPTERS.forEach(function (ch) {
            var item = el('a', 'nav-jump-item');
            item.href = pre + ch.href;
            var isHere = ch.id === curId;
            var isDone = !!(window.GPUProgress && window.GPUProgress.isDone(ch.id));
            if (isHere) { item.classList.add('here'); item.setAttribute('aria-current', 'page'); }
            if (isDone) { item.classList.add('done'); }
            item.appendChild(el('span', 'nav-jump-num', ch.num));
            item.appendChild(el('span', null, ch.label));
            var dot = el('span', 'nav-jump-dot');
            dot.setAttribute('title', isDone ? 'Read' : 'Not read yet');
            item.appendChild(dot);
            menu.appendChild(item);
          });
          var foot = el('div', 'nav-jump-foot');
          var cnt = window.GPUProgress ? window.GPUProgress.count() : 0;
          foot.appendChild(el('span', null, cnt + ' of 11 read'));
          if (cnt > 0 && window.GPUProgress && window.GPUProgress.reset) {
            var rst = el('button', 'nav-jump-reset', 'Reset progress');
            rst.type = 'button';
            rst.addEventListener('click', function (e) {
              e.stopPropagation();
              window.GPUProgress.reset();
              renderJumpItems();
            });
            foot.appendChild(rst);
          }
          menu.appendChild(foot);
        }

        function setOpen(open) {
          if (open) { renderJumpItems(); }
          menu.hidden = !open;
          actBtn.setAttribute('aria-expanded', String(open));
        }

        actBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          setOpen(menu.hidden);
        });
        document.addEventListener('click', function (e) {
          if (!menu.hidden && !jumpWrap.contains(e.target)) { setOpen(false); }
        });
        document.addEventListener('keydown', function (e) {
          if (e.key === 'Escape' && !menu.hidden) { setOpen(false); actBtn.focus(); }
        });

        jumpWrap.appendChild(actBtn);
        jumpWrap.appendChild(menu);
        inner.appendChild(jumpWrap);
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

    if (page === 'act') {
      var bar = el('div', 'nav-read-bar');
      bar.setAttribute('aria-hidden', 'true');
      var fill = el('div', 'nav-read-fill');
      bar.appendChild(fill);
      header.appendChild(bar);
      var updateReadBar = function () {
        var docH = document.documentElement.scrollHeight - window.innerHeight;
        var pct = docH > 0 ? Math.max(0, Math.min(100, (window.scrollY / docH) * 100)) : 0;
        fill.style.width = pct.toFixed(1) + '%';
      };
      window.addEventListener('scroll', updateReadBar, { passive: true });
      window.addEventListener('resize', updateReadBar, { passive: true });
      updateReadBar();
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

    /* Inline glossary popovers for every term link outside the Atlas itself. */
    if (page !== 'atlas') {
      initGlossaryPopovers();
    }
  }

  /* ---- inline Glossary Popover (hover / focus / tap on a.term) ---- */
  function initGlossaryPopovers() {
    var termLinks = document.querySelectorAll('a[href*="atlas.html#term-"]');
    if (!termLinks.length) { return; }

    /* Normalize bare Atlas term links (e.g. Act 02) so they share the dotted
       pink glossary cue site-wide. */
    for (var i = 0; i < termLinks.length; i++) {
      termLinks[i].classList.add('term');
    }

    function wire(dict) {
      if (!dict) { return; }
      var pop = el('div', 'gx-pop');
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', 'Term definition');
      var head = el('div', 'gx-pop-head');
      var titleEl = el('span', 'gx-pop-title');
      var closeBtn = el('button', 'gx-pop-close', '\u00d7');
      closeBtn.type = 'button';
      closeBtn.setAttribute('aria-label', 'Close definition');
      head.appendChild(titleEl);
      head.appendChild(closeBtn);
      var defEl = el('p', 'gx-pop-def');
      var foot = el('div', 'gx-pop-foot');
      var actEl = el('span', 'gx-pop-act');
      var atlasLink = el('a', null, 'Full entry in Atlas \u2192');
      foot.appendChild(actEl);
      foot.appendChild(atlasLink);
      pop.appendChild(head);
      pop.appendChild(defEl);
      pop.appendChild(foot);
      document.body.appendChild(pop);

      var activeAnchor = null;
      var pinned = false;
      var hideTimer = 0;

      function slugOf(a) {
        var href = a.getAttribute('href') || '';
        var idx = href.indexOf('#');
        return idx === -1 ? '' : href.slice(idx + 1);
      }

      function position(anchor) {
        var r = anchor.getBoundingClientRect();
        var vw = window.innerWidth || 1024;
        var vh = window.innerHeight || 768;
        var pw = Math.min(340, vw - 24);
        var ph = pop.offsetHeight || 160;
        var left = r.left + (r.width / 2) - (pw / 2);
        left = Math.max(12, Math.min(vw - pw - 12, left));
        var top = r.bottom + 10;
        if (top + ph > vh - 12 && r.top - ph - 10 > 12) {
          top = r.top - ph - 10;
        }
        pop.style.left = Math.round(left) + 'px';
        pop.style.top = Math.round(Math.max(12, top)) + 'px';
      }

      function show(anchor, pin) {
        clearTimeout(hideTimer);
        var slug = slugOf(anchor);
        var entry = dict[slug];
        if (!entry) { return false; }
        activeAnchor = anchor;
        if (pin) { pinned = true; }
        titleEl.textContent = entry.t;
        defEl.textContent = entry.d;
        actEl.textContent = entry.al || '';
        atlasLink.href = anchor.getAttribute('href');
        pop.classList.add('open');
        position(anchor);
        return true;
      }

      function hide(force) {
        clearTimeout(hideTimer);
        if (pinned && !force) { return; }
        pinned = false;
        activeAnchor = null;
        pop.classList.remove('open');
      }

      function scheduleHide() {
        clearTimeout(hideTimer);
        if (pinned) { return; }
        hideTimer = setTimeout(function () { hide(false); }, 180);
      }

      closeBtn.addEventListener('click', function () {
        var prevAnchor = activeAnchor;
        hide(true);
        if (prevAnchor) { prevAnchor.focus(); }
      });
      pop.addEventListener('mouseenter', function () { clearTimeout(hideTimer); });
      pop.addEventListener('mouseleave', scheduleHide);

      document.addEventListener('mouseover', function (e) {
        var a = e.target && e.target.closest ? e.target.closest('a.term[href*="atlas.html#term-"]') : null;
        if (a && !pinned) { show(a, false); }
      });
      document.addEventListener('mouseout', function (e) {
        var a = e.target && e.target.closest ? e.target.closest('a.term[href*="atlas.html#term-"]') : null;
        if (a && !pinned) { scheduleHide(); }
      });
      document.addEventListener('focusin', function (e) {
        var a = e.target && e.target.closest ? e.target.closest('a.term[href*="atlas.html#term-"]') : null;
        if (a && !pinned) { show(a, false); }
      });
      document.addEventListener('focusout', function (e) {
        if (!pinned && activeAnchor && !pop.contains(e.relatedTarget) && e.relatedTarget !== activeAnchor) {
          scheduleHide();
        }
      });
      document.addEventListener('click', function (e) {
        var a = e.target && e.target.closest ? e.target.closest('a.term[href*="atlas.html#term-"]') : null;
        if (a) {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) { return; }
          if (pinned && activeAnchor === a) {
            hide(true);
            e.preventDefault();
            return;
          }
          if (show(a, true)) { e.preventDefault(); }
          return;
        }
        if (pop.classList.contains('open') && !pop.contains(e.target)) {
          hide(true);
        }
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && pop.classList.contains('open')) {
          var prevAnchor = activeAnchor;
          hide(true);
          if (prevAnchor) { prevAnchor.focus(); }
        }
      });
      window.addEventListener('scroll', function () {
        if (pop.classList.contains('open') && activeAnchor) { position(activeAnchor); }
      }, { passive: true });
      window.addEventListener('resize', function () {
        if (pop.classList.contains('open') && activeAnchor) { position(activeAnchor); }
      }, { passive: true });
    }

    if (window.GPUGlossary) {
      wire(window.GPUGlossary);
    } else {
      var s = document.createElement('script');
      s.src = pre + 'assets/glossary.js';
      s.async = true;
      s.onload = function () { wire(window.GPUGlossary); };
      (document.head || document.body).appendChild(s);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
