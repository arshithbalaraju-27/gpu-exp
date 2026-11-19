/* ============================================================
   grid-math.js — grid configurator math (1D vector add / 2D image)
   ------------------------------------------------------------
   VERBATIM port of the grid configurator in software.html
   (original lines 834–1126: S, FOCUS1D/FOCUS2D, totalThreads,
   isFocus, render, panel, the reverse-lookup challenge game,
   hover tooltips, setMode).

   Unchanged on purpose:
   - default config {mode:'1d', gx:8, gy:1, bx:8, by:1}; every
     dimension is a 1–8 slider on the page
   - the focused element: 1D → C[5], 2D → P[2][3] (row 2, col 3)
   - index formulas: i = blockIdx.x*blockDim.x + threadIdx.x;
     col/row analogously in 2D
   - panel texts, formula HTML (with &nbsp;/&rarr;/✓), the two
     red "outside this grid" warnings
   - game: target labels, expected block/thread solvers, solve
     string, wrong-guess narration, hint texts after ≥2 block
     tries / ≥3 thread tries, phase texts, button labels
   - setMode normalization: 1d → gy=1,by=1; 2d → gy 1→4, by 1→8

   The page's DOM writes (textContent/innerHTML/class names)
   become returned data; the module adds no new math or text.
   ============================================================ */

/* default state — the page's initial S and slider defaults */
export const GRID_DEFAULTS = { mode: '1d', gx: 8, gy: 1, bx: 8, by: 1 };

/* the highlighted element in the demo diagram */
export const FOCUS1D = 5;                  // element C[5]
export const FOCUS2D = { r: 2, c: 3 };     // element P[2][3] (row 2, col 3)

/* slider bounds from the page markup (all four inputs: min=1 max=8) */
export const DIM_MIN = 1;
export const DIM_MAX = 8;

/* ---------- core math ---------- */

/* totalThreads(): gx·gy·bx·by */
export function totalThreads(S) {
  return S.gx * S.gy * S.bx * S.by;
}

/* isFocus(): does thread (tx,ty) of block (bx,by) compute the focused element? */
export function isFocus(S, bx, by, tx, ty) {
  if (S.mode === '1d') return (bx * S.bx + tx) === FOCUS1D;
  return (bx * S.bx + tx) === FOCUS2D.c && (by * S.by + ty) === FOCUS2D.r;
}

/* the index formula, forward: which element does this thread compute?
   1D: i = blockIdx.x*blockDim.x + threadIdx.x
   2D: col = blockIdx.x*blockDim.x + threadIdx.x, row = blockIdx.y*blockDim.y + threadIdx.y */
export function threadIndex1D(S, bx, tx) {
  return bx * S.bx + tx;
}
export function threadIndex2D(S, bx, by, tx, ty) {
  return { row: by * S.by + ty, col: bx * S.bx + tx };
}

/* the index formula, reverse: which block/thread computes element i (or P[r][c])? */
export function locate1D(S, i) {
  return { bx: Math.floor(i / S.bx), tx: i % S.bx };
}
export function locate2D(S, r, c) {
  return { bx: Math.floor(c / S.bx), tx: c % S.bx, by: Math.floor(r / S.by), ty: r % S.by };
}

/* ---------- render model (the DOM tree the page built, as data) ---------- */

/* block label: 'b(3)' in 1D, 'b(3,2)' in 2D */
export function blockLabel(S, bx, by) {
  return S.mode === '2d' ? 'b(' + bx + ',' + by + ')' : 'b(' + bx + ')';
}

/* full grid model: layout strings + every block with its threads,
   in the page's iteration order (by outer/bx outer; ty outer/tx inner) */
