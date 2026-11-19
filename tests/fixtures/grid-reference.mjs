/* ============================================================
   grid-reference.mjs — REFERENCE FIXTURE, DO NOT EDIT LOGIC
   ------------------------------------------------------------
   Verbatim copy of the pure parts of the grid configurator in
   software.html (original lines 834–1126):
   - totalThreads, isFocus (lines 839–844)
   - the focus-readout math inside panel() (lines 874–900)
   - the challenge game helpers (lines 903–927: targetLabel,
     expBlock, expThread, expString, newTarget)
   - the gameBox status texts (lines 929–936)
   - the narrations in startGame / the click handler / onCfg /
     setMode (lines 937–1126)
   - the hover tooltip texts (lines 1041–1066)

   Adaptation (the only one): the page reads S and game from the
   closure; here they are explicit parameters. Every computed
   string below is byte-for-byte the page's.
   ============================================================ */

var S = { mode: '1d', gx: 8, gy: 1, bx: 8, by: 1 };
var game = { active: false, phase: 'idle', t: null, tries: 0 };
var FOCUS1D = 5;                 // element C[5]
var FOCUS2D = { r: 2, c: 3 };    // element P[2][3]  (row 2, col 3)

function setS(s) { S = s; return S; }
function setGame(g) { game = g; return game; }

/* ---------------- totalThreads / isFocus (verbatim) ---------------- */
function totalThreads() { return S.gx * S.gy * S.bx * S.by; }

function isFocus(bx, by, tx, ty) {
  if (S.mode === '1d') return (bx * S.bx + tx) === FOCUS1D;
  return (bx * S.bx + tx) === FOCUS2D.c && (by * S.by + ty) === FOCUS2D.r;
}

/* ---------------- panel()'s focus readout (verbatim math) ----------------
   The page writes innerHTML or textContent; here both are returned
   with an `oor` flag mirroring the class toggle. */
function focusReadout() {
  var f = {};
  if (S.mode === '1d') {
    var i = FOCUS1D;
    if (i < totalThreads()) {
      var b = Math.floor(i / S.bx), t = i % S.bx;
      f.oor = false;
      f.html = 'C[' + i + '] &rarr; block ' + b + ', thread ' + t +
        '<br><span class="faint">check:&nbsp;</span>' + b + ' * ' + S.bx + ' + ' + t + ' = ' + (b * S.bx + t) + ' <span class="green">✓</span>';
    } else {
      f.oor = true;
      f.text = 'C[' + i + '] lies outside this grid — no thread computes it. Add blocks!';
    }
  } else {
    var r = FOCUS2D.r, c = FOCUS2D.c;
    if (r < S.gy * S.by && c < S.gx * S.bx) {
      var bxx = Math.floor(c / S.bx), txx = c % S.bx;
      var byy = Math.floor(r / S.by), tyy = r % S.by;
      f.oor = false;
      f.html = 'P[' + r + '][' + c + '] &rarr; block(' + bxx + ',' + byy + '), thread(' + txx + ',' + tyy + ')' +
        '<br><span class="faint">check:&nbsp;</span>col = ' + bxx + '*' + S.bx + '+' + txx + ' = ' + (bxx * S.bx + txx) +
        ' · row = ' + byy + '*' + S.by + '+' + tyy + ' = ' + (byy * S.by + tyy) + ' <span class="green">✓</span>';
    } else {
      f.oor = true;
      f.text = 'P[' + r + '][' + c + '] lies outside this grid — add blocks to cover it.';
    }
  }
  return f;
}

/* ---------------- panel()'s readouts (verbatim) ---------------- */
function panelReadout() {
  return {
    blocks: S.mode === '2d' ? (S.gx + ' × ' + S.gy + ' = ' + (S.gx * S.gy)) : String(S.gx),
    thPerBlk: S.mode === '2d' ? (S.bx + ' × ' + S.by + ' = ' + (S.bx * S.by)) : String(S.bx),
    total: String(totalThreads()),
    formula: S.mode === '1d'
      ? 'i&nbsp;= blockIdx.x * blockDim.x<br>&nbsp;&nbsp;&nbsp;&nbsp;+ threadIdx.x'
      : 'col = blockIdx.x * blockDim.x<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; + threadIdx.x<br>row = blockIdx.y * blockDim.y<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; + threadIdx.y',
    focus: focusReadout()
  };
}

