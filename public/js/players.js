/*
 * Tous les lecteurs partagent la même interface :
 *   play(), pause(), stop(), toggleMute(), getInfo() -> { state, time, duration, extra }
 *   onStatus(fn) : messages texte (événements, erreurs)
 * Écrit en ES5 volontairement (vieux navigateurs).
 */

/* ---------- Piste audio séparée (<audio>), utilisée par les lecteurs image par image ---------- */
function AudioTrack(sources, log) {
  this.log = log;
  this.el = null;
  this.ok = false;        // décodable et lisible
  this.blocked = false;   // play() refusé (autoplay policy)
  this.muted = false;
  if (!Util.supports.audio) { log('audio : élément <audio> absent → lecture muette'); return; }
  var a = document.createElement('audio');
  a.setAttribute('preload', 'auto');
  a.loop = true;
  var self = this;
  var added = 0;
  for (var i = 0; i < sources.length; i++) {
    if (a.canPlayType(sources[i].type)) {
      var s = document.createElement('source');
      s.src = sources[i].src; s.type = sources[i].type;
      a.appendChild(s); added++;
    }
  }
  if (!added) { log('audio : aucun format lisible (mp3/ogg) → muet'); return; }
  Util.on(a, 'canplay', function () { if (!self.ok) { self.ok = true; log('audio : prêt'); } });
  Util.on(a, 'error', function () { self.ok = false; log('audio : erreur de chargement → muet'); });
  Util.on(a, 'stalled', function () { log('audio : stalled'); });
  this.el = a;
  a.load();
}
AudioTrack.prototype.play = function () {
  if (!this.el) return;
  var self = this;
  try {
    var p = this.el.play();
    if (p && p['catch']) p['catch'](function (e) {
      self.blocked = true;
      self.log('audio : play() refusé (' + (e && e.name) + ') → horloge interne, muet');
    });
  } catch (e) { this.blocked = true; this.log('audio : play() a levé une exception → muet'); }
};
AudioTrack.prototype.pause = function () { if (this.el) try { this.el.pause(); } catch (e) {} };
AudioTrack.prototype.seek = function (t) { if (this.el) try { this.el.currentTime = t; } catch (e) {} };
AudioTrack.prototype.isDriving = function () {
  return !!(this.el && this.ok && !this.blocked && !this.el.paused && !this.el.error);
};
AudioTrack.prototype.time = function () { return this.el ? (this.el.currentTime || 0) : 0; };
AudioTrack.prototype.toggleMute = function () {
  this.muted = !this.muted;
  if (this.el) this.el.muted = this.muted;
  return this.muted;
};

/* ---------- Chargeur d'images séquentiel, avec limite de parallélisme ---------- */
function ImageLoader(urls, parallel, onProgress) {
  this.urls = urls;
  this.images = new Array(urls.length);
  this.loaded = new Array(urls.length);
  this.count = 0;
  this.failed = 0;
  this.next = 0;
  this.parallel = parallel || 2;
  this.onProgress = onProgress || function () {};
  this.started = false;
}
ImageLoader.prototype.start = function () {
  if (this.started) return;
  this.started = true;
  for (var i = 0; i < this.parallel; i++) this._pump();
};
ImageLoader.prototype._pump = function () {
  if (this.next >= this.urls.length) return;
  var i = this.next++;
  var img = new Image();
  var self = this;
  img.onload = function () { self.loaded[i] = true; self.count++; self.onProgress(i); self._pump(); };
  img.onerror = function () { self.failed++; self.onProgress(i); self._pump(); };
  img.src = this.urls[i];
  this.images[i] = img;
};
ImageLoader.prototype.progress = function () { return this.urls.length ? this.count / this.urls.length : 1; };

/* ---------- Lecteur image par image (base commune) ----------
 * renderer : { mount(screen, manifest), startLoading(), draw(frameIndex) -> bool, progress() -> 0..1 }
 */
