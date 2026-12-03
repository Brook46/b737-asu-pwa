// lessonui.js — small helpers shared by the Discover lessons.

/**
 * Moves a lesson's Play button, and the quick buttons that act on the same
 * animation (Today, Full Moon…), to a slim row just above the lesson's picture, so
 * you can play, pause and jump without scrolling down to the controls. The same
 * button elements move, so each lesson's click handlers keep working.
 *   buttonSel   the Play button
 *   also        selectors of the other buttons to bring along, in order
 *   before      the row is inserted before this element (the picture)
 */
export function liftPlay(root, buttonSel, { before, also = [] } = {}) {
  const btn = root.querySelector(buttonSel);
  const anchor = before && root.querySelector(before);
  if (!btn || !anchor) return;
  btn.classList.add('play-top');
  const row = document.createElement('div');
  row.className = 'play-row';
  row.appendChild(btn);
  for (const sel of also) {
    const extra = root.querySelector(sel);
    if (extra) row.appendChild(extra);
  }
  anchor.parentNode.insertBefore(row, anchor);
  // The old button group is empty now; remove it so it leaves no gap.
  root.querySelectorAll('.lesson-buttons').forEach((g) => { if (!g.children.length) g.remove(); });
}

// ---------------------------------------------------------------------------
// Landscape: a screen turned sideways gets two columns, not a tall page.
// ---------------------------------------------------------------------------
export const isWide = () => window.innerWidth > window.innerHeight && window.innerWidth >= 560;

const PICTURES = 'canvas, .lesson-cap, #season-now, .surface-stage, .play-row, .surface-tabs, .lesson-row, .lesson-label, .lesson-cards, .size-nav, .size-dots, .lesson-buttons';

/**
 * Sideways, a lesson's pictures and controls go in a left column and its words in
 * a right one; upright they return to their own order. The same elements move,
 * so each lesson's handlers keep working.
 */
export function arrangeLesson(root) {
  if (!root || root.classList.contains('zoom-mode')) return;
  const wide = isWide(), split = root.classList.contains('split');
  if (wide && !split && root.children.length) {
    const left = document.createElement('div'), right = document.createElement('div');
    left.className = 'lesson-col lesson-pics';
    right.className = 'lesson-col lesson-words';
    [...root.children].forEach((el, i) => {
      el.dataset.order = i;
      (el.matches(PICTURES) || el.querySelector(':scope > canvas') ? left : right).appendChild(el);
    });
    root.append(left, right);
    root.classList.add('split');
  } else if (!wide && split) {
    const kids = [...root.querySelectorAll(':scope > .lesson-col > *')].sort((a, b) => a.dataset.order - b.dataset.order);
    root.replaceChildren(...kids);
    root.classList.remove('split');
  }
}

/** Wraps a full-screen view's picture and everything after it, so they can sit side by side. */
export function pairWithSide(view) {
  const stage = view.querySelector('.mv-stage');
  const body = document.createElement('div'), side = document.createElement('div');
  body.className = 'mv-body';
  side.className = 'mv-side';
  stage.parentNode.insertBefore(body, stage);
  while (body.nextSibling && body.nextSibling !== stage) body.nextSibling.remove();
  body.appendChild(stage);
  while (body.nextSibling) side.appendChild(body.nextSibling);
  body.appendChild(side);
}
