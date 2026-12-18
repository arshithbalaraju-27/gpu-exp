/* ============================================================
   GPU Explorer v2 — diagrams.js
   The shared diagram engine. Plain script (no modules, no build
   step, works offline from file://). Attaches three globals:

     GPUFlow       — dash "pulse" animation on .flow SVG paths,
                     speed/pause control, code↔diagram binding.
     GPUScrubber   — the one transport bar (play/pause, step,
                     speed cycle, seekable track) that drives a
                     page timeline [{label, dur, at}].
     GPUStep       — tiny state machine for fetch→issue→execute→
                     writeback style cycles.

   Scrubber step contract: at(t01, stepIndex, g01) fires each frame while
   the step is active — t01 is 0→1 WITHIN the step, g01 is 0→1 across the
   whole timeline (progress, never seconds). `at` must draw absolutely
   from t01 (never incrementally) so seeking backwards is free.
   ============================================================ */
(function () {
  'use strict';

  var REDUCED = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  /* ============================================================
     GPUFlow
     ============================================================ */
  var flowRegistry = new WeakMap(); // svg -> controller
  var flowBase = new WeakMap();     // path -> base duration (s)

  function baseDur(path) {
    var b = flowBase.get(path);
    if (b == null) {
      var raw = parseFloat(getComputedStyle(path).getPropertyValue('--flow-dur'));
      var attr = parseFloat(path.getAttribute('data-dur'));
      b = isFinite(attr) && attr > 0 ? attr
        : (isFinite(raw) && raw > 0 ? raw : 1.2);
      flowBase.set(path, b);
    }
    return b;
  }

  /* Start (or reconfigure) dash-pulse animation on every .flow path
     inside an SVG. Safe to call repeatedly on the same svg — returns
     the same controller, updated. Paths added to the svg later are
     picked up on the next play/pause/speed change.
     GPUFlow.pulse('#mySvg', { speed: 1, paused: false })
       -> { play, pause, setSpeed, destroy } */
  function pulse(target, opts) {
    opts = opts || {};
    var svg = typeof target === 'string' ? document.querySelector(target) : target;
    if (!svg) { return null; }

    var existing = flowRegistry.get(svg);
    if (existing) {
      if (opts.speed) { existing.setSpeed(opts.speed); }
      if (opts.paused != null) { opts.paused ? existing.pause() : existing.play(); }
      return existing;
    }

    var speed = opts.speed > 0 ? opts.speed : 1;
    var paused = opts.paused != null ? opts.paused : REDUCED;

    function paths() {
      return Array.prototype.slice.call(svg.querySelectorAll('.flow'));
    }

    function paint() {
      paths().forEach(function (p) {
        p.style.setProperty('--flow-dur', (baseDur(p) / speed).toFixed(3) + 's');
        p.style.animationPlayState = paused ? 'paused' : 'running';
      });
    }
    paint();

    var ctrl = {
      play: function () { paused = false; paint(); },
      pause: function () { paused = true; paint(); },
      setSpeed: function (s) { speed = s > 0 ? s : speed; paint(); },
      destroy: function () {
        paths().forEach(function (p) {
          p.style.removeProperty('--flow-dur');
          p.style.removeProperty('animation-play-state');
        });
        flowRegistry.delete(svg);
      }
    };
    flowRegistry.set(svg, ctrl);
    return ctrl;
  }

  /* --- Code ↔ diagram binding: hovering (or focusing) any [data-bind]
     element inside codeEl toggles .lit on matching [data-bind] elements
     inside diagramEl — and vice versa.

     bindCode returns an unbind() that removes every listener it added, so
     a page that rebuilds its markup can re-bind without leaking handlers.
     Repeated bindCode calls for the same pair are no-ops. --- */
  var boundPairs = new WeakMap(); // from element -> WeakSet of bound partners

  function bindCode(diagramEl, codeEl) {
    var noop = function () {};
    if (!diagramEl || !codeEl) { return noop; }

    var partners = boundPairs.get(diagramEl);
    if (!partners) { partners = new WeakSet(); boundPairs.set(diagramEl, partners); }
    if (partners.has(codeEl)) { return noop; }
    partners.add(codeEl);

    var lockedId = null;

    function setLit(scope, id, on) {
      var nodes = scope.querySelectorAll('[data-bind]');
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].getAttribute('data-bind') === id) {
          nodes[i].classList.toggle('lit', on);
        }
      }
    }
    function setBoth(id, on) {
      if (!id) { return; }
      setLit(codeEl, id, on);
      setLit(diagramEl, id, on);
    }
    /* Wire one direction; called twice for bidirectionality. */
    function watch(fromEl, toEl, offs) {
      function handle(e, on) {
        var t = e.target && e.target.closest ? e.target.closest('[data-bind]') : null;
        if (!t) { return; }
        // moving between children of the same token is not a "leave"
        if (!on && e.relatedTarget && t.contains(e.relatedTarget)) { return; }
        var id = t.getAttribute('data-bind');
        if (!on && lockedId && id === lockedId) { return; }
        setLit(toEl, id, on);
      }
      function handleClick(e) {
        var t = e.target && e.target.closest ? e.target.closest('[data-bind]') : null;
        if (!t) { return; }
        var id = t.getAttribute('data-bind');
        if (lockedId === id) {
          setBoth(lockedId, false);
          lockedId = null;
        } else {
          if (lockedId) { setBoth(lockedId, false); }
          lockedId = id;
          setBoth(lockedId, true);
        }
      }
      ['mouseover', 'focusin'].forEach(function (t) {
        var fn = function (e) { handle(e, true); };
        fromEl.addEventListener(t, fn);
        offs.push([fromEl, t, fn]);
      });
      ['mouseout', 'focusout'].forEach(function (t) {
        var fn = function (e) { handle(e, false); };
        fromEl.addEventListener(t, fn);
        offs.push([fromEl, t, fn]);
      });
      fromEl.addEventListener('click', handleClick);
      offs.push([fromEl, 'click', handleClick]);
    }

    var offs = [];
    watch(codeEl, diagramEl, offs);
    watch(diagramEl, codeEl, offs);

    if (typeof document !== 'undefined' && document.addEventListener) {
      var onDocClick = function (e) {
        if (!lockedId) { return; }
        if ((codeEl.contains && codeEl.contains(e.target)) || (diagramEl.contains && diagramEl.contains(e.target))) { return; }
        setBoth(lockedId, false);
        lockedId = null;
      };
      var onDocKey = function (e) {
        if (e.key === 'Escape' && lockedId) {
          setBoth(lockedId, false);
          lockedId = null;
        }
      };
      document.addEventListener('click', onDocClick);
      document.addEventListener('keydown', onDocKey);
      offs.push([document, 'click', onDocClick]);
      offs.push([document, 'keydown', onDocKey]);
    }

    return function unbind() {
      if (lockedId) { setBoth(lockedId, false); lockedId = null; }
      offs.forEach(function (entry) {
        entry[0].removeEventListener(entry[1], entry[2]);
      });
      partners.delete(codeEl); // the map itself is weak — let GC reclaim it
    };
  }

  window.GPUFlow = { pulse: pulse, bindCode: bindCode };

  /* ============================================================
     GPUScrubber
     ============================================================ */
  var SPEEDS = [0.25, 0.5, 1, 2, 4]; // contract: 0.25×–4× (docs/v2-architecture.md §2)

  var GLYPH = {
    play: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 2l9 5-9 5z"/></svg>',
    pause: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 2h3v10H3zM8 2h3v10H8z"/></svg>',
    back: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M12 2L5 7l7 5zM2 2h2v10H2z"/></svg>',
    fwd: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l7 5-7 5zM10 2h2v10h-2z"/></svg>'
  };

  /* GPUScrubber.create(container, timeline, opts)
       timeline: [{ label: 'Fetch tile A', dur: 1.2, at: fn(t01, i, gT) }, …]
       opts:     { label, loop, autoplay }
     Returns { play, pause, toggle, seek, speed, destroy, el }. */
  function create(container, timeline, opts) {
    if (!container || !timeline || !timeline.length) { return null; }
    opts = opts || {};

    /* --- normalize timeline --- */
    var steps = timeline.map(function (s) {
      return {
        label: s.label || '',
        dur: (isFinite(s.dur) && s.dur > 0) ? s.dur : 1,
        at: typeof s.at === 'function' ? s.at : null
      };
    });
    var bounds = [0];
    steps.forEach(function (s) { bounds.push(bounds[bounds.length - 1] + s.dur); });
    var total = bounds[bounds.length - 1];

    /* --- state --- */
    var time = 0;            // seconds on the logical timeline
    var playing = false;     // reduced motion: start paused
    var speedIdx = 2;        // 1× (SPEEDS[2])
    var raf = 0;
    var lastTs = null;       // null until the first rAF timestamp arrives
    var activeIdx = -1;
    var destroyed = false;

    /* --- DOM --- */
    var root = document.createElement('div');
    root.className = 'scrub';
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', opts.label || 'Diagram playback controls');

    function mkBtn(cls, aria, roleName) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.setAttribute('aria-label', aria);
      if (roleName) { b.setAttribute('data-role', roleName); }
      return b;
    }
    var btnPlay = mkBtn('scrub-btn', 'Play', 'play');
    var btnBack = mkBtn('scrub-btn', opts.prevStep ? 'Previous phase' : 'Back to the start of this phase', 'back');
    var btnFwd = mkBtn('scrub-btn', 'Step forward one phase', 'fwd');
    var btnSpeed = mkBtn('scrub-speed', 'Playback speed', 'speed');
    btnBack.innerHTML = GLYPH.back;
    btnFwd.innerHTML = GLYPH.fwd;
    btnSpeed.title = 'Playback speed — click to cycle (0.25× to 4×)';

    var track = document.createElement('div');
    track.className = 'scrub-track';
    [['role', 'slider'], ['tabindex', '0'], ['aria-label', 'Timeline position'],
     ['aria-valuemin', '0'], ['aria-valuemax', '100']].forEach(function (kv) {
      track.setAttribute(kv[0], kv[1]);
    });
    var fill = document.createElement('div');
    fill.className = 'scrub-fill';
    var thumb = document.createElement('div');
    thumb.className = 'scrub-thumb';
    track.appendChild(fill);
    if (steps.length > 1 && total > 0) {
      for (var m = 1; m < steps.length; m++) {
        var tickMark = document.createElement('span');
        tickMark.className = 'scrub-tick';
        tickMark.setAttribute('aria-hidden', 'true');
        tickMark.style.left = ((bounds[m] / total) * 100).toFixed(2) + '%';
        track.appendChild(tickMark);
      }
    }
    track.appendChild(thumb);

    var stepOut = document.createElement('div');
    stepOut.className = 'scrub-step';
    stepOut.setAttribute('aria-live', 'polite');

    [btnPlay, btnBack, btnFwd, btnSpeed, track, stepOut].forEach(function (n) {
      root.appendChild(n);
    });
    container.appendChild(root);

    /* --- timeline math --- */
    function locate(tSec) {
      var i = steps.length - 1;
      for (var k = 0; k < steps.length; k++) {
        if (tSec < bounds[k + 1]) { i = k; break; }
      }
      return { i: i, t01: clamp((tSec - bounds[i]) / steps[i].dur, 0, 1) };
    }

    function render() {
      var g = total ? time / total : 0;
      var pct = (g * 100).toFixed(2) + '%';
      fill.style.width = pct;
      thumb.style.left = pct;
      track.setAttribute('aria-valuenow', Math.round(g * 100));

      var loc = locate(time);
      if (loc.i !== activeIdx) {
        activeIdx = loc.i;
        stepOut.textContent = steps[loc.i].label;
        track.setAttribute('aria-valuetext', steps[loc.i].label || ('Phase ' + (loc.i + 1)));
        if (opts.onPhase) { opts.onPhase(loc.i, steps[loc.i]); }
      }
      if (steps[loc.i].at) { steps[loc.i].at(loc.t01, loc.i, g); }
    }

    /* --- transport --- */
    function setPlayGlyph() {
      btnPlay.innerHTML = playing ? GLYPH.pause : GLYPH.play;
      btnPlay.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    }

    function tick(ts) {
      if (!playing) { return; }
      /* rAF stalls while the tab is hidden; clamp so the first frame back
         advances one frame instead of fast-forwarding the whole timeline. */
      var dt = lastTs == null ? 0 : Math.min(0.1, (ts - lastTs) / 1000);
      lastTs = ts;
      time += dt * SPEEDS[speedIdx];
      if (time >= total) {
        if (opts.loop) {
          time = 0;
        } else {
          time = total;
          render();
          pause();
          return;
        }
      }
      render();
      raf = requestAnimationFrame(tick);
    }

    function play() {
      if (playing || destroyed || total <= 0) { return; }
      if (time >= total) { time = 0; } // replay from the top at the end
      playing = true;
      lastTs = null;
      setPlayGlyph();
      raf = requestAnimationFrame(tick);
    }

    function pause() {
      playing = false;
      cancelAnimationFrame(raf);
      setPlayGlyph();
    }

    function toggle() { playing ? pause() : play(); }

    function seek(t01) { // seek by global 0→1 progress; re-renders active step
      if (!isFinite(t01)) { return; } // ignore NaN/∞ instead of corrupting `time`
      var t = clamp(t01, 0, 1) * total;
      /* Snap to an exact phase boundary when float round-trip lands a hair
         short (e.g. (4/7.4)*7.4 = 3.9999999999999996): without this, the
         step-forward button re-lands in the previous phase and sticks. */
      for (var k = 0; k < bounds.length; k++) {
        if (Math.abs(t - bounds[k]) < 1e-6) { t = bounds[k]; break; }
      }
      time = t;
      render();
    }

    function jumpToPhase(index) {
      var idx = clamp(Math.floor(Number(index) || 0), 0, steps.length - 1);
      seek(total ? bounds[idx] / total : 0);
      return idx;
    }

    function speed(v) { // no-arg cycles 0.25×→0.5×→1×→2×→4×; a number snaps to the nearest
      if (typeof v === 'number' && v > 0) {
        var best = 0;
        for (var i = 0; i < SPEEDS.length; i++) {
          if (Math.abs(SPEEDS[i] - v) < Math.abs(SPEEDS[best] - v)) { best = i; }
        }
        speedIdx = best;
      } else {
        speedIdx = (speedIdx + 1) % SPEEDS.length;
      }
      btnSpeed.textContent = SPEEDS[speedIdx] + '×';
    }

    function destroy() {
      destroyed = true;
      pause();
      if (root.parentNode) { root.parentNode.removeChild(root); }
    }

    /* --- events --- */
    btnPlay.addEventListener('click', toggle);
    btnBack.addEventListener('click', function () {
      /* Default: restart the current phase. With opts.prevStep, a press that
         already sits at a phase start walks back one phase instead (looping
         timelines wrap to the last phase), mirroring the Next button. */
      var idx = Math.max(activeIdx, 0);
      if (opts.prevStep && Math.abs(time - bounds[idx]) < 1e-6) {
        idx = idx - 1;
        if (idx < 0) { idx = opts.loop ? steps.length - 1 : 0; }
      }
      seek(bounds[idx] / total);
    });
    btnFwd.addEventListener('click', function () {
      var next = activeIdx + 1;
      if (next > steps.length) { next = steps.length; }
      /* Looping timelines wrap Next from the last phase back to the top;
         without this, bounds[steps.length]/total = 1 re-locates into the
         final phase and the button sticks at the end forever. */
      if (next >= steps.length && opts.loop) { next = 0; }
      seek(bounds[next] / total);
    });
    btnSpeed.addEventListener('click', function () { speed(); });

    /* click / drag to seek */
    var dragging = false;
    function seekFromEvent(e) {
      var r = track.getBoundingClientRect();
      if (!r.width) { return; } // hidden / not laid out — never divide by zero
      seek((e.clientX - r.left) / r.width);
    }
    track.addEventListener('pointerdown', function (e) {
      dragging = true;
      /* Chrome throws if the pointer is already released (detached pointers
         after a tab switch); a failed capture must never kill the seek. */
      try {
        if (track.setPointerCapture) { track.setPointerCapture(e.pointerId); }
      } catch (err) { /* pointer already gone — seek anyway */ }
      seekFromEvent(e);
    });
    track.addEventListener('pointermove', function (e) { if (dragging) { seekFromEvent(e); } });
    ['pointerup', 'pointercancel'].forEach(function (t) {
      track.addEventListener(t, function () { dragging = false; });
    });

    /* keyboard: space toggles when focus is anywhere in the bar,
       arrows nudge when the track itself is focused */
    root.addEventListener('keydown', function (e) {
      if (e.code === 'Space') { e.preventDefault(); toggle(); }
    });
    track.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); seek(time / total + 0.02); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); seek(time / total - 0.02); }
    });

    /* --- boot --- */
    speed(SPEEDS[speedIdx]); // paint the "1×" label
    setPlayGlyph();
    render(); // draw step 0 so the diagram starts in a known state
    if (opts.autoplay && !REDUCED) { play(); } // reduced motion stays paused

    return { play: play, pause: pause, toggle: toggle, seek: seek, jumpToPhase: jumpToPhase, speed: speed, destroy: destroy, el: root };
  }

  window.GPUScrubber = { create: create };

  /* ============================================================
     GPUStep — tiny state machine for cycle simulations
     GPUStep.machine(['fetch','issue','execute','writeback'], 'fetch')
       -> { get, go, on, next, order }
     on(name, fn) fires on every transition INTO name; next()
     walks the declared order (wraps around).
     ============================================================ */
  function machine(states, initial) {
    var order = Array.isArray(states) ? states.slice() : Object.keys(states || {});
    if (!order.length) { throw new Error('GPUStep.machine: at least one state is required'); }
    var cur = initial != null ? initial : order[0];
    var handlers = {};
    return {
      order: order.slice(),
      get: function () { return cur; },
      go: function (name) {
        if (name === cur) { return cur; }
        cur = name;
        var fns = handlers[name] || [];
        for (var i = 0; i < fns.length; i++) { fns[i](name); }
        return cur;
      },
      on: function (name, fn) {
        (handlers[name] = handlers[name] || []).push(fn);
        return this;
      },
      next: function () {
        var i = order.indexOf(cur);
        return this.go(order[(i + 1) % order.length]);
      }
    };
  }

  window.GPUStep = { machine: machine };
})();