function FrameBasedPlayer(manifest, screen, renderer, log) {
  this.m = manifest;
  this.screen = screen;
  this.r = renderer;
  this.log = log;
  this.state = 'idle';       // idle | loading | playing | paused | buffering | stopped
  this.fps = manifest.fps;
  this.total = manifest.totalFrames;
  this.duration = this.total / this.fps;
  this.offset = 0;           // temps de lecture (s) quand on utilise l'horloge interne
  this.t0 = 0;
  this.lastFrame = -1;
  this.wantPlay = false;
  this.tickBound = null;
  this.stats = { drawn: 0, skipped: 0, buffered: 0, fpsWindowStart: 0, fpsWindowCount: 0, fpsMeasured: 0 };
  this.audio = new AudioTrack([
    { src: manifest.audio.mp3, type: 'audio/mpeg' },
    { src: manifest.audio.ogg, type: 'audio/ogg' }
  ], log);
  this.r.mount(screen, manifest);
  this.loadingStarted = false;
}
FrameBasedPlayer.prototype.onStatus = function (fn) { this.log = fn; this.audio.log = fn; };
FrameBasedPlayer.prototype._ensureLoading = function () {
  if (this.loadingStarted) return;
  this.loadingStarted = true;
  this.log('chargement des images…');
  this.r.startLoading();
};
FrameBasedPlayer.prototype.currentTime = function () {
  if (this.audio.isDriving()) return this.audio.time();
  if (this.state === 'playing' || this.state === 'buffering') {
    var t = this.offset + (Util.now() - this.t0) / 1000;
    if (this.duration > 0) t = t % this.duration;
    return t;
  }
  return this.offset;
};
FrameBasedPlayer.prototype.play = function () {
  this._ensureLoading();
  this.wantPlay = true;
  if (this.state === 'playing') return;
  this.state = 'playing';
  this.t0 = Util.now();
  this.audio.play();
  this.log('lecture (' + (this.audio.el ? 'sync audio si possible' : 'horloge interne') + ')');
  if (!this.tickBound) { var self = this; this.tickBound = function () { self._tick(); }; this._tick(); }
};
FrameBasedPlayer.prototype.pause = function () {
  if (this.state !== 'playing' && this.state !== 'buffering') return;
  this.offset = this.currentTime();
  this.audio.pause();
  this.state = 'paused';
  this.wantPlay = false;
  this.log('pause');
};
FrameBasedPlayer.prototype.stop = function () {
  this.wantPlay = false;
  this.audio.pause();
  this.audio.seek(0);
  this.offset = 0;
  this.state = 'stopped';
  this.lastFrame = -1;
  this.r.draw(0);
  this.log('stop');
};
FrameBasedPlayer.prototype.toggleMute = function () { return this.audio.toggleMute(); };
FrameBasedPlayer.prototype._tick = function () {
  var self = this;
  if (this.state === 'playing' || this.state === 'buffering') {
    var t = this.currentTime();
    var frame = Math.floor(t * this.fps) % this.total;
    if (frame < 0) frame = 0;
    if (frame !== this.lastFrame) {
      if (this.r.draw(frame)) {
        if (this.state === 'buffering') {
          this.state = 'playing';
          // horloge interne : on ne compte pas le temps passé à attendre
          if (!this.audio.isDriving()) { this.t0 = Util.now(); this.offset = frame / this.fps; }
        }
        if (this.lastFrame >= 0) {
          var jump = frame - this.lastFrame;
          if (jump > 1) this.stats.skipped += jump - 1;
        }
        this.lastFrame = frame;
        this.stats.drawn++;
        this.stats.fpsWindowCount++;
        var now = Util.now();
        if (now - this.stats.fpsWindowStart >= 1000) {
          this.stats.fpsMeasured = this.stats.fpsWindowCount * 1000 / (now - this.stats.fpsWindowStart);
          this.stats.fpsWindowStart = now;
          this.stats.fpsWindowCount = 0;
        }
      } else if (this.state !== 'buffering') {
        this.state = 'buffering';
        this.stats.buffered++;
        // on fige l'horloge interne pendant l'attente
        if (!this.audio.isDriving()) this.offset = t;
      }
    }
  }
  if (Util.hasRaf()) Util.raf(this.tickBound);
  else setTimeout(this.tickBound, Math.max(8, 1000 / this.fps / 2));
};
FrameBasedPlayer.prototype.getInfo = function () {
  var s = this.stats;
  return {
    state: this.state,
    time: this.currentTime(),
    duration: this.duration,
    extra: 'chargé ' + Math.round(this.r.progress() * 100) + '% · frame ' + (this.lastFrame < 0 ? 0 : this.lastFrame) + '/' + this.total +
      ' · fps réel ' + s.fpsMeasured.toFixed(1) + ' · sautées ' + s.skipped + ' · attentes ' + s.buffered +
      ' · horloge ' + (this.audio.isDriving() ? 'audio' : 'interne') + (this.audio.muted ? ' (muet)' : '')
  };
};

