/* ============================================================
   GPU Explorer v2 — progress.js
   localStorage-backed reading progress. Exposes global GPUProgress.
   Load before nav.js (nav.js auto-marks acts on load).
   Storage key: 'gpux2-progress'
   Shape: { acts: { act01: true, … }, notebook: null }
   ============================================================ */
(function () {
  'use strict';

  var KEY = 'gpux2-progress';

  var state = load();
  var listeners = [];

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      var parsed = raw ? JSON.parse(raw) : {};
      return {
        acts: parsed.acts || {},
        notebook: parsed.notebook || null
      };
    } catch (e) {
      return { acts: {}, notebook: null };
    }
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* private mode: progress is session-only */ }
  }

  function count() {
    var n = 0;
    for (var k in state.acts) { if (state.acts[k]) n++; }
    return n;
  }

  function snapshot() {
    var acts = {};
    for (var k in state.acts) { acts[k] = !!state.acts[k]; }
    return { acts: acts, notebook: state.notebook, count: count() };
  }

  function emit() {
    save();
    var snap = snapshot();
    try {
      window.dispatchEvent(new CustomEvent('progress:change', { detail: snap }));
    } catch (e) { /* old browsers */ }
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](snap); } catch (e) { /* one bad listener never blocks the rest */ }
    }
  }

  window.GPUProgress = {
    /** Mark an act as read. Idempotent; fires progress:change only on first mark. */
    mark: function (actId) {
      if (!state.acts[actId]) {
        state.acts[actId] = true;
        emit();
      }
    },

    /** True if the act has been marked. */
    isDone: function (actId) {
      return !!state.acts[actId];
    },

    /** Full snapshot: { acts, notebook, count }. */
    all: function () {
      return snapshot();
    },

    /** Number of completed acts. */
    count: count,

    /** Subscribe to changes; cb receives the same snapshot as progress:change. */
    onChange: function (cb) {
      if (typeof cb === 'function') { listeners.push(cb); }
    },

    /** Clear all saved reading progress and notify listeners. */
    reset: function () {
      state = { acts: {}, notebook: null };
      emit();
    }
  };
})();