/* ---------------- game helpers (verbatim) ---------------- */
function targetLabel() {
  if (!game.t) return '—';
  return S.mode === '1d' ? ('C[' + game.t.i + ']') : ('P[' + game.t.r + '][' + game.t.c + ']');
}
function expBlock() {
  if (S.mode === '1d') return { bx: Math.floor(game.t.i / S.bx), by: 0 };
  return { bx: Math.floor(game.t.c / S.bx), by: Math.floor(game.t.r / S.by) };
}
function expThread() {
  if (S.mode === '1d') return { tx: game.t.i % S.bx, ty: 0 };
  return { tx: game.t.c % S.bx, ty: game.t.r % S.by };
}
function expString() {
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
function newTarget(prefer42) {
  if (S.mode === '1d') {
    var n = totalThreads();
    var i = (prefer42 && 42 < n) ? 42 : Math.floor(Math.random() * n);
    game.t = { i: i };
  } else {
    game.t = { r: Math.floor(Math.random() * S.gy * S.by), c: Math.floor(Math.random() * S.gx * S.bx) };
  }
}

/* ---------------- gameBox texts (verbatim) ---------------- */
function gameBoxTexts() {
  var target = game.active ? targetLabel() : '—';
  var ph;
  if (!game.active) ph = 'idle — press start, then find who computes the target element';
  else if (game.phase === 'block') ph = '1) click the block that computes it';
  else if (game.phase === 'thread') ph = '2) now click the exact thread inside the highlighted block';
  else ph = 'solved ✓ — press for a new target';
  var btn = !game.active ? 'Start challenge' : (game.phase === 'done' ? 'New target' : 'Restart');
  return { target: target, phase: ph, button: btn };
}

/* ---------------- narrations (verbatim) ---------------- */
function startNarration() {
  return 'Challenge: who computes <b>' + targetLabel() + '</b>? Work out blockIdx from the formula, then click that block.';
}
function restartNarration() {
  return 'Restarted — click the block that computes <b>' + targetLabel() + '</b>.';
}
function rightBlockNarration() {
  return '✓ Right block! Now click the thread inside it that computes <b>' + targetLabel() + '</b>.';
}
function wrongBlockNarration(bx, by) {
  game.tries++;
  var hint = game.tries >= 2
    ? ' Hint: blockIdx.x = ⌊' + (S.mode === '1d' ? game.t.i : game.t.c) + ' / ' + S.bx + '⌋.'
    : '';
  return '✗ Block (' + bx + (S.mode === '2d' ? ',' + by : '') + ') doesn\u2019t cover ' + targetLabel() + '. Try again.' + hint;
}
function outsideSelNarration() {
  return 'Pick the thread inside the <b>highlighted block</b>.';
}
function rightThreadNarration() {
  return '✓ <b>' + targetLabel() + '</b> is computed by that thread. ' + expString();
}
function wrongThreadNarration() {
  game.tries++;
  var h2 = game.tries >= 3 ? ' Hint: threadIdx = element index % blockDim.' : '';
  return '✗ Not that thread — it computes a different element. Try again.' + h2;
}
function configChangedNarration() {
  return 'Config changed — click the block that computes <b>' + targetLabel() + '</b>.';
}
function setModeNarration(m) {
  return m === '1d'
    ? '1D: <b>i = blockIdx.x * blockDim.x + threadIdx.x</b> — hover blocks and threads, then try the challenge.'
    : '2D: separate formulas for <b>col</b> and <b>row</b> — hover a thread to see which element it computes.';
}

/* ---------------- setMode normalization (verbatim) ---------------- */
function setMode(m) {
  S.mode = m;
  if (m === '1d') { S.gy = 1; S.by = 1; }
  else { if (S.gy === 1) S.gy = 4; if (S.by === 1) S.by = 8; }
  game.active = false; game.t = null; game.phase = 'idle';
  return { S: S, game: game };
}

/* ---------------- hover tooltips (verbatim) ---------------- */
function threadTip(tx, ty, bx, by) {
  if (S.mode === '1d') {
    return 'threadIdx.x = ' + tx + ' · block ' + bx + ' → C[' + (bx * S.bx + tx) + ']';
  }
  return 'threadIdx(' + tx + ',' + ty + ') · block(' + bx + ',' + by + ') → P[' + (by * S.by + ty) + '][' + (bx * S.bx + tx) + ']';
}
function blockTip(bx, by) {
  if (S.mode === '1d') {
    return 'blockIdx.x = ' + bx + ' → covers C[' + (bx * S.bx) + '] … C[' + (bx * S.bx + S.bx - 1) + ']';
  }
  return 'blockIdx(' + bx + ',' + by + ') → rows ' + (by * S.by) + '–' + (by * S.by + S.by - 1) +
    ', cols ' + (bx * S.bx) + '–' + (bx * S.bx + S.bx - 1);
}

export {
  setS, setGame, S as readS, game as readGame,
  FOCUS1D, FOCUS2D,
  totalThreads, isFocus, focusReadout, panelReadout,
  targetLabel, expBlock, expThread, expString, newTarget,
  gameBoxTexts,
  startNarration, restartNarration, rightBlockNarration, wrongBlockNarration,
  outsideSelNarration, rightThreadNarration, wrongThreadNarration,
  configChangedNarration, setModeNarration, setMode,
  threadTip, blockTip
};
