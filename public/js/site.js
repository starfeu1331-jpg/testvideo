/* Version simplifiée d'un site : /api/page donne vidéos et liens, stream.js lit la vidéo dans le canvas. */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var request = 0;
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function play(v) {
    $('player').style.display = 'block';
    $('url').value = v.src;
    $('go').click();
    window.scrollTo(0, 0);
  }
  function load(url) {
    var id = ++request;
    $('address').value = url;
    $('stop').click();
    $('player').style.display = 'none';
    clear($('videos')); clear($('items'));
    Util.setText($('title'), ''); Util.setText($('text'), ''); Util.setText($('note'), 'Lecture du site…');
    Util.xhrJson('api/page?url=' + encodeURIComponent(url), function (err, p) {
      if (id !== request) return;
      if (err || !p || !p.ok) { Util.setText($('note'), 'Impossible d\'ouvrir ce site : ' + (p && p.error ? p.error : err ? err.message : 'inconnu')); return; }
      Util.setText($('title'), p.title); Util.setText($('text'), p.text || ''); Util.setText($('note'), p.note || '');
      var i;
      for (i = 0; i < p.videos.length; i++) (function (v) {
        Util.on(Util.el('button', { className: 'vid', type: 'button', text: '▶ ' + v.label }, $('videos')), 'click', function () { play(v); });
      })(p.videos[i]);
      for (i = 0; i < p.items.length; i++) {
        var it = p.items[i], a = Util.el('a', { className: 'item', href: '#' + it.url }, $('items'));
        if (it.image) Util.el('div', { className: 'pic' }, a).style.backgroundImage = 'url("' + it.image.replace(/["\\\n]/g, encodeURIComponent) + '")';
        Util.el('div', { className: 't', text: it.title }, a);
      }
    });
  }
  function fromHash() { var u = window.location.href.split('#').slice(1).join('#'); if (u) load(u); }
  function open() {
    var u = $('address').value.replace(/^\s+|\s+$/g, '');
    if (!u) return;
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    if (window.location.href.split('#').slice(1).join('#') === u) load(u); else window.location.hash = u;
  }
  Util.on($('open'), 'click', open);
  Util.on($('address'), 'keydown', function (e) { e = e || window.event; if (e.keyCode === 13) open(); });
  Util.on(window, 'hashchange', fromHash);
  fromHash();
})();