export function gridModel(S) {
  var blocks = [];
  for (var by = 0; by < S.gy; by++) {
    for (var bx = 0; bx < S.gx; bx++) {
      var threads = [];
      for (var ty = 0; ty < S.by; ty++) {
        for (var tx = 0; tx < S.bx; tx++) {
          threads.push({ tx: tx, ty: ty, focus: isFocus(S, bx, by, tx, ty) });
        }
      }
      blocks.push({
        bx: bx, by: by,
        label: blockLabel(S, bx, by),
        threadColumns: 'repeat(' + S.bx + ', minmax(0, 1fr))',
        threads: threads
      });
    }
  }
  return {
    columns: 'repeat(' + S.gx + ', minmax(0, 1fr))',
    blocks: blocks,
    focusCount: blocks.reduce(function (n, b) { return n + b.threads.filter(function (t) { return t.focus; }).length; }, 0)
  };
}

/* ---------- panel() (the readouts + focus readout) ---------- */

export function panelModel(S) {
  var focus;
  if (S.mode === '1d') {
    var i = FOCUS1D;
    if (i < totalThreads(S)) {
      var b = Math.floor(i / S.bx), t = i % S.bx;
      focus = {
        outside: false,
        html: 'C[' + i + '] &rarr; block ' + b + ', thread ' + t +
          '<br><span class="faint">check:&nbsp;</span>' + b + ' * ' + S.bx + ' + ' + t + ' = ' + (b * S.bx + t) + ' <span class="green">✓</span>'
      };
    } else {
      focus = { outside: true, text: 'C[' + i + '] lies outside this grid — no thread computes it. Add blocks!' };
    }
  } else {
    var r = FOCUS2D.r, c = FOCUS2D.c;
    if (r < S.gy * S.by && c < S.gx * S.bx) {
      var bxx = Math.floor(c / S.bx), txx = c % S.bx;
      var byy = Math.floor(r / S.by), tyy = r % S.by;
      focus = {
        outside: false,
        html: 'P[' + r + '][' + c + '] &rarr; block(' + bxx + ',' + byy + '), thread(' + txx + ',' + tyy + ')' +
          '<br><span class="faint">check:&nbsp;</span>col = ' + bxx + '*' + S.bx + '+' + txx + ' = ' + (bxx * S.bx + txx) +
          ' · row = ' + byy + '*' + S.by + '+' + tyy + ' = ' + (byy * S.by + tyy) + ' <span class="green">✓</span>'
      };
    } else {
      focus = { outside: true, text: 'P[' + r + '][' + c + '] lies outside this grid — add blocks to cover it.' };
    }
  }
  return {
    blocksText: S.mode === '2d' ? (S.gx + ' × ' + S.gy + ' = ' + (S.gx * S.gy)) : String(S.gx),
    threadsPerBlockText: S.mode === '2d' ? (S.bx + ' × ' + S.by + ' = ' + (S.bx * S.by)) : String(S.bx),
    totalText: String(totalThreads(S)),
    formulaHtml: S.mode === '1d'
      ? 'i&nbsp;= blockIdx.x * blockDim.x<br>&nbsp;&nbsp;&nbsp;&nbsp;+ threadIdx.x'
      : 'col = blockIdx.x * blockDim.x<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; + threadIdx.x<br>row = blockIdx.y * blockDim.y<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; + threadIdx.y',
    focus: focus
  };
}

/* ---------- the reverse-lookup challenge game ---------- */

/* fresh game state — the page's initial `game` object */
export function newGame() {
  return { active: false, phase: 'idle', t: null, tries: 0 };
}

/* targetLabel(): '—' when idle, 'C[i]' in 1D, 'P[r][c]' in 2D */
export function targetLabel(S, game) {
  if (!game.t) return '—';
  return S.mode === '1d' ? ('C[' + game.t.i + ']') : ('P[' + game.t.r + '][' + game.t.c + ']');
}

/* expected block / thread for the current target (the page's expBlock/expThread) */
export function expBlock(S, game) {
  if (S.mode === '1d') return { bx: Math.floor(game.t.i / S.bx), by: 0 };
  return { bx: Math.floor(game.t.c / S.bx), by: Math.floor(game.t.r / S.by) };
}
export function expThread(S, game) {
  if (S.mode === '1d') return { tx: game.t.i % S.bx, ty: 0 };
  return { tx: game.t.c % S.bx, ty: game.t.r % S.by };
}