/* ---------- Renderer sprites → <canvas> ---------- */
function SpriteCanvasRenderer() {}
SpriteCanvasRenderer.prototype.mount = function (screen, m) {
  this.m = m;
  this.canvas = Util.el('canvas', { width: m.frameWidth, height: m.frameHeight, className: 'fill' }, screen);
  this.ctx = this.canvas.getContext('2d');
  var urls = [];
  for (var i = 0; i < m.sprites.count; i++) urls.push(Util.fmtPattern(m.sprites.pattern, i));
  this.loader = new ImageLoader(urls, 1);
};
SpriteCanvasRenderer.prototype.startLoading = function () { this.loader.start(); };
SpriteCanvasRenderer.prototype.progress = function () { return this.loader.progress(); };
SpriteCanvasRenderer.prototype.draw = function (frame) {
  var m = this.m, per = m.sprites.perSheet;
  var sheet = Math.floor(frame / per), idx = frame % per;
  if (!this.loader.loaded[sheet]) return false;
  var col = idx % m.sprites.cols, row = Math.floor(idx / m.sprites.cols);
  this.ctx.drawImage(this.loader.images[sheet], col * m.frameWidth, row * m.frameHeight, m.frameWidth, m.frameHeight,
    0, 0, m.frameWidth, m.frameHeight);
  return true;
};

/* ---------- Renderer sprites → <div> + background-position (zéro canvas, zéro API moderne) ---------- */
function SpriteCssRenderer() {}
SpriteCssRenderer.prototype.mount = function (screen, m) {
  this.m = m;
  this.div = Util.el('div', { className: 'sprite-css', style: 'width:' + m.frameWidth + 'px;height:' + m.frameHeight + 'px;' }, screen);
  this.currentSheet = -1;
  var urls = [];
  for (var i = 0; i < m.sprites.count; i++) urls.push(Util.fmtPattern(m.sprites.pattern, i));
  this.loader = new ImageLoader(urls, 1);
};
SpriteCssRenderer.prototype.startLoading = function () { this.loader.start(); };
SpriteCssRenderer.prototype.progress = function () { return this.loader.progress(); };
SpriteCssRenderer.prototype.draw = function (frame) {
  var m = this.m, per = m.sprites.perSheet;
  var sheet = Math.floor(frame / per), idx = frame % per;
  if (!this.loader.loaded[sheet]) return false;
  if (sheet !== this.currentSheet) {
    this.div.style.backgroundImage = 'url(' + this.loader.urls[sheet] + ')';
    this.currentSheet = sheet;
  }
  var col = idx % m.sprites.cols, row = Math.floor(idx / m.sprites.cols);
  this.div.style.backgroundPosition = (-col * m.frameWidth) + 'px ' + (-row * m.frameHeight) + 'px';
  return true;
};

