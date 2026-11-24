/**
 * Glossary + self-check for the 2D reference page.
 *
 * The filter and quiz models are DOM-free. The small DOM adapters below are
 * registered through the standard initPage/component lifecycle; all prose,
 * answer keys, and displayed totals come from engine/data/glossary-data.js.
 */
import { TERMS, QUIZ } from '../data/glossary-data.js';
import { PALETTE } from '../palette.js';
import { onReducedMotionChange } from '../boot.js';
import { initPage, registerComponent } from './core.js';
import { focusIn, layoutShift, morph } from './motion.js';

export const CATEGORIES = Object.freeze({
  sw: { label: 'Software', color: PALETTE.green },
  hw: { label: 'Hardware', color: PALETTE.amber },
  mem: { label: 'Memory', color: PALETTE.cyan },
  exec: { label: 'Execution', color: PALETTE.magenta },
  perf: { label: 'Performance', color: PALETTE.violet },
});

/** Filter by category AND a case-insensitive term/definition/detail query. */
export function filterTerms(terms, { query = '', category = 'all' } = {}) {
  const needles = String(query).trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return terms.filter((entry) => {
    if (category !== 'all' && entry.c !== category) return false;
    if (!needles.length) return true;
    const haystack = [entry.t, entry.d, entry.x]
      .join(' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&[a-z]+;/gi, ' ')
      .toLocaleLowerCase();
    return needles.every((needle) => haystack.includes(needle));
  });
}

function shuffled(items, random) {
  const result = items.slice();
  for (let index = result.length - 1; index > 0; index--) {
    const sample = Number(random());
    const unit = Number.isFinite(sample) ? Math.max(0, Math.min(0.9999999999999999, sample)) : 0;
    const other = Math.floor(unit * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

/** One-question-at-a-time state machine; every order entry is a source index. */
export function createQuizModel(questions, { random = Math.random } = {}) {
  if (!Array.isArray(questions) || questions.length === 0) {
    throw new Error('The quiz requires at least one question.');
  }

  const state = {
    order: [],
    current: 0,
    score: 0,
    missed: [],
    answered: false,
    selected: null,
    complete: false,
  };

  function start(order) {
    state.order = shuffled(order, random);
    state.current = 0;
    state.score = 0;
    state.missed = [];
    state.answered = false;
    state.selected = null;
    state.complete = false;
  }

  start(questions.map((_, index) => index));

  return {
    get order() { return state.order.slice(); },
    get question() {
      return state.complete ? null : questions[state.order[state.current]];
    },
    get questionNumber() { return state.complete ? state.order.length : state.current + 1; },
    get total() { return state.order.length; },
    get score() { return state.score; },
    get missed() { return state.missed.slice(); },
    get answered() { return state.answered; },
    get selected() { return state.selected; },
    get complete() { return state.complete; },

    answer(optionIndex) {
      if (state.complete || state.answered) return false;
      const item = questions[state.order[state.current]];
      if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= item.opts.length) {
        return false;
      }
      state.answered = true;
      state.selected = optionIndex;
      if (optionIndex === item.a) {
        state.score += 1;
      } else {
        state.missed.push(state.order[state.current]);
      }
      return true;
    },

    next() {
      if (state.complete || !state.answered) return false;
      if (state.current === state.order.length - 1) {
        state.complete = true;
        return true;
      }
      state.current += 1;
      state.answered = false;
      state.selected = null;
      return true;
    },

    restart() {
      start(questions.map((_, index) => index));
    },

    retryMissed() {
      if (!state.complete || state.missed.length === 0) return false;
      start(state.missed);
      return true;
    },
  };
}

/** Concepts whose chapters own the full explanation (architecture §6.5). */
export const CANONICAL_TOPICS = Object.freeze({
  warp: { owner: 'execution', href: 'execution.html#scheduler' },
  'register file': { owner: 'hardware', href: 'hardware.html' },
  occupancy: { owner: 'hardware', href: 'hardware.html' },
  'CPU / host': { owner: 'software', href: 'software.html' },
  device: { owner: 'software', href: 'software.html' },
  PCIe: { owner: 'software', href: 'software.html' },
  'traffic (global)': { owner: 'memory', href: 'memory.html' },
  coalescing: { owner: 'memory', href: 'memory.html#coal' },
  grid: { owner: 'software', href: 'software.html#grid' },
  gridDim: { owner: 'software', href: 'software.html#grid' },
});

/** Return source detail verbatim, or null when the card only links onward. */
export function termDetail(term) {
  return CANONICAL_TOPICS[term.t] ? null : term.x;
}

/* ------------------------------------------------------------------ *
 * DOM adapters
 * ------------------------------------------------------------------ */

function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function setMorphismContext(ctx, el, stateName) {
  const apply = (reduced) => morph(el, stateName, { duration: 220, reducedMotion: reduced });
  apply(ctx.reducedMotion);
  return (reduced) => apply(reduced);
}

function initChapterProgress(el) {
  const fill = el.querySelector('[data-progress-fill]');
  if (!fill) return;
  let frame = 0;
  const update = () => {
    frame = 0;
    const doc = el.ownerDocument.documentElement;
    const distance = Math.max(0, doc.scrollHeight - el.ownerDocument.defaultView.innerHeight);
    const scroll = el.ownerDocument.defaultView.scrollY || doc.scrollTop || 0;
    const percent = distance === 0 ? 100 : Math.min(100, Math.max(0, scroll / distance * 100));
    fill.style.width = `${percent}%`;
    el.setAttribute('aria-valuenow', String(Math.round(percent)));
  };
  const schedule = () => {
    if (!frame) frame = el.ownerDocument.defaultView.requestAnimationFrame(update);
  };
  el.ownerDocument.defaultView.addEventListener('scroll', schedule, { passive: true });
  el.ownerDocument.defaultView.addEventListener('resize', schedule);
  update();
}

function initStatPanel(el, ctx) {
  const doc = el.ownerDocument;
  const input = el.querySelector('[data-term-search]');
  const filters = el.querySelector('[data-term-filters]');
  const grid = el.querySelector('[data-term-grid]');
  const count = el.querySelector('[data-filter-count]');
  const empty = el.querySelector('[data-filter-empty]');
  if (!input || !filters || !grid || !count || !empty) return;

  let category = 'all';
  const cards = [];

  function applyFilter() {
    const visible = filterTerms(TERMS, { query: input.value, category });
    const visibleSet = new Set(visible);
    for (const card of cards) card.el.hidden = !visibleSet.has(card.term);
    count.textContent = visible.length === TERMS.length
      ? `${TERMS.length} terms`
      : `${visible.length} of ${TERMS.length} terms`;
    empty.hidden = visible.length !== 0;
    grid.hidden = visible.length === 0;
    layoutShift(grid, 'glossary-filtered', { duration: 240, reducedMotion: ctx.reducedMotion });
  }

  const all = element(doc, 'button', 'glossary-filter', 'All');
  all.type = 'button';
  all.dataset.category = 'all';
  all.setAttribute('aria-pressed', 'true');
  filters.appendChild(all);
  for (const [key, meta] of Object.entries(CATEGORIES)) {
    const button = element(doc, 'button', 'glossary-filter', meta.label);
    button.type = 'button';
    button.dataset.category = key;
    button.setAttribute('aria-pressed', 'false');
    button.style.setProperty('--filter-color', meta.color);
    filters.appendChild(button);
  }
  filters.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-category]');
    if (!button) return;
    category = button.dataset.category;
    for (const candidate of filters.querySelectorAll('button[data-category]')) {
      candidate.setAttribute('aria-pressed', String(candidate === button));
    }
    applyFilter();
  });

  TERMS.forEach((term, index) => {
    const meta = CATEGORIES[term.c];
    const card = element(doc, 'article', 'two-d-stat-card glossary-term');
    card.style.setProperty('--term-color', meta.color);
    card.dataset.category = term.c;

    const toggle = element(doc, 'button', 'glossary-term-toggle');
    toggle.type = 'button';
    const detailId = `term-${index}-detail`;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', detailId);

    const heading = element(doc, 'span', 'glossary-term-heading');
    const title = element(doc, term.code ? 'code' : 'span', 'glossary-term-title');
    title.textContent = term.t;
    heading.appendChild(title);
    const badge = element(doc, 'span', 'glossary-term-category', meta.label);
    const chevron = element(doc, 'span', 'glossary-term-chevron', '+');
    chevron.setAttribute('aria-hidden', 'true');
    toggle.append(heading, badge, chevron);

    const definition = element(doc, 'p', 'glossary-term-definition');
    definition.innerHTML = term.d;
    const detail = element(doc, 'div', 'glossary-term-detail');
    detail.id = detailId;
    detail.hidden = true;
    const canonical = CANONICAL_TOPICS[term.t];
    const sourceDetail = termDetail(term);
    if (sourceDetail != null) {
      const explanation = element(doc, 'p', 'glossary-term-explanation');
      explanation.innerHTML = sourceDetail;
      detail.appendChild(explanation);
    }
    if (canonical || term.lk) {
      const label = canonical ? `Open ${canonical.owner} chapter` : `Explore: ${term.ln}`;
      const link = element(doc, 'a', 'glossary-term-link', label);
      link.href = canonical ? canonical.href : term.lk;
      if (canonical) link.dataset.canonicalOwner = canonical.owner;
      detail.appendChild(link);
    }

    const updateMotion = setMorphismContext(ctx, card, 'collapsed');
    toggle.addEventListener('click', () => {
      const expanded = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(expanded));
      detail.hidden = !expanded;
      chevron.textContent = expanded ? '−' : '+';
      morph(card, expanded ? 'expanded' : 'collapsed', {
        duration: 220,
        reducedMotion: ctx.reducedMotion,
      });
    });
    onReducedMotionChange(updateMotion);

    card.append(toggle, definition, detail);
    grid.appendChild(card);
    cards.push({ el: card, term });
  });

  input.addEventListener('input', applyFilter);
  doc.addEventListener('keydown', (event) => {
    const target = event.target;
    if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey ||
        target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    event.preventDefault();
    input.focus();
  });
  applyFilter();
}