/* expString(): the worked solution shown on a win */
export function expString(S, game) {
  if (S.mode === '1d') {
    var b = Math.floor(game.t.i / S.bx), t = game.t.i % S.bx;
    return 'blockIdx.x = ' + game.t.i + ' / ' + S.bx + ' = ' + b +
      ' · threadIdx.x = ' + game.t.i + ' % ' + S.bx + ' = ' + t +
      ' · check: ' + b + '*' + S.bx + '+' + t + ' = ' + (b * S.bx + t);
  }
  var bxx = Math.floor(game.t.c / S.bx), txx = game.t.c % S.bx;
  var byy = Math.floor(game.t.r / S.by), tyy = game.t.r % S.by;
  return 'block(' + bxx + ',' + byy + ') · thread(' + txx + ',' + tyy + ')' +
    ' · check: col=' + bxx + '*' + S.bx + '+' + txx + '=' + game.t.c +
    ', row=' + byy + '*' + S.by + '+' + tyy + '=' + game.t.r;
}

/* newTarget(): pick a target element. rng is injectable so tests can
   pin the page's Math.random-driven picks deterministically. */
export function newTarget(S, game, prefer42, rng) {
  rng = rng || Math.random;
  if (S.mode === '1d') {
    var n = totalThreads(S);
    var i = (prefer42 && 42 < n) ? 42 : Math.floor(rng() * n);
    game.t = { i: i };
  } else {
    game.t = { r: Math.floor(rng() * S.gy * S.by), c: Math.floor(rng() * S.gx * S.bx) };
  }
  return game.t;
}

/* gameBox(): the status line, target label and button label */
export function gameBoxTexts(S, game) {
  var phaseText;
  if (!game.active) phaseText = 'idle — press start, then find who computes the target element';
  else if (game.phase === 'block') phaseText = '1) click the block that computes it';
  else if (game.phase === 'thread') phaseText = '2) now click the exact thread inside the highlighted block';
  else phaseText = 'solved ✓ — press for a new target';
  return {
    targetText: game.active ? targetLabel(S, game) : '—',
    phaseText: phaseText,
    buttonText: !game.active ? 'Start challenge' : (game.phase === 'done' ? 'New target' : 'Restart')
  };
}

/* startGame(): begin a challenge. Returns the game (mutated) and the
   opening narration — verbatim page text. */
export function startGame(S, game, prefer42, rng) {
  game.active = true;
  game.phase = 'block';
  game.tries = 0;
  newTarget(S, game, prefer42, rng);
  return {
    narration: 'Challenge: who computes <b>' + targetLabel(S, game) + '</b>? Work out blockIdx from the formula, then click that block.'
  };
}

/* block-phase click adjudication (page's grid click handler, block branch).
   Returns the narration plus the updated phase/tries; `sel` flags the
   block that gets the 'sel' class. */
export function clickBlock(S, game, bx, by) {
  if (!game.active || game.phase !== 'block') return null;
  var eb = expBlock(S, game);
  if (bx === eb.bx && by === eb.by) {
    game.phase = 'thread';
    return {
      sel: true,
      phase: game.phase,
      tries: game.tries,
      narration: '✓ Right block! Now click the thread inside it that computes <b>' + targetLabel(S, game) + '</b>.'
    };
  }
  game.tries++;
  var hint = game.tries >= 2
    ? ' Hint: blockIdx.x = ⌊' + (S.mode === '1d' ? game.t.i : game.t.c) + ' / ' + S.bx + '⌋.'
    : '';
  return {
    sel: false,
    phase: game.phase,
    tries: game.tries,
    narration: '✗ Block (' + bx + (S.mode === '2d' ? ',' + by : '') + ') doesn\u2019t cover ' + targetLabel(S, game) + '. Try again.' + hint
  };
}

/* thread-phase click adjudication. inSelBlock mirrors the page's check
   that the clicked thread's block carries the 'sel' class. */