/* ---------- Renderer séquence de JPEG individuels → <img> ---------- */
function FramesImgRenderer() {}
FramesImgRenderer.prototype.mount = function (screen, m) {
  this.m = m;
  this.img = Util.el('img', { className: 'fill', alt: '' }, screen);
  var urls = [];
  for (var i = 0; i < m.frames.count; i++) urls.push(Util.fmtPattern(m.frames.pattern, i));
  this.loader = new ImageLoader(urls, 4);
};
FramesImgRenderer.prototype.startLoading = function () { this.loader.start(); };
FramesImgRenderer.prototype.progress = function () { return this.loader.progress(); };
FramesImgRenderer.prototype.draw = function (frame) {
  if (!this.loader.loaded[frame]) return false;
  this.img.src = this.loader.images[frame].src;
  return true;
};

/* ---------- Lecteur <video> natif (référence) ---------- */
function NativePlayer(manifest, screen, log) {
  this.log = log;
  this.state = 'idle';
  this.muted = true;
  var v = document.createElement('video');
  this.v = v;
  v.className = 'fill';
  v.setAttribute('playsinline', '');
  v.setAttribute('webkit-playsinline', '');
  v.setAttribute('preload', 'metadata');
  v.setAttribute('poster', manifest.native.poster);
  v.muted = true;
  v.loop = true;
  var srcs = [
    { src: manifest.native.mp4, type: 'video/mp4' },
    { src: manifest.native.webm, type: 'video/webm' }
  ];
  for (var i = 0; i < srcs.length; i++) {
    var s = document.createElement('source');
    s.src = srcs[i].src; s.type = srcs[i].type;
    v.appendChild(s);
  }
  screen.appendChild(v);
  var self = this;
  var evs = ['loadedmetadata', 'canplay', 'playing', 'waiting', 'stalled', 'suspend', 'abort', 'ended', 'emptied'];
  function bind(name) {
    Util.on(v, name, function () { self.log('événement ' + name + ' (readyState ' + v.readyState + ')'); });
  }
  for (var j = 0; j < evs.length; j++) bind(evs[j]);
  Util.on(v, 'error', function () {
    var codes = { 1: 'ABORTED', 2: 'NETWORK', 3: 'DECODE', 4: 'SRC_NOT_SUPPORTED' };
    var c = v.error ? v.error.code : '?';
    self.state = 'error';
    self.log('ERREUR vidéo : code ' + c + ' ' + (codes[c] || ''));
  });
  Util.on(v, 'play', function () { self.state = 'playing'; });
  Util.on(v, 'pause', function () { if (self.state !== 'stopped') self.state = 'paused'; });
  if (!Util.supports.video) log('élément <video> non supporté par ce navigateur');
  log('mp4 H.264 : ' + Util.canPlay('video', 'video/mp4; codecs="avc1.42E01E, mp4a.40.2"') +
    ' · webm VP8 : ' + Util.canPlay('video', 'video/webm; codecs="vp8, vorbis"'));
}
NativePlayer.prototype.onStatus = function (fn) { this.log = fn; };
NativePlayer.prototype.play = function () {
  var self = this;
  try {
    var p = this.v.play();
    if (p && p['catch']) p['catch'](function (e) { self.log('play() refusé : ' + (e && e.name) + ' — ' + (e && e.message)); });
    this.state = 'playing';
    this.log('play() appelé (muet=' + this.v.muted + ')');
  } catch (e) { this.log('play() exception : ' + e); }
};
NativePlayer.prototype.pause = function () { try { this.v.pause(); } catch (e) {} this.state = 'paused'; };
NativePlayer.prototype.stop = function () {
  try { this.v.pause(); this.v.currentTime = 0; } catch (e) {}
  this.state = 'stopped';
};
NativePlayer.prototype.toggleMute = function () { this.muted = !this.muted; this.v.muted = this.muted; return this.muted; };
NativePlayer.prototype.getInfo = function () {
  var v = this.v;
  return {
    state: this.state,
    time: v.currentTime || 0,
    duration: v.duration || 0,
    extra: 'readyState ' + v.readyState + ' · networkState ' + v.networkState + ' · source ' + (v.currentSrc ? v.currentSrc.split('/').pop() : '—') +
      (v.videoWidth ? ' · ' + v.videoWidth + 'x' + v.videoHeight : '') + (this.muted ? ' · muet' : ' · son')
  };
};

