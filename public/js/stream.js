/*
 * Lecteur "URL → jsmpeg" : la vidéo distante est convertie à la volée par /api/stream en segments
 * MPEG-1, reçus au fil de l'eau et enchaînés dans un seul décodeur jsmpeg.
 */
(function () {
  var API = 'api/';
  var $ = function (id) { return document.getElementById(id); };
  var ui = {
    url: $('url'), quality: $('quality'), seg: $('seg'), go: $('go'),
    screen: $('screen'), stage: $('stage'),
    play: $('play'), pause: $('pause'), stop: $('stop'), mute: $('mute'),
    fsA: $('fs-a'), fsC: $('fs-c'), close: $('fs-close'),
    bar: $('bar'), buffered: $('buffered'), played: $('played'), time: $('time'),
    state: $('state'), stats: $('stats'), info: $('info'), log: $('log')
  };
  var lines = [];
  function log(msg) {
    var t = new Date();
    lines.push('[' + Util.pad(t.getMinutes(), 2) + ':' + Util.pad(t.getSeconds(), 2) + '] ' + msg);
    if (lines.length > 14) lines.shift();
    ui.log.innerHTML = lines.join('\n').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>');
  }
  function setState(s) { ui.state.className = 'state st-' + s; Util.setText(ui.state, s); }

  /* ---------- Source jsmpeg personnalisée : enchaîne les segments /api/stream ---------- */
  function SegmentSource(url, options) {
    this.base = url;
    this.o = options;
    this.streaming = false;          // mode "fichier" : jsmpeg joue au rythme des timestamps et attend les données
    this.completed = false;
    this.established = false;
    this.progress = 0;
    this.destination = null;
    this.aborted = false;
    this.pos = options.segFrom || 0; // début du prochain segment (s)
    this.segLen = options.segLen || 120;
    this.duration = options.duration || 0;
    this.bytes = 0;
    this.segments = 0;
    this.inFlight = false;
    this.xhr = null; this.reader = null;
    this.transport = (window.fetch && window.ReadableStream && window.Response && 'body' in Response.prototype) ? 'fetch' : 'xhr';
  }
  SegmentSource.prototype.connect = function (dest) { this.destination = dest; };
  SegmentSource.prototype.start = function () { this.next(); };
  SegmentSource.prototype.resume = function () {};
  SegmentSource.prototype.abort = function () { this.destroy(); };
  SegmentSource.prototype.destroy = function () {
    this.aborted = true;
    try { if (this.xhr) this.xhr.abort(); } catch (e) {}
    try { if (this.reader) this.reader.cancel(); } catch (e) {}
  };
  SegmentSource.prototype.write = function (buf) {
    if (this.aborted) return;
    if (!this.established) { this.established = true; this.progress = 1; if (this.o.onSourceEstablished) this.o.onSourceEstablished(this); }
    this.bytes += buf.byteLength;
    if (this.destination) this.destination.write(buf);
  };
  SegmentSource.prototype.finish = function () {
    this.completed = true;
    if (this.o.onSourceCompleted) this.o.onSourceCompleted(this);
  };
  SegmentSource.prototype.fail = function (msg) {
    if (this.o.onSourceError) this.o.onSourceError(msg);
    this.finish();
  };
  SegmentSource.prototype.next = function () {
    if (this.aborted || this.inFlight) return;
    if (this.duration && this.pos >= this.duration - 0.3) return this.finish();
    var t = this.segLen;
    if (this.duration) t = Math.min(t, this.duration - this.pos);
    var u = this.base + 'stream?url=' + encodeURIComponent(this.o.srcUrl) + '&ss=' + this.pos + '&t=' + t + '&q=' + this.o.quality;
    var self = this, start = this.pos, t0 = Util.now();
    this.pos += t;
    this.inFlight = true;
    if (this.o.onSegmentStart) this.o.onSegmentStart(start, t);
    function done() {
      self.inFlight = false; self.segments++;
      if (self.o.onSegmentEnd) self.o.onSegmentEnd(start, t, (Util.now() - t0) / 1000);
      self.next();
    }
    if (this.transport === 'fetch') this.viaFetch(u, done); else this.viaXhr(u, done);
  };
  SegmentSource.prototype.viaFetch = function (u, done) {
    var self = this;
    fetch(u, { cache: 'no-store' }).then(function (res) {
      if (!res.ok) return res.text().then(function (txt) { self.fail('HTTP ' + res.status + ' : ' + txt); });
      var reader = res.body.getReader();
      self.reader = reader;
      function pump() {
        return reader.read().then(function (r) {
          if (self.aborted) return;
          if (r.done) { self.reader = null; return done(); }
          self.write(r.value.buffer.byteLength === r.value.byteLength ? r.value.buffer : r.value.slice().buffer);
          return pump();
        });
      }
      return pump();
    })['catch'](function (e) { if (!self.aborted) self.fail('fetch : ' + (e && e.message ? e.message : e)); });
  };
  SegmentSource.prototype.viaXhr = function (u, done) {
    // Vieux navigateurs : XHR texte "x-user-defined", on lit responseText au fur et à mesure.
    var self = this, x = new XMLHttpRequest(), read = 0;
    this.xhr = x;
    x.open('GET', u, true);
    if (x.overrideMimeType) x.overrideMimeType('text/plain; charset=x-user-defined');
    function drain() {
      var txt;
      try { txt = x.responseText; } catch (e) { return; } // IE : indisponible avant la fin
      if (!txt || txt.length <= read) return;
      var n = txt.length - read, arr = new Uint8Array(n);
      for (var i = 0; i < n; i++) arr[i] = txt.charCodeAt(read + i) & 255;
      read = txt.length;
      self.write(arr.buffer);
    }
    x.onprogress = drain;
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      self.xhr = null;
      if (self.aborted) return;
      if (x.status === 200) { drain(); done(); }
      else self.fail('HTTP ' + x.status + ' : ' + x.responseText);
    };
    x.onerror = function () { if (!self.aborted) self.fail('erreur réseau XHR'); };
    x.send(null);
  };

  /* ---------- Contrôleur ---------- */
  var player = null, source = null, canvas = null;
  var meta = { url: '', duration: 0, quality: '360', segLen: 120, from: 0 };
  var st = { state: 'idle', muted: false, bufferTimer: null, fsMode: null, stalls: 0, startedAt: 0, firstFrameAt: 0 };

  function makeCanvas() {
    if (canvas) ui.stage.removeChild(canvas);
    canvas = Util.el('canvas', { className: 'fill', width: 640, height: 360 }, ui.stage);
    return canvas;
  }
  function fitCanvas() {
    if (!canvas || !canvas.width) return;
    var s = Math.min(STAGE_W / canvas.width, STAGE_H / canvas.height);
    var w = Math.round(canvas.width * s), h = Math.round(canvas.height * s);
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    canvas.style.marginLeft = Math.round((STAGE_W - w) / 2) + 'px';
    canvas.style.marginTop = Math.round((STAGE_H - h) / 2) + 'px';
  }
  function refit() { fitStage(ui.screen, ui.stage); fitCanvas(); setTimeout(function () { fitStage(ui.screen, ui.stage); fitCanvas(); }, 100); }

  function destroyPlayer() {
    if (st.bufferTimer) { clearInterval(st.bufferTimer); st.bufferTimer = null; }
    if (player) { try { player.destroy(); } catch (e) {} player = null; }
    source = null;
  }

  function bufferedAhead() {
    if (!player || !player.demuxer) return 0;
    return player.demuxer.currentTime - (meta.from + player.currentTime);
  }

  function createPlayer(from) {
    destroyPlayer();
    meta.from = from;
    makeCanvas();
    setState('loading');
    st.startedAt = Util.now(); st.firstFrameAt = 0;
    var opts = {
      source: SegmentSource, canvas: canvas, audio: true, loop: false, autoplay: false,
      srcUrl: meta.url, quality: meta.quality, segFrom: from, segLen: meta.segLen, duration: meta.duration,
      onSourceEstablished: function (s) { source = s; log('premières données reçues après ' + ((Util.now() - st.startedAt) / 1000).toFixed(1) + ' s (transport ' + s.transport + ')'); },
      onSourceCompleted: function () { log('tous les segments reçus'); },
      onSourceError: function (msg) { log('ERREUR flux : ' + msg); setState('error'); },
      onSegmentStart: function (s, t) { log('segment ' + Util.fmtTime(s) + ' → ' + Util.fmtTime(s + t) + ' demandé'); },
      onSegmentEnd: function (s, t, secs) { log('segment ' + Util.fmtTime(s) + ' reçu en ' + secs.toFixed(1) + ' s (x' + (t / secs).toFixed(1) + ' temps réel)'); },
      onPlay: function () { setState('playing'); },
      onPause: function () { if (st.state !== 'buffering' && st.state !== 'stopped') setState('paused'); },
      onEnded: function () { setState('ended'); log('fin'); },
      onStalled: function () { onStall(); },
      onVideoDecode: function () { if (!st.firstFrameAt) { st.firstFrameAt = Util.now(); log('première image après ' + ((st.firstFrameAt - st.startedAt) / 1000).toFixed(1) + ' s'); fitCanvas(); } }
    };
    player = new JSMpeg.Player(API, opts);
    player.volume = st.muted ? 0 : 1;
    source = player.source;
    log('décodeur ' + (player.wasmModule ? 'WASM' : 'JavaScript') + ' · rendu ' + (player.renderer && player.renderer.constructor === JSMpeg.Renderer.WebGL ? 'WebGL' : 'canvas 2D') + ' · audio ' + (player.audio ? 'oui' : 'non'));
    waitBuffer(2);
  }

  function waitBuffer(seconds) {
    if (st.bufferTimer) clearInterval(st.bufferTimer);
    setState('buffering');
    st.bufferTimer = setInterval(function () {
      if (!player) return;
      var ahead = bufferedAhead();
      var done = source && source.completed;
      if (ahead >= seconds || (done && ahead > 0.1)) {
        clearInterval(st.bufferTimer); st.bufferTimer = null;
        player.play();
      }
    }, 100);
  }
  function onStall() {
    if (!player || (source && source.completed)) return;
    if (st.state === 'buffering') return;
    st.stalls++;
    log('données en retard, mise en tampon (' + st.stalls + ')');
    player.pause();
    waitBuffer(3);
  }

  function fmtSecs(s) { var m = Math.floor(s / 60), r = Math.floor(s % 60); return m + ':' + Util.pad(r, 2); }

  function updateUi() {
    if (!player) return;
    var cur = meta.from + (player.currentTime || 0);
    var end = source ? Math.min(meta.duration || Infinity, source.pos) : cur;
    var buffEnd = player.demuxer ? player.demuxer.currentTime : cur;
    if (meta.duration) {
      ui.played.style.width = Math.min(100, cur / meta.duration * 100) + '%';
      ui.buffered.style.width = Math.min(100, buffEnd / meta.duration * 100) + '%';
    }
    Util.setText(ui.time, fmtSecs(cur) + ' / ' + fmtSecs(meta.duration));
    Util.setText(ui.stats, 'reçu ' + Util.human(source ? source.bytes : 0) + ' · segments ' + (source ? source.segments : 0) +
      ' · tampon ' + Math.max(0, bufferedAhead()).toFixed(1) + ' s · attentes ' + st.stalls +
      (canvas ? ' · ' + canvas.width + 'x' + canvas.height : '') + (st.muted ? ' · muet' : ''));
  }
  setInterval(updateUi, 250);

  /* ---------- Actions ---------- */
  function start() {
    var url = ui.url.value.replace(/^\s+|\s+$/g, '');
    if (!url) { log('entre une URL'); return; }
    meta.url = url; meta.quality = ui.quality.value; meta.segLen = +ui.seg.value; meta.duration = 0;
    st.stalls = 0;
    destroyPlayer();
    setState('probing');
    log('analyse de ' + url + ' …');
    Util.setText(ui.info, 'analyse en cours…');
    Util.xhrJson(API + 'probe?url=' + encodeURIComponent(url), function (err, p) {
      if (err || !p || !p.ok) {
        var msg = p && p.error ? p.error : (err ? err.message : 'inconnu');
        log('ERREUR analyse : ' + msg + (p && p.raw ? ' — ' + p.raw : ''));
        Util.setText(ui.info, 'impossible de lire cette URL : ' + msg);
        setState('error');
        return;
      }
      meta.duration = p.duration;
      Util.setText(ui.info, 'durée ' + fmtSecs(p.duration) + ' · vidéo : ' + (p.video || '?') + ' · audio : ' + (p.audio || 'aucun'));
      log('durée ' + fmtSecs(p.duration) + ', conversion en ' + meta.quality + 'p par segments de ' + meta.segLen + ' s');
      createPlayer(0);
    });
  }
  Util.on(ui.go, 'click', start);
  Util.on(ui.url, 'keydown', function (e) { e = e || window.event; if (e.keyCode === 13) start(); });
  Util.on(ui.play, 'click', function () {
    if (!player) { if (meta.url && meta.duration) createPlayer(meta.from); else start(); return; }
    if (st.state === 'paused' || st.state === 'ended') player.play();
  });
  Util.on(ui.pause, 'click', function () { if (player) { if (st.bufferTimer) { clearInterval(st.bufferTimer); st.bufferTimer = null; } player.pause(); setState('paused'); } });
  Util.on(ui.stop, 'click', function () { destroyPlayer(); setState('stopped'); meta.from = 0; ui.played.style.width = '0'; ui.buffered.style.width = '0'; log('stop'); });
  Util.on(ui.mute, 'click', function () {
    st.muted = !st.muted;
    if (player) player.volume = st.muted ? 0 : 1;
    Util.setText(ui.mute, st.muted ? '🔇 Son' : '🔊 Muet');
  });
  Util.on(ui.bar, 'click', function (e) {
    if (!meta.duration || !meta.url) return;
    e = e || window.event;
    var rect = ui.bar.getBoundingClientRect();
    var x = (e.clientX || 0) - rect.left;
    var target = Math.max(0, Math.min(meta.duration - 1, x / rect.width * meta.duration));
    log('saut à ' + fmtSecs(target) + ' : nouvelle chaîne de segments');
    createPlayer(Math.floor(target));
  });

  /* ---------- Plein écran (A : API, C : CSS fixe) ---------- */
  function leaveFs() {
    if (!st.fsMode) return;
    st.fsMode = null;
    ui.screen.className = 'screen';
    document.body.className = document.body.className.replace(/\s*has-fs/g, '');
    refit();
  }
  Util.on(ui.fsA, 'click', function () {
    FS.request(ui.screen, function (e) {
      if (e) { log('plein écran API refusé : ' + (e.message || e)); return; }
      st.fsMode = 'A'; ui.screen.className = 'screen fs-api'; refit();
    });
  });
  Util.on(ui.fsC, 'click', function () {
    st.fsMode = 'C'; ui.screen.className = 'screen fs-fixed'; document.body.className += ' has-fs'; refit();
    setTimeout(function () { try { window.scrollTo(0, 1); } catch (e) {} }, 100);
  });
  Util.on(ui.close, 'click', function () { FS.exit(); leaveFs(); });
  FS.onChange(function () { if (!FS.element() && st.fsMode === 'A') leaveFs(); refit(); });
  Util.on(document, 'keydown', function (e) { e = e || window.event; if (e.keyCode === 27 && st.fsMode === 'C') leaveFs(); });
  Util.on(window, 'resize', refit);

  /* ---------- Init ---------- */
  var q = /[?&]url=([^&]+)/.exec(window.location.search);
  if (q) ui.url.value = decodeURIComponent(q[1]);
  Util.setText(ui.info, 'Navigateur : ' + navigator.userAgent + ' · transport ' + ((window.fetch && window.ReadableStream) ? 'fetch (flux)' : 'XHR progressif') + ' · ' + FS.describe());
  refit();
  if (/[?&]auto/.test(window.location.search)) setTimeout(start, 500);
})();