export function clickThread(S, game, inSelBlock, tx, ty) {
  if (!game.active || game.phase !== 'thread') return null;
  if (!inSelBlock) {
    return { phase: game.phase, tries: game.tries, narration: 'Pick the thread inside the <b>highlighted block</b>.' };
  }
  var et = expThread(S, game);
  if (tx === et.tx && ty === et.ty) {
    game.phase = 'done';
    return {
      win: true,
      phase: game.phase,
      tries: game.tries,
      narration: '✓ <b>' + targetLabel(S, game) + '</b> is computed by that thread. ' + expString(S, game)
    };
  }
  game.tries++;
  var h2 = game.tries >= 3 ? ' Hint: threadIdx = element index % blockDim.' : '';
  return {
    win: false,
    phase: game.phase,
    tries: game.tries,
    narration: '✗ Not that thread — it computes a different element. Try again.' + h2
  };
}

/* mid-game Restart button: page's else branch */
export function restartNarration(S, game) {
  game.phase = 'block';
  game.tries = 0;
  return {
    phase: game.phase,
    tries: game.tries,
    narration: 'Restarted — click the block that computes <b>' + targetLabel(S, game) + '</b>.'
  };
}

/* onCfg(): a slider moved mid-game. Mirrors the page: thread phase
   demotes to block phase, an out-of-range target is re-rolled, and a
   block-phase game gets the "Config changed" narration. Mutates game. */
export function onConfigChange(S, game, rng) {
  if (game.active) {
    if (game.phase === 'thread') game.phase = 'block';
    if (game.t) {
      if (S.mode === '1d' && game.t.i >= totalThreads(S)) newTarget(S, game, false, rng);
      if (S.mode === '2d' && (game.t.r >= S.gy * S.by || game.t.c >= S.gx * S.bx)) newTarget(S, game, false, rng);
    }
  }
  if (game.active && game.phase === 'block') {
    return {
      narration: 'Config changed — click the block that computes <b>' + targetLabel(S, game) + '</b>.'
    };
  }
  return null;
}

/* ---------- setMode() (the 1D/2D toggle) ---------- */

/* mode switch normalization: 1d forces gy=by=1; 2d promotes gy 1→4
   and by 1→8. Returns the new S (the page mutates its single S). */
export function applyMode(S, m) {
  var s2 = { mode: m, gx: S.gx, gy: S.gy, bx: S.bx, by: S.by };
  if (m === '1d') { s2.gy = 1; s2.by = 1; }
  else { if (s2.gy === 1) s2.gy = 4; if (s2.by === 1) s2.by = 8; }
  return s2;
}

/* the narration setMode plays, and the reset it applies to the game */
export function setModeEffects(m) {
  return {
    game: { active: false, t: null, phase: 'idle' },
    narration: m === '1d'
      ? '1D: <b>i = blockIdx.x * blockDim.x + threadIdx.x</b> — hover blocks and threads, then try the challenge.'
      : '2D: separate formulas for <b>col</b> and <b>row</b> — hover a thread to see which element it computes.'
  };
}

/* ---------- hover tooltips ---------- */

/* threadTooltip(): what the page shows when hovering a thread */
export function threadTooltip(S, bx, by, tx, ty) {
  if (S.mode === '1d') {
    return 'threadIdx.x = ' + tx + ' · block ' + bx + ' → C[' + (bx * S.bx + tx) + ']';
  }
  return 'threadIdx(' + tx + ',' + ty + ') · block(' + bx + ',' + by + ') → P[' + (by * S.by + ty) + '][' + (bx * S.bx + tx) + ']';
}

/* blockTooltip(): what the page shows when hovering a block */
export function blockTooltip(S, bx, by) {
  if (S.mode === '1d') {
    return 'blockIdx.x = ' + bx + ' → covers C[' + (bx * S.bx) + '] … C[' + (bx * S.bx + S.bx - 1) + ']';
  }
  return 'blockIdx(' + bx + ',' + by + ') → rows ' + (by * S.by) + '–' + (by * S.by + S.by - 1) +
    ', cols ' + (bx * S.bx) + '–' + (bx * S.bx + S.bx - 1);
}

/* the page's initial narration on load */
export const INITIAL_NARRATION =
  'Hover a <b>block</b> to see its blockIdx; hover a <b>thread</b> to see its threadIdx and the element it computes. Then try the reverse-lookup challenge →';