/* ---------- jsmpeg : décodage MPEG-1 en JavaScript pur, rendu WebGL/canvas ---------- */
function JsmpegPlayer(manifest, screen, log) {
  this.log = log;
  this.url = manifest.jsmpeg.url;
  this.state = 'idle';
  this.player = null;
  this.muted = false;
  this.canvas = Util.el('canvas', { className: 'fill', width: manifest.native.width, height: manifest.native.height }, screen);
  if (!window.JSMpeg) log('jsmpeg.min.js non chargé');
  else if (!Util.supports.typedArrays) log('Typed arrays absents : jsmpeg ne pourra pas décoder');
  else log('prêt (' + (Util.supports.webgl ? 'WebGL' : 'canvas 2D') + ', audio ' + (Util.supports.webAudio ? 'Web Audio' : 'indisponible') + ')');
}
JsmpegPlayer.prototype.onStatus = function (fn) { this.log = fn; };
JsmpegPlayer.prototype._create = function () {
  if (this.player || !window.JSMpeg) return;
  var self = this;
  try {
    this.player = new JSMpeg.Player(this.url, {
      canvas: this.canvas,
      loop: true,
      autoplay: false,
      audio: true,
      progressive: true,
      chunkSize: 512 * 1024,
      onPlay: function () { self.state = 'playing'; self.log('lecture'); },
      onPause: function () { if (self.state !== 'stopped') self.state = 'paused'; },
      onEnded: function () { self.log('fin'); },
      onSourceCompleted: function () { self.log('fichier entièrement téléchargé'); },
      onSourceEstablished: function () { self.log('flux établi, décodage en cours'); }
    });
    this.player.volume = this.muted ? 0 : 1;
  } catch (e) { this.log('erreur création jsmpeg : ' + e); }
};
JsmpegPlayer.prototype.play = function () {
  this._create();
  if (!this.player) return;
  try { this.player.play(); this.state = 'playing'; } catch (e) { this.log('play() : ' + e); }
};
JsmpegPlayer.prototype.pause = function () { if (this.player) { this.player.pause(); this.state = 'paused'; } };
JsmpegPlayer.prototype.stop = function () { if (this.player) { this.player.stop(); this.state = 'stopped'; } };
JsmpegPlayer.prototype.toggleMute = function () {
  this.muted = !this.muted;
  if (this.player) this.player.volume = this.muted ? 0 : 1;
  return this.muted;
};
JsmpegPlayer.prototype.getInfo = function () {
  var p = this.player;
  var extra = '';
  if (p) {
    var src = p.source;
    var loaded = (src && src.loadedSize && src.fileSize) ? Math.round(src.loadedSize / src.fileSize * 100) + '%' : '?';
    extra = 'téléchargé ' + loaded + ' · rendu ' + (p.renderer && p.renderer.constructor === JSMpeg.Renderer.WebGL ? 'WebGL' : 'canvas 2D') +
      ' · audio ' + (p.audioOut && p.audioOut.enabled !== false && Util.supports.webAudio ? 'oui' : 'non') + (this.muted ? ' (muet)' : '');
  }
  return { state: this.state, time: p ? (p.currentTime || 0) : 0, duration: 0, extra: extra };
};

