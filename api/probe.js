'use strict';
/* GET /api/probe?url=… → JSON { duration, video, audio, size } lu depuis la sortie de `ffmpeg -i`. */
var spawn = require('child_process').spawn;
var h = require('./_ffmpeg');

module.exports = function (req, res) {
  var q = h.query(req);
  var err = q.url ? h.checkUrl(q.url) : 'paramètre url manquant';
  if (err) return h.sendText(res, 400, err);

  var ff;
  try { ff = spawn(h.ffmpegPath(), ['-hide_banner', '-nostdin'].concat(h.INPUT_ARGS, ['-i', q.url]), { stdio: ['ignore', 'ignore', 'pipe'] }); }
  catch (e) { return h.sendText(res, 500, 'ffmpeg introuvable : ' + e.message); }

  var out = '';
  var timer = setTimeout(function () { ff.kill('SIGKILL'); }, 25000);
  ff.stderr.on('data', function (d) { out += d; if (out.length > 20000) out = out.slice(-20000); });
  ff.on('close', function () {
    clearTimeout(timer);
    var m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(out);
    var duration = m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : 0;
    var v = /Stream #\d+:\d+.*?: Video: ([^\n]*)/.exec(out);
    var a = /Stream #\d+:\d+.*?: Audio: ([^\n]*)/.exec(out);
    var bad = !m && (/(Server returned|Connection refused|Invalid data|No such file|Protocol not found|Failed to resolve|HTTP error)[^\n]*/.exec(out) || [])[0];
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.statusCode = m ? 200 : 502;
    res.end(JSON.stringify({
      ok: !!m,
      duration: duration,
      video: v ? v[1].trim() : null,
      audio: a ? a[1].trim() : null,
      error: m ? null : (bad || 'impossible de lire cette URL (voir raw)'),
      raw: out.split('\n').filter(function (l) { return /Input|Duration|Stream|error|Error|returned|refused|Invalid/.test(l); }).slice(0, 12).join('\n').trim()
    }));
  });
};
