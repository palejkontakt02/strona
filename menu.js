/* Menu na telefonie. Osobny, prosty plik: działa nawet wtedy, gdy reszta skryptów strony nie zadziała. */
(function () {
  var nav = document.querySelector('.nav');
  var toggle = document.getElementById('nav-toggle');
  var links = document.getElementById('nav-links');
  if (!nav || !toggle || !links) return;

  function isOpen() {
    return (' ' + nav.className + ' ').indexOf(' open ') !== -1;
  }
  function setOpen(open) {
    var cls = (' ' + nav.className + ' ').replace(' open ', ' ').replace(/^\s+|\s+$/g, '');
    nav.className = open ? (cls + ' open').replace(/^\s+/, '') : cls;
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.setAttribute('aria-label', open ? 'Zamknij menu' : 'Menu');
  }

  toggle.addEventListener('click', function (e) {
    if (e && e.preventDefault) e.preventDefault();
    setOpen(!isOpen());
  }, false);

  links.addEventListener('click', function (e) {
    var el = e.target;
    while (el && el !== links) {
      if (el.tagName === 'A') { setOpen(false); return; }
      el = el.parentNode;
    }
  }, false);

  document.addEventListener('keydown', function (e) {
    if ((e.key === 'Escape' || e.keyCode === 27) && isOpen()) {
      setOpen(false);
      toggle.focus();
    }
  }, false);

  window.addEventListener('resize', function () {
    if (window.innerWidth > 900 && isOpen()) setOpen(false);
  }, false);
})();
