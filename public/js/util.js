/* Petits utilitaires écrits "vieux navigateur" (ES5, sans addEventListener obligatoire). */
var Util = {
  now: function () {
    return (window.performance && window.performance.now) ? window.performance.now() : new Date().getTime();
  },
  raf: function (cb) {
    var r = window.requestAnimationFrame || window.webkitRequestAnimationFrame || window.mozRequestAnimationFrame;
    if (r) return r.call(window, cb);
    return setTimeout(function () { cb(Util.now()); }, 1000 / 60);
  },
  hasRaf: function () {
    return !!(window.requestAnimationFrame || window.webkitRequestAnimationFrame || window.mozRequestAnimationFrame);
  },
  on: function (el, ev, fn) {
    if (el.addEventListener) el.addEventListener(ev, fn, false);
    else if (el.attachEvent) el.attachEvent('on' + ev, fn);
    else el['on' + ev] = fn;
  },
  setText: function (el, s) {
    if ('textContent' in el) el.textContent = s; else el.innerText = s;
  },
  el: function (tag, attrs, parent) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (!attrs.hasOwnProperty(k)) continue;
      if (k === 'className') e.className = attrs[k];
      else if (k === 'text') Util.setText(e, attrs[k]);
      else if (k === 'style') e.style.cssText = attrs[k];
      else e.setAttribute(k, attrs[k]);
    }
    if (parent) parent.appendChild(e);
    return e;
  },
  pad: function (n, w) { var s = '' + n; while (s.length < w) s = '0' + s; return s; },
  fmtPattern: function (pattern, n) {
    return pattern.replace(/%0(\d)d/, function (m, w) { return Util.pad(n, +w); });
  },
  fmtTime: function (t) {
    if (!t || t < 0 || t !== t) t = 0;
    var m = Math.floor(t / 60), s = Math.floor(t % 60), d = Math.floor((t % 1) * 10);
    return m + ':' + Util.pad(s, 2) + '.' + d;
  },
  human: function (b) {
    if (b > 1024 * 1024) return (b / 1024 / 1024).toFixed(2) + ' Mo';
    if (b > 1024) return (b / 1024).toFixed(0) + ' Ko';
    return b + ' o';
  },
  xhrJson: function (url, cb) {
    var x = new XMLHttpRequest();
    x.open('GET', url, true);
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      if (x.status === 200 || x.status === 0) {
        try { cb(null, JSON.parse(x.responseText)); } catch (e) { cb(e); }
      } else {
        var body = null;
        try { body = JSON.parse(x.responseText); } catch (e) {}
        cb(new Error('HTTP ' + x.status), body);
      }
    };
    x.send(null);
  },
  supports: {
    canvas: (function () {
      try { var c = document.createElement('canvas'); return !!(c.getContext && c.getContext('2d')); } catch (e) { return false; }
    })(),
    webgl: (function () {
      try { var c = document.createElement('canvas'); return !!(c.getContext && (c.getContext('webgl') || c.getContext('experimental-webgl'))); } catch (e) { return false; }
    })(),
    video: (function () { try { return !!document.createElement('video').canPlayType; } catch (e) { return false; } })(),
    audio: (function () { try { return !!document.createElement('audio').canPlayType; } catch (e) { return false; } })(),
    webAudio: !!(window.AudioContext || window.webkitAudioContext),
    typedArrays: !!window.Uint8Array,
    promise: !!window.Promise,
    fetch: !!window.fetch
  },
  canPlay: function (kind, type) {
    try {
      var e = document.createElement(kind);
      if (!e.canPlayType) return 'n/a';
      return e.canPlayType(type) || 'non';
    } catch (err) { return 'erreur'; }
  }
};
