/* ============================================================
   bank-conflict-model.js — shared-memory bank-conflict demo
   ------------------------------------------------------------
   VERBATIM port of the bank-conflict demo in memory.html
   (original lines 866–889: renderBanks; markup 374–392).

   Unchanged on purpose:
   - shared memory = 32 banks, 4 bytes per bank; a warp's 32
     requests are served in one cycle IF they hit 32 distinct
     banks
   - the two page patterns (chips):
       stride 1: thread i → word i  → hits[(i·1) % 32]++ → every
                 bank exactly 1 request → served in 1 cycle
       stride 2: thread i → word 2·i → hits[(2i) % 32]++ → every
                 even bank 2 requests, odd banks 0 → 2-way
                 conflict, serialized into 2 cycles
   - the cell markup: class 'bk bk{h}', title
     'bank {b}: {h} simultaneous request(s)', span shows the hit
     count or an en-dash when the bank is idle
   - the padding-fix prescription (page float-note):
     column-major access through a T×T float tile gives stride T;
     T = 32 lands every request in the same bank (a 32-way
     conflict, the worst case); float tile[T][T+1] shifts each
     row by one word and scatters requests across banks

   The page only renders strides 1 and 2, but the counting loop
   hits[(t·n) % 32]++ generalizes to any stride — the module
   keeps that (so stride 32 models the prose's worst case).

   CORRECTED — the verdict text is now generated from the computed
   service cycles (resultTextFor), so stride 32 says "32-way …
   32 cycles" instead of echoing the stride-2 sentence. The 2-way
   case no longer prescribes padding: padding cannot help lanes
   reading 2·i; it is the fix for stride-32 column access.
   Adjacent page prose (the broadcast note) stays in the page.
   ============================================================ */

export const BANK_COUNT = 32;
export const BYTES_PER_BANK = 4;        // "32 banks wide, 4 bytes per bank"
export const KNOWN_STRIDES = [1, 2];   // the page's two chips

/* ---------- static demo texts (verbatim) ---------- */

export const BASE_NARRATION =
  'Shared memory is 32 banks wide, 4 bytes per bank. A warp\'s 32 requests are served in one cycle <em>if</em> ' +
  'they hit 32 distinct banks. Two requests to the same bank = a 2-way conflict = serialized into 2 cycles.';

export const RESULT_TEXT = {
  conflictFree: "Thread i reads word i → every bank gets exactly one request → <b class='green'>all 32 words served in 1 cycle</b>. Conflict-free.",
  conflict: "Thread i reads word 2·i → every even bank gets two requests → <b class='red'>2-way bank conflict — serialized into 2 cycles</b>. Odd banks idle, so half the bandwidth is wasted. Padding cannot fix this one — see the note below."
};

/* verdict for any stride the counting loop can produce — generated
   from the computed service cycles so stride 32 never prints the
   2·i story (it is a 32-way conflict, not a 2-way one) */
export function resultTextFor(stride, cycles) {
  if (cycles === 1) return RESULT_TEXT.conflictFree;
  if (stride === 2) return RESULT_TEXT.conflict;
  var body = "<b class='red'>" + cycles + "-way bank conflict \u2014 serialized into " + cycles + " cycles</b>.";
  if (stride % BANK_COUNT === 0) {
    return 'Thread i reads word ' + stride + '\u00b7i \u2192 every request lands in the <em>same bank</em> \u2192 ' + body +
      ' Declaring <code>float tile[T][T+1]</code> shifts each row by one word and scatters the requests across banks.';
  }
  return 'Thread i reads word ' + stride + '\u00b7i \u2192 each bank in the pattern gets ' + cycles + ' requests \u2192 ' + body +
    ' Padding the row stride (<code>float tile[T][T+1]</code>) breaks the pattern.';
}

export const PADDING_TITLE = 'Padding, the classic fix';
export const PADDING_TEXT =
  'Column-major access through a T×T float tile gives stride T. If T is 32, every warp request lands in the ' +
  '<em>same bank</em> — a 32-way conflict, the worst case. Declaring <code>float tile[T][T+1]</code> shifts each ' +
  'row by one word and scatters requests across banks. One wasted column of memory buys back the entire bandwidth.';

/* ---------- the counting loop (verbatim) ---------- */

/* hits[b] = number of the warp's 32 simultaneous requests that
   land in bank b when thread t reads word t·stride */
export function bankHits(stride) {
  var hits = [];
  for (var b = 0; b < BANK_COUNT; b++) hits.push(0);
  for (var t = 0; t < BANK_COUNT; t++) hits[(t * stride) % BANK_COUNT]++;
  return hits;
}

/* the served-in-cycles figure: the busiest bank serializes the
   whole warp's access (1 = conflict-free, 2 = 2-way conflict) */
export function serviceCycles(stride) {
  var hits = bankHits(stride);
  var max = 0;
  for (var b = 0; b < BANK_COUNT; b++) if (hits[b] > max) max = hits[b];
  return max;
}

/* ---------- the full model (renderBanks as data) ---------- */

export function bankConflictModel(stride) {
  var hits = bankHits(stride);
  var cycles = 0;
  for (var b = 0; b < BANK_COUNT; b++) if (hits[b] > cycles) cycles = hits[b];

  var cells = [];
  for (var b2 = 0; b2 < BANK_COUNT; b2++) {
    var h = hits[b2];
    cells.push({
      bank: b2,
      hits: h,
      cls: 'bk bk' + h,
      title: 'bank ' + b2 + ': ' + h + ' simultaneous request(s)',
      display: h === 0 ? '\u2013' : String(h)   // the page prints an en-dash for idle banks
    });
  }

  return {
    stride: stride,
    hits: hits,
    maxHits: cycles,                 // the conflict "way" (2-way conflict → 2)
    cycles: cycles,                  // serialized service cycles for the warp
    conflictWay: cycles,
    conflictFree: cycles === 1,
    resultText: resultTextFor(stride, cycles),
    cells: cells
  };
}

/* rebuild the exact innerHTML the page wrote for the banks row */
export function banksRowHtml(model) {
  var html = '';
  for (var i = 0; i < model.cells.length; i++) {
    var c = model.cells[i];
    html += '<div class="' + c.cls + '" title="' + c.title + '">' +
      '<span>' + c.display + '</span><i>' + c.bank + '</i></div>';
  }
  return html;
}