/* ---------- GIF animé (comparaison) ---------- */
function GifPlayer(manifest, screen, log) {
  this.log = log;
  this.m = manifest;
  this.screen = screen;
  this.state = 'idle';
  this.startedAt = 0;
  this.img = Util.el('img', { className: 'fill', src: manifest.native.poster, alt: '' }, screen);
  log('pas de pause possible, pas de son, ' + manifest.gif.width + 'x' + manifest.gif.height + ' ' + manifest.gif.fps + ' fps');
}
GifPlayer.prototype.onStatus = function (fn) { this.log = fn; };
GifPlayer.prototype.play = function () {
  var n = Util.el('img', { className: 'fill', alt: '' });
  n.src = this.m.gif.url;
  this.screen.replaceChild(n, this.img);
  this.img = n;
  this.state = 'playing';
  this.startedAt = Util.now();
  this.log('gif inséré (redémarre du début)');
};
GifPlayer.prototype.pause = function () { this.log('pause impossible avec un GIF'); };
GifPlayer.prototype.stop = function () {
  var n = Util.el('img', { className: 'fill', alt: '' });
  n.src = this.m.native.poster;
  this.screen.replaceChild(n, this.img);
  this.img = n;
  this.state = 'stopped';
};
GifPlayer.prototype.toggleMute = function () { this.log('pas de son'); return true; };
GifPlayer.prototype.getInfo = function () {
  var t = this.state === 'playing' ? ((Util.now() - this.startedAt) / 1000) % this.m.duration : 0;
  return { state: this.state, time: t, duration: this.m.duration, extra: 'temps estimé (le GIF ne remonte rien)' };
};

/* ---------- Auto : <video> natif, bascule sur sprites si ça ne démarre pas ---------- */
function AutoPlayer(manifest, screen, log) {
  this.log = log;
  this.m = manifest;
  this.screen = screen;
  this.mode = 'native';
  this.switched = false;
  this.timer = null;
  this.active = null;
  this.muted = true;
  if (Util.supports.video) {
    this.active = new NativePlayer(manifest, screen, log);
    log('essai du <video> natif ; bascule si pas de lecture en 3 s');
  } else {
    this._fallback('<video> absent');
  }
}
AutoPlayer.prototype.onStatus = function (fn) { this.log = fn; if (this.active) this.active.onStatus(fn); };
AutoPlayer.prototype._fallback = function (reason) {
  if (this.switched) return;
  this.switched = true;
  this.mode = Util.supports.canvas ? 'sprites-canvas' : 'sprites-css';
  this.log('BASCULE → ' + this.mode + ' (' + reason + ')');
  if (this.active) { try { this.active.stop(); } catch (e) {} }
  while (this.screen.firstChild) this.screen.removeChild(this.screen.firstChild);
  var r = Util.supports.canvas ? new SpriteCanvasRenderer() : new SpriteCssRenderer();
  this.active = new FrameBasedPlayer(this.m, this.screen, r, this.log);
  if (this.muted) this.active.toggleMute();
  this.active.play();
};
AutoPlayer.prototype.play = function () {
  var self = this;
  this.active.play();
  if (this.mode === 'native' && !this.switched) {
    var v = this.active.v;
    var t0 = v.currentTime || 0;
    var started = Util.now();
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(function () {
      if (self.switched) { clearInterval(self.timer); return; }
      if (self.active.state === 'error' || (v.error)) { clearInterval(self.timer); self._fallback('erreur ' + (v.error ? v.error.code : '')); return; }
      var advanced = (v.currentTime || 0) > t0 + 0.2;
      if (advanced && !v.paused) { clearInterval(self.timer); self.log('vidéo native fonctionne, on la garde'); return; }
      if (Util.now() - started > 3000) { clearInterval(self.timer); self._fallback('pas de progression après 3 s'); }
    }, 250);
  }
};
AutoPlayer.prototype.pause = function () { if (this.timer) clearInterval(this.timer); this.active.pause(); };
AutoPlayer.prototype.stop = function () { if (this.timer) clearInterval(this.timer); this.active.stop(); };
AutoPlayer.prototype.toggleMute = function () { this.muted = this.active.toggleMute(); return this.muted; };
AutoPlayer.prototype.getInfo = function () {
  var i = this.active.getInfo();
  i.extra = '[' + this.mode + '] ' + i.extra;
  return i;
};