function initChapterQuiz(el, ctx) {
  const doc = el.ownerDocument;
  const stage = el.querySelector('[data-quiz-stage]');
  const feedback = el.querySelector('[data-td-feedback]');
  const nextButton = el.querySelector('[data-quiz-next]');
  const restartButton = el.querySelector('[data-quiz-restart]');
  const position = el.querySelector('[data-quiz-position]');
  const score = el.querySelector('[data-quiz-score]');
  const progress = el.querySelector('[data-quiz-progress]');
  const fill = el.querySelector('[data-quiz-progress-fill]');
  if (!stage || !feedback || !nextButton || !restartButton || !position || !score || !progress || !fill) return;

  const model = createQuizModel(QUIZ);
  let card = null;
  let updateMotion = () => {};

  function updateTransport(answered = 0) {
    const completed = model.complete ? model.total : model.questionNumber - 1 + answered;
    const percent = completed / model.total * 100;
    fill.style.width = `${percent}%`;
    progress.setAttribute('aria-valuenow', String(completed));
    progress.setAttribute('aria-valuemax', String(model.total));
    position.textContent = model.complete ? 'Complete' : `Question ${model.questionNumber} / ${model.total}`;
    score.textContent = `${model.score} correct`;
    nextButton.hidden = !model.answered || model.complete;
    nextButton.textContent = model.questionNumber === model.total ? 'See results' : 'Next question';
  }

  function respond(optionIndex) {
    if (!model.answer(optionIndex)) return;
    const item = model.question;
    const correct = optionIndex === item.a;
    for (const button of card.querySelectorAll('[data-option-index]')) {
      const index = Number(button.dataset.optionIndex);
      button.disabled = true;
      if (index === item.a) button.classList.add('is-correct');
      if (index === optionIndex && !correct) button.classList.add('is-wrong');
      button.setAttribute('aria-pressed', String(index === optionIndex));
    }
    feedback.replaceChildren();
    const verdict = element(doc, 'strong', '', correct ? 'Correct. ' : 'Not quite. ');
    const explanation = element(doc, 'span');
    explanation.innerHTML = item.why;
    feedback.append(verdict, explanation);
    feedback.classList.add(correct ? 'is-correct' : 'is-wrong');
    feedback.classList.remove(correct ? 'is-wrong' : 'is-correct');
    morph(card, correct ? 'correct' : 'wrong', { duration: 220, reducedMotion: ctx.reducedMotion });
    updateTransport(1);
  }

  function renderQuestion() {
    const item = model.question;
    stage.replaceChildren();
    feedback.replaceChildren();
    feedback.textContent = 'Choose an answer for immediate feedback.';
    feedback.classList.remove('is-correct', 'is-wrong');
    feedback.hidden = false;
    nextButton.hidden = true;

    card = element(doc, 'article', 'two-d-quiz-card glossary-quiz-question');
    card.setAttribute('aria-labelledby', 'quiz-question-title');
    const heading = element(doc, 'h3', 'two-d-quiz-q glossary-quiz-title');
    heading.id = 'quiz-question-title';
    heading.innerHTML = item.q;
    const options = element(doc, 'div', 'glossary-quiz-options');
    options.setAttribute('role', 'group');
    options.setAttribute('aria-label', 'Answer choices');
    item.opts.forEach((option, index) => {
      const button = element(doc, 'button', 'two-d-quiz-opt');
      button.type = 'button';
      button.dataset.optionIndex = String(index);
      button.setAttribute('aria-pressed', 'false');
      const marker = element(doc, 'span', 'glossary-option-marker', String.fromCharCode(65 + index));
      marker.setAttribute('aria-hidden', 'true');
      const label = element(doc, 'span', 'glossary-option-label');
      label.innerHTML = option;
      button.append(marker, label);
      button.addEventListener('click', () => respond(index));
      options.appendChild(button);
    });
    card.append(heading, options);
    stage.appendChild(card);
    updateMotion = setMorphismContext(ctx, card, 'ready');
    updateTransport();
  }

  function renderResults() {
    stage.replaceChildren();
    nextButton.hidden = true;
    feedback.hidden = true;
    const results = element(doc, 'article', 'two-d-quiz-card glossary-quiz-results');
    results.setAttribute('aria-labelledby', 'quiz-results-title');
    const kicker = element(doc, 'p', 'glossary-result-kicker', 'Run complete');
    const heading = element(doc, 'h3', 'glossary-result-title', 'Your self-check score');
    heading.id = 'quiz-results-title';
    const result = element(doc, 'p', 'glossary-result-score');
    result.append(element(doc, 'span', '', String(model.score)));
    result.append(element(doc, 'small', '', ` / ${model.total}`));
    const correctLabel = element(doc, 'p', 'glossary-result-label', 'correct answers');
    const actions = element(doc, 'div', 'two-d-controls glossary-result-actions');
    if (model.missed.length) {
      const retry = element(doc, 'button', '', `Retry ${model.missed.length} missed`);
      retry.type = 'button';
      retry.dataset.quizRetry = '';
      retry.addEventListener('click', () => {
        if (model.retryMissed()) renderQuestion();
      });
      actions.appendChild(retry);
    }
    const again = element(doc, 'button', '', 'Shuffle all & restart');
    again.type = 'button';
    again.addEventListener('click', () => {
      model.restart();
      renderQuestion();
    });
    const glossaryLink = element(doc, 'a', 'glossary-result-link', 'Back to the glossary');
    glossaryLink.href = '#glossary';
    actions.append(again, glossaryLink);
    results.append(kicker, heading, result, correctLabel, actions);
    stage.appendChild(results);
    card = results;
    updateMotion = setMorphismContext(ctx, results, 'complete');
    updateTransport(model.total);
  }

  nextButton.addEventListener('click', () => {
    if (!model.next()) return;
    if (model.complete) renderResults();
    else renderQuestion();
  });
  restartButton.addEventListener('click', () => {
    model.restart();
    renderQuestion();
  });
  onReducedMotionChange((reduced) => updateMotion(reduced));
  renderQuestion();
}

