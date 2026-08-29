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

  function buildCompat(m) {
    var box = document.getElementById('compat');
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
    var controls = Util.el('div', { className: 'controls' }, card);
    var bPlay = Util.el('button', { text: '▶ Lancer', type: 'button' }, controls);
    var bPause = Util.el('button', { text: '❚❚ Pause', type: 'button' }, controls);
    var bStop = Util.el('button', { text: '■ Stop', type: 'button' }, controls);
    var bMute = Util.el('button', { text: '🔇 Son', type: 'button' }, controls);
    var state = Util.el('span', { className: 'state', text: 'idle' }, controls);
    var stats = Util.el('div', { className: 'stats', text: '—' }, card);
    var logEl = Util.el('div', { className: 'log' }, card);
    var lines = [];

    function log(msg) {
      var t = new Date();
      lines.push('[' + Util.pad(t.getMinutes(), 2) + ':' + Util.pad(t.getSeconds(), 2) + '] ' + msg);
      if (lines.length > 8) lines.shift();
      logEl.innerHTML = esc(lines.join('\n')).replace(/\n/g, '<br>');
    }

    var player;
    try {
      player = def.create(m, screen, log);
    } catch (e) {
      log('ERREUR à la création : ' + (e && e.message ? e.message : e));
      Util.el('div', { className: 'broken', text: 'Non disponible ici' }, screen);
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

    setInterval(function () {
      try {
        var i = player.getInfo();
        Util.setText(state, i.state);
        state.className = 'state st-' + i.state;
        Util.setText(stats, Util.fmtTime(i.time) + (i.duration ? ' / ' + Util.fmtTime(i.duration) : '') + (i.extra ? ' · ' + i.extra : ''));
      } catch (e) { Util.setText(stats, 'getInfo : ' + e); }
    }, 250);
  }

  function init() {
    Util.xhrJson('media/manifest.json', function (err, m) {
      if (err) {
        document.getElementById('compat').innerHTML = '<b>manifest.json introuvable</b> — lance <code>npm run media</code> pour générer les médias.';
        return;
      }
      buildCompat(m);
      var grid = document.getElementById('grid');
      for (var i = 0; i < SOLUTIONS.length; i++) buildCard(SOLUTIONS[i], m, grid);

      var all = document.getElementById('all');
      Util.on(document.getElementById('play-all'), 'click', function () { clickAll('▶'); });
      Util.on(document.getElementById('stop-all'), 'click', function () { clickAll('■'); });
      function clickAll(prefix) {
        var buttons = grid.getElementsByTagName('button');
        for (var j = 0; j < buttons.length; j++) {
          var t = buttons[j].innerText || buttons[j].textContent || '';
          if (t.charAt(0) === prefix) { try { buttons[j].click(); } catch (e) {} }
        }
      }
      all.style.display = '';
      if (/[?&]auto/.test(window.location.search)) setTimeout(function () { clickAll('▶'); }, 1000);
    });
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') init();
  else Util.on(window, 'load', init);
})();
