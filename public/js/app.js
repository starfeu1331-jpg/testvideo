/* Construit la page : panneau de compatibilité + une carte par solution. ES5. */
(function () {
  var SOLUTIONS = [
    {
      id: 'native', title: '1. <video> natif (référence)',
      desc: 'mp4 H.264 baseline + webm VP8, muted + playsinline. C’est ce qui se fige sur certains navigateurs.',
      create: function (m, screen, log) { return new NativePlayer(m, screen, log); },
      size: function (m) { return Util.human(m.sizes['native.mp4']) + ' (mp4) / ' + Util.human(m.sizes['native.webm']) + ' (webm)'; }
    },
    {
      id: 'sprites-canvas', title: '2. Sprites + <canvas>',
      desc: 'Planches JPEG (grille) dessinées frame par frame dans un canvas, son via <audio> séparé, horloge temps réel (saute des frames si la machine rame).',
      create: function (m, screen, log) { return new FrameBasedPlayer(m, screen, new SpriteCanvasRenderer(), log); },
      size: function (m) { return Util.human(m.sizes['sprites/']) + ' + audio ' + Util.human(m.sizes['audio.mp3']); }
    },
    {
      id: 'sprites-css', title: '3. Sprites + CSS (sans canvas)',
      desc: 'Mêmes planches, affichées via background-position sur un <div>. Aucune API moderne : fonctionne même sur IE6.',
      create: function (m, screen, log) { return new FrameBasedPlayer(m, screen, new SpriteCssRenderer(), log); },
      size: function (m) { return Util.human(m.sizes['sprites/']) + ' + audio ' + Util.human(m.sizes['audio.mp3']); }
    },
    {
      id: 'frames', title: '4. Séquence de JPEG + <img>',
      desc: 'Une image par frame, préchargées, on change le src de l’<img>. Le plus bête possible ; beaucoup de requêtes HTTP.',
      create: function (m, screen, log) { return new FrameBasedPlayer(m, screen, new FramesImgRenderer(), log); },
      size: function (m) { return Util.human(m.sizes['frames/']) + ' (' + m.frames.count + ' fichiers) + audio ' + Util.human(m.sizes['audio.mp3']); }
    },
    {
      id: 'jsmpeg', title: '5. jsmpeg (MPEG-1 décodé en JS)',
      desc: 'Décodeur vidéo écrit en JavaScript, rendu WebGL ou canvas 2D, audio MP2 via Web Audio. Aucun <video>/<audio> utilisé.',
      create: function (m, screen, log) { return new JsmpegPlayer(m, screen, log); },
      size: function (m) { return Util.human(m.sizes['jsmpeg.ts']); }
    },
    {
      id: 'gif', title: '6. GIF animé',
      desc: 'Pour comparaison : 256 couleurs, pas de son, pas de pause, lourd.',
      create: function (m, screen, log) { return new GifPlayer(m, screen, log); },
      size: function (m) { return Util.human(m.sizes['anim.gif']); }
    },
    {
      id: 'auto', title: '7. Auto : natif → sprites en secours',
      desc: 'Ce qu’on déploierait vraiment : tente <video>, et bascule automatiquement sur les sprites si rien ne bouge en 3 s ou en cas d’erreur.',
      create: function (m, screen, log) { return new AutoPlayer(m, screen, log); },
      size: function (m) { return 'selon le chemin choisi'; }
    }
  ];

  var SINGLE = /(^|\s)page-single(\s|$)/.test(document.body.className);
  var stages = []; // { screen, stage } pour refit au resize

  function param(name) {
    var m = new RegExp('[?&]' + name + '=([^&]*)').exec(window.location.search);
    return m ? decodeURIComponent(m[1]) : null;
  }

  function buildCompat(m) {
    var box = document.getElementById('compat');
    if (!box) return;
    var s = Util.supports;
    var rows = [
      ['Navigateur', navigator.userAgent],
      ['Écran / viewport', screen.width + 'x' + screen.height + ' / ' + (window.innerWidth || document.documentElement.clientWidth) + 'x' + (window.innerHeight || document.documentElement.clientHeight)],
      ['<video>', s.video ? 'oui' : 'NON'],
      ['  mp4 H.264 baseline', Util.canPlay('video', 'video/mp4; codecs="avc1.42E01E, mp4a.40.2"')],
      ['  webm VP8', Util.canPlay('video', 'video/webm; codecs="vp8, vorbis"')],
      ['<audio>', s.audio ? 'oui' : 'NON'],
      ['  mp3', Util.canPlay('audio', 'audio/mpeg')],
      ['  ogg vorbis', Util.canPlay('audio', 'audio/ogg; codecs="vorbis"')],
      ['canvas 2D', s.canvas ? 'oui' : 'NON'],
      ['WebGL', s.webgl ? 'oui' : 'non'],
      ['Web Audio', s.webAudio ? 'oui' : 'non'],
      ['requestAnimationFrame', Util.hasRaf() ? 'oui' : 'non (setTimeout)'],
      ['Typed arrays', s.typedArrays ? 'oui' : 'NON'],
      ['Promise / fetch', (s.promise ? 'oui' : 'non') + ' / ' + (s.fetch ? 'oui' : 'non')],
      ['Plein écran', FS.describe()],
      ['CSS transform', Util.setTransform(document.createElement('div'), 'scale(1)') ? 'oui' : 'non (pas de mise à l’échelle)'],
      ['Extrait', m.source + ' — ' + m.duration.toFixed(1) + ' s, ' + m.totalFrames + ' frames à ' + m.fps + ' fps (' + m.frameWidth + 'x' + m.frameHeight + ')']
    ];
    var html = '<table>';
    for (var i = 0; i < rows.length; i++) {
      html += '<tr><th>' + esc(rows[i][0]) + '</th><td>' + esc(rows[i][1]) + '</td></tr>';
    }
    box.innerHTML = html + '</table>';
  }

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  function buildCard(def, m, grid) {
    var card = Util.el('div', { className: 'card', id: 'card-' + def.id }, grid);
    Util.el('h2', { text: def.title }, card);
    Util.el('p', { className: 'desc', text: def.desc }, card);
    Util.el('p', { className: 'size', text: 'Poids : ' + def.size(m) }, card);
    var screen = Util.el('div', { className: 'screen' }, card);
    var stage = Util.el('div', { className: 'stage' }, screen);
    var bClose = Util.el('button', { className: 'fs-close', text: '✕ Quitter', type: 'button' }, screen);
    stages.push({ screen: screen, stage: stage });

    var controls = Util.el('div', { className: 'controls' }, card);
    var bPlay = Util.el('button', { text: '▶ Lancer', type: 'button' }, controls);
    var bPause = Util.el('button', { text: '❚❚ Pause', type: 'button' }, controls);
    var bStop = Util.el('button', { text: '■ Stop', type: 'button' }, controls);
    var bMute = Util.el('button', { text: '🔇 Son', type: 'button' }, controls);
    var state = Util.el('span', { className: 'state', text: 'idle' }, controls);

    var fsRow = Util.el('div', { className: 'controls fs-row' }, card);
    Util.el('span', { className: 'label', text: 'Plein écran :' }, fsRow);
    var bFsA = Util.el('button', { text: 'A · API cadre', type: 'button', title: 'requestFullscreen() sur le cadre' }, fsRow);
    var bFsB = Util.el('button', { text: 'B · API page', type: 'button', title: 'requestFullscreen() sur la page + CSS' }, fsRow);
    var bFsC = Util.el('button', { text: 'C · CSS fixe', type: 'button', title: 'position:fixed plein viewport + scrollTo(0,1)' }, fsRow);
    var bFsD = Util.el('button', { text: 'D · iOS vidéo', type: 'button', title: 'video.webkitEnterFullscreen()' }, fsRow);
    var bFsE = Util.el('button', { text: 'E · Popup', type: 'button', title: 'window.open(fullscreen=yes, toolbar=no…)' }, fsRow);
    if (!SINGLE) {
      var link = Util.el('a', { className: 'single-link', href: 'player.html?s=' + def.id, text: 'Page seule ↗' }, fsRow);
      link.target = '_blank';
    }

    var stats = Util.el('div', { className: 'stats', text: '—' }, card);
    var logEl = Util.el('div', { className: 'log' }, card);
    var lines = [];

    function log(msg) {
      var t = new Date();
      lines.push('[' + Util.pad(t.getMinutes(), 2) + ':' + Util.pad(t.getSeconds(), 2) + '] ' + msg);
      if (lines.length > 9) lines.shift();
      logEl.innerHTML = esc(lines.join('\n')).replace(/\n/g, '<br>');
    }

    var player;
    try {
      player = def.create(m, stage, log);
    } catch (e) {
      log('ERREUR à la création : ' + (e && e.message ? e.message : e));
      Util.el('div', { className: 'broken', text: 'Non disponible ici' }, stage);
      return;
    }

    function safe(fn) {
      return function () { try { fn(); } catch (e) { log('exception : ' + (e && e.message ? e.message : e)); } };
    }
    Util.on(bPlay, 'click', safe(function () { player.play(); }));
    Util.on(bPause, 'click', safe(function () { player.pause(); }));
    Util.on(bStop, 'click', safe(function () { player.stop(); }));
    Util.on(bMute, 'click', safe(function () {
      var muted = player.toggleMute();
      Util.setText(bMute, muted ? '🔇 Son' : '🔊 Muet');
    }));
    if (def.id === 'native' || def.id === 'auto') Util.setText(bMute, '🔇 Son'); // démarre muet (autoplay policy)
    else Util.setText(bMute, '🔊 Muet');

    /* ---- plein écran ---- */
    var fsMode = null; // 'A' | 'B' | 'C'
    function refit() { fitStage(screen, stage); setTimeout(function () { fitStage(screen, stage); }, 60); setTimeout(function () { fitStage(screen, stage); }, 400); }
    function enterFixed(mode) {
      fsMode = mode;
      screen.className = 'screen fs-fixed';
      document.body.className += ' has-fs';
      refit();
    }
    function leave(reason) {
      if (!fsMode) return;
      log('sortie du plein écran ' + fsMode + (reason ? ' (' + reason + ')' : ''));
      fsMode = null;
      screen.className = 'screen';
      document.body.className = document.body.className.replace(/\s*has-fs/g, '');
      refit();
    }
    function errMsg(e) { return e ? ((e.name ? e.name + ' : ' : '') + (e.message || e)) : 'inconnu'; }
    function tryLock() {
      FS.lockLandscape(function (e) { log(e ? 'orientation.lock : ' + errMsg(e) : 'orientation verrouillée en paysage'); });
    }

    Util.on(bFsA, 'click', safe(function () {
      log('A : ' + (FS.reqName || 'aucune API') + ' sur le cadre…');
      FS.request(screen, function (e) {
        if (e) { log('A refusé : ' + errMsg(e)); return; }
        fsMode = 'A'; screen.className = 'screen fs-api'; refit(); tryLock();
      });
    }));
    Util.on(bFsB, 'click', safe(function () {
      enterFixed('B');
      log('B : CSS fixe + ' + (FS.reqName || 'aucune API') + ' sur la page…');
      FS.request(document.documentElement, function (e) {
        if (e) { log('B : API refusée (' + errMsg(e) + '), on reste en CSS fixe'); return; }
        tryLock();
      });
    }));
    Util.on(bFsC, 'click', safe(function () {
      enterFixed('C');
      log('C : position:fixed plein viewport, scrollTo(0,1) pour masquer la barre mobile');
      setTimeout(function () { try { window.scrollTo(0, 1); } catch (e) {} }, 100);
    }));
    Util.on(bFsD, 'click', safe(function () {
      var v = stage.getElementsByTagName('video')[0];
      if (!v) { log('D : pas de <video> dans ce cadre'); return; }
      var fn = FS.videoNative;
      if (!fn || !v[fn]) { log('D : ' + (fn || 'webkitEnterFullscreen') + ' absent sur ce navigateur'); return; }
      if ('webkitSupportsFullscreen' in v && !v.webkitSupportsFullscreen) log('D : webkitSupportsFullscreen=false (vidéo pas encore chargée ?)');
      try { v[fn](); log('D : ' + fn + '() appelé'); } catch (e) { log('D refusé : ' + errMsg(e)); }
    }));
    Util.on(bFsE, 'click', safe(function () {
      var w = screen.width || 1024, h = screen.height || 768;
      var feat = 'fullscreen=yes,toolbar=no,location=no,menubar=no,status=no,scrollbars=no,resizable=yes,left=0,top=0,width=' + w + ',height=' + h;
      var win = window.open('player.html?s=' + def.id + '&auto', 'lecteur_' + def.id, feat);
      if (!win) log('E : popup bloquée par le navigateur');
      else log('E : popup ouverte (' + feat + ')');
    }));
    Util.on(bClose, 'click', safe(function () { FS.exit(); leave('bouton'); }));
    if (SINGLE) { bFsE.disabled = true; }

    FS.onChange(function () {
      var el = FS.element();
      if (el === screen && fsMode !== 'A') { fsMode = 'A'; screen.className = 'screen fs-api'; log('A : plein écran actif'); }
      if (!el && (fsMode === 'A' || fsMode === 'B')) leave('fullscreenchange');
      refit();
    });
    FS.onError(function () { log('événement fullscreenerror'); if (fsMode === 'A') leave('erreur'); });
    Util.on(document, 'keydown', function (e) {
      e = e || window.event;
      if ((e.keyCode === 27 || e.key === 'Escape') && fsMode === 'C') leave('Échap');
    });

    setInterval(function () {
      try {
        var i = player.getInfo();
        Util.setText(state, i.state);
        state.className = 'state st-' + i.state;
        Util.setText(stats, Util.fmtTime(i.time) + (i.duration ? ' / ' + Util.fmtTime(i.duration) : '') + (i.extra ? ' · ' + i.extra : ''));
      } catch (e) { Util.setText(stats, 'getInfo : ' + e); }
    }, 250);
  }

  function clickAll(grid, prefix) {
    var buttons = grid.getElementsByTagName('button');
    for (var j = 0; j < buttons.length; j++) {
      var t = buttons[j].innerText || buttons[j].textContent || '';
      if (t.charAt(0) === prefix) { try { buttons[j].click(); } catch (e) {} }
    }
  }

  function init() {
    Util.xhrJson('media/manifest.json', function (err, m) {
      if (err) {
        var c = document.getElementById('compat') || document.getElementById('grid');
        c.innerHTML = '<b>manifest.json introuvable</b> — lance <code>npm run media</code> pour générer les médias.';
        return;
      }
      var grid = document.getElementById('grid');
      if (SINGLE) {
        var id = param('s') || 'auto';
        var def = null;
        for (var k = 0; k < SOLUTIONS.length; k++) if (SOLUTIONS[k].id === id) def = SOLUTIONS[k];
        if (!def) def = SOLUTIONS[SOLUTIONS.length - 1];
        document.title = def.title;
        buildCard(def, m, grid);
      } else {
        buildCompat(m);
        for (var i = 0; i < SOLUTIONS.length; i++) buildCard(SOLUTIONS[i], m, grid);
        var all = document.getElementById('all');
        Util.on(document.getElementById('play-all'), 'click', function () { clickAll(grid, '▶'); });
        Util.on(document.getElementById('stop-all'), 'click', function () { clickAll(grid, '■'); });
        all.style.display = '';
      }
      if (/[?&]auto/.test(window.location.search)) setTimeout(function () { clickAll(grid, '▶'); }, 1000);

      function refitAll() { for (var j = 0; j < stages.length; j++) fitStage(stages[j].screen, stages[j].stage); }
      Util.on(window, 'resize', refitAll);
      Util.on(window, 'orientationchange', function () { setTimeout(refitAll, 300); });
      refitAll();
    });
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') init();
  else Util.on(window, 'load', init);
})();
