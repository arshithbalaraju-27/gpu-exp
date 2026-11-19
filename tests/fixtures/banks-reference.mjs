/* ============================================================
   banks-reference.mjs — REFERENCE FIXTURE, DO NOT EDIT LOGIC
   ------------------------------------------------------------
   Verbatim copy of renderBanks from memory.html (original
   lines 866–881). The page's two DOM writes are captured; the
   counting loop and both verdict strings run UNMODIFIED. Every
   number and string is byte-for-byte the page's.
   ============================================================ */

var captured = { banksRow: '', bankResult: '' };

/* vvv verbatim from memory.html renderBanks vvv */
function renderBanks(stride) {
  var n = stride;
  captured.banksRow = '';
  captured.bankResult = '';
  var hits = [];
  for (var b = 0; b < 32; b++) hits.push(0);
  for (var t = 0; t < 32; t++) hits[(t * n) % 32]++;
  var html = "";
  for (var b2 = 0; b2 < 32; b2++) {
    var h = hits[b2];
    html += '<div class="bk bk' + h + '" title="bank ' + b2 + ": " + h + ' simultaneous request(s)">' +
      "<span>" + (h === 0 ? "\u2013" : h) + "</span><i>" + b2 + "</i></div>";
  }
  captured.banksRow = html;
  captured.bankResult = n === 1
    ? "Thread i reads word i → every bank gets exactly one request → <b class='green'>all 32 words served in 1 cycle</b>. Conflict-free."
    : "Thread i reads word 2·i → every even bank gets two requests → <b class='red'>2-way bank conflict — serialized into 2 cycles</b>. Pad the tile (<code>tile[T][T+1]</code>) to break the pattern.";
  return { hits: hits, html: html };
}
/* ^^^ verbatim ^^^ */

export { renderBanks, captured };
