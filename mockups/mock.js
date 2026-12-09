/* shared behaviour for the mockups: mounts the board, wires the board on/off toggle (?board=off starts hidden) */
(function () {
  const mount = document.getElementById('board');
  if (mount) mount.innerHTML = SGMock.board(JSON.parse(mount.dataset.opts || '{}'));
  const t = document.getElementById('boardToggle');
  const set = on => { document.body.classList.toggle('board-off', !on); if (t) { t.setAttribute('aria-pressed', on ? 'true' : 'false'); const l = t.querySelector('.lbl'); if (l) l.textContent = 'BOARD ' + (on ? 'ON' : 'OFF'); } };
  if (t) t.addEventListener('click', () => set(document.body.classList.contains('board-off')));
  set(!/[?&]board=off/.test(location.search));
})();