/** Register the page's three declarative components (safe in Node). */
export function registerGlossaryComponents() {
  registerComponent('chapter-progress', initChapterProgress);
  registerComponent('stat-panel', initStatPanel);
  registerComponent('chapter-quiz', initChapterQuiz);
}

/** Browser entry point. Importing this module remains DOM-safe. */
export function initGlossaryPage() {
  if (typeof document === 'undefined') return null;
  for (const node of document.querySelectorAll('[data-term-count]')) {
    node.textContent = String(TERMS.length);
  }
  for (const node of document.querySelectorAll('[data-quiz-count]')) {
    node.textContent = String(QUIZ.length);
  }

  registerGlossaryComponents();
  const page = initPage();
  page.scanComponents(document);

  const hero = document.querySelector('[data-hero-entry]');
  if (hero) focusIn(hero, { threshold: 0.05, reducedMotion: page.reducedMotion });
  for (const section of document.querySelectorAll('[data-td-section]')) {
    focusIn(section, { threshold: 0.02, reducedMotion: page.reducedMotion });
  }
  page.onMotionPref((reduced) => {
    const targets = document.querySelectorAll('[data-hero-entry], [data-td-section]');
    for (const target of targets) {
      target.classList.toggle('two-d-reduced', reduced);
      if (reduced) target.classList.add('two-d-in');
    }
  });
  return page;
}
