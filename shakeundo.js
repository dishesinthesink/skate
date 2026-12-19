/* v0.8.1: keep iOS "Shake to Undo" from popping up while the phone is being tossed.
 * iOS offers "Undo Typing" on a shake when the page has text-editing undo history (the user typed in an <input>/<textarea>/
 * contenteditable). A web page cannot switch the OS feature off, but it can avoid leaving text fields focused, mounted or selected
 * during play, and refuse undo/redo edits while playing:
 *  - SG.shakeUndo.release(): blur a focused text field / select, clear text selections (page + inside inputs), and drop the
 *    Lab's temporary copy <textarea> if one was left behind. Called on free-skate START, on every overlay open/close (nav.js),
 *    when a S.K.A.T.E. match starts / countdown starts, when the page is hidden, and when the keyboard closes.
 *  - beforeinput historyUndo / historyRedo is cancelled while play is active (free skate running, or a S.K.A.T.E. countdown /
 *    recording window), unless the user is actually typing in a text field at that moment. */
(function () {
  'use strict';
  const SG = window.SG || (window.SG = {});
  const TEXT_INPUT_TYPES = /^(text|search|email|url|tel|password|number|date|datetime-local|month|week|time|)$/i;
  let released = 0, blocked = 0;

  function isTextField(el) {
    if (!el || el === document.body) return false;
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'textarea') return true;
    if (tag === 'input') return TEXT_INPUT_TYPES.test(el.getAttribute('type') || '');
    return !!el.isContentEditable;
  }
  const isEditable = el => isTextField(el) || (el && (el.tagName || '').toLowerCase() === 'select');

  function clearSelection() {
    try { const s = window.getSelection && window.getSelection(); if (s && s.rangeCount) s.removeAllRanges(); } catch (e) { /* ignore */ }
  }

  // blur + unmount-prep for one field: blur first, drop its inner selection
  function releaseField(el) {
    if (!el) return;
    try { if (typeof el.setSelectionRange === 'function') el.setSelectionRange(0, 0); } catch (e) { /* ignore */ }
    try { if (document.activeElement === el && el.blur) el.blur(); } catch (e) { /* ignore */ }
  }

  function release(reason) {
    released++;
    const a = document.activeElement;
    if (isEditable(a)) releaseField(a);
    clearSelection();
    // temporary copy helper from lab.js copyText (normally removed right away)
    document.querySelectorAll('textarea[data-sg-copy]').forEach(t => { releaseField(t); t.remove(); });
    return reason || true;
  }

  // play is active: free skate running, or S.K.A.T.E. counting down / recording
  function playActive() {
    try {
      const app = window.SGApp;
      const ui = window.SGSkateUI;
      if (ui && ui.isOpen && ui.isOpen()) { const p = ui.phase(); if (p === 'countdown' || p === 'recording') return true; }
      return !!(app && app.isRunning && app.isRunning());
    } catch (e) { return false; }
  }

  document.addEventListener('beforeinput', e => {
    if (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo') return;
    if (!playActive()) return;
    if (isTextField(document.activeElement)) return;       // genuinely typing: leave editing alone
    blocked++;
    if (e.cancelable) e.preventDefault();
  }, true);

  // free-skate START
  document.addEventListener('sg-started', () => release('start'));
  // page hidden / restored (switching apps, locking)
  document.addEventListener('visibilitychange', () => { if (document.hidden) release('hidden'); });
  // keyboard closed: if a text field somehow kept focus, let it go
  if (window.visualViewport) {
    let kbOpen = false;
    window.visualViewport.addEventListener('resize', () => {
      const open = window.visualViewport.height < window.innerHeight * 0.8;
      if (kbOpen && !open && playActive()) release('keyboard-closed');
      kbOpen = open;
    });
  }

  SG.shakeUndo = { release, releaseField, clearSelection, isTextField, playActive, stats: () => ({ released, blocked }) };
})();
