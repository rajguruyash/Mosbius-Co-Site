/* The menu in the top bar. It is a <details>, so it opens and closes without this file;
 * this only closes it again after a choice, a click elsewhere or the Escape key. */
(function () {
  'use strict';
  var menu = document.querySelector('.menu');
  if (!menu) return;
  var button = menu.querySelector('summary');
  function close() { menu.open = false; }
  menu.querySelector('.menu-panel').addEventListener('click', function (e) { if (e.target.closest('a')) close(); });
  document.addEventListener('pointerdown', function (e) { if (menu.open && !menu.contains(e.target)) close(); });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !menu.open) return;
    var inside = menu.contains(document.activeElement);
    close();
    if (inside) button.focus();
  });
  menu.addEventListener('focusout', function (e) { if (e.relatedTarget && !menu.contains(e.relatedTarget)) close(); });
})();
