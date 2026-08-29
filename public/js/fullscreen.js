/* Détection et abstraction des différentes API plein écran (avec préfixes), + mise à l'échelle du contenu. */
var STAGE_W = 480, STAGE_H = 270;

var FS = (function () {
  var d = document, de = d.documentElement;
  function firstIn(obj, names) { for (var i = 0; i < names.length; i++) { try { if (names[i] in obj) return names[i]; } catch (e) {} } return null; }
  var reqName = firstIn(de, ['requestFullscreen', 'webkitRequestFullscreen', 'webkitRequestFullScreen', 'mozRequestFullScreen', 'msRequestFullscreen']);
  var exitName = firstIn(d, ['exitFullscreen', 'webkitExitFullscreen', 'webkitCancelFullScreen', 'mozCancelFullScreen', 'msExitFullscreen']);
  var elProp = firstIn(d, ['fullscreenElement', 'webkitFullscreenElement', 'webkitCurrentFullScreenElement', 'mozFullScreenElement', 'msFullscreenElement']);
  var enabledProp = firstIn(d, ['fullscreenEnabled', 'webkitFullscreenEnabled', 'mozFullScreenEnabled', 'msFullscreenEnabled']);
  var changeEvents = ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange'];
  var errorEvents = ['fullscreenerror', 'webkitfullscreenerror', 'mozfullscreenerror', 'MSFullscreenError'];
  var videoNative = (function () {
    try { var v = d.createElement('video'); return v.webkitEnterFullscreen ? 'webkitEnterFullscreen' : (v.webkitEnterFullScreen ? 'webkitEnterFullScreen' : null); } catch (e) { return null; }
  })();

  return {
    reqName: reqName,
    exitName: exitName,
    videoNative: videoNative,
    enabled: enabledProp ? d[enabledProp] : (reqName ? 'inconnu' : false),
    orientationLock: !!(window.screen && screen.orientation && screen.orientation.lock),
    element: function () { return elProp ? d[elProp] : null; },
    request: function (el, cb) {
      if (!reqName || !el[reqName]) return cb(new Error('API plein écran absente sur cet élément'));
      try {
        var p = el[reqName]();
        if (p && p.then) p.then(function () { cb(null); }, function (e) { cb(e || new Error('refusé')); });
        else cb(null); // ancienne API sans promesse : le résultat réel arrive par fullscreenchange / fullscreenerror
      } catch (e) { cb(e); }
    },
    exit: function () {
      if (exitName && this.element()) { try { d[exitName](); } catch (e) {} }
    },
    onChange: function (fn) { for (var i = 0; i < changeEvents.length; i++) Util.on(d, changeEvents[i], fn); },
    onError: function (fn) { for (var i = 0; i < errorEvents.length; i++) Util.on(d, errorEvents[i], fn); },
    lockLandscape: function (cb) {
      if (!this.orientationLock) return cb(new Error('screen.orientation.lock absent'));
      try {
        var p = screen.orientation.lock('landscape');
        if (p && p.then) p.then(function () { cb(null); }, function (e) { cb(e); }); else cb(null);
      } catch (e) { cb(e); }
    },
    describe: function () {
      return (reqName || 'aucune') + ' · enabled=' + this.enabled + ' · exit=' + (exitName || 'aucun') +
        ' · vidéo iOS=' + (videoNative || 'non') + ' · orientation.lock=' + (this.orientationLock ? 'oui' : 'non');
    }
  };
})();

Util.setTransform = function (el, t) {
  var s = el.style;
  if ('transform' in s) s.transform = t;
  else if ('webkitTransform' in s) s.webkitTransform = t;
  else if ('MozTransform' in s) s.MozTransform = t;
  else if ('msTransform' in s) s.msTransform = t;
  else if ('OTransform' in s) s.OTransform = t;
  else return false;
  return true;
};

/* Adapte la scène 480x270 à la taille réelle du cadre (letterbox centré). */
function fitStage(screen, stage) {
  var w = screen.clientWidth, h = screen.clientHeight;
  if (!w || !h) return;
  var s = Math.min(w / STAGE_W, h / STAGE_H);
  var tx = Math.round((w - STAGE_W * s) / 2), ty = Math.round((h - STAGE_H * s) / 2);
  if (!Util.setTransform(stage, 'translate(' + tx + 'px,' + ty + 'px) scale(' + s + ')')) {
    // très vieux navigateurs : zoom (IE) sans centrage
    try { stage.style.zoom = s; } catch (e) {}
  }
}
