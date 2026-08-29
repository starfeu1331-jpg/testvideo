'use strict';
/*
 * GET /api/stream?url=…&ss=0&t=120&q=360
 * Convertit à la volée un segment [ss, ss+t] de la vidéo distante en MPEG-1/MP2 (mpegts) et l'envoie
 * au fil de l'eau (réponse chunked). Le navigateur enchaîne les segments : ça contourne la durée max
 * d'une fonction Vercel (300 s) et permet de lire un film entier.
 */
var spawn = require('child_process').spawn;
var h = require('./_ffmpeg');

var MAX_T = 290; // marge sous les 300 s de Vercel
var PRESETS = {
  '270': { w: 480, vb: '700k', max: '900k' },
  '360': { w: 640, vb: '1200k', max: '1500k' },
  '480': { w: 854, vb: '2000k', max: '2500k' }
};

module.exports = function (req, res) {
  var q = h.query(req);
  var err = q.url ? h.checkUrl(q.url) : 'paramètre url manquant';
  if (err) return h.sendText(res, 400, err);

  var ss = Math.max(0, parseFloat(q.ss) || 0);
  var t = Math.min(MAX_T, Math.max(1, parseFloat(q.t) || 120));
  var p = PRESETS[q.q] || PRESETS['360'];

  var args = ['-hide_banner', '-loglevel', 'error', '-nostdin'].concat(h.INPUT_ARGS, [
    '-ss', String(ss), '-t', String(t), '-i', q.url,
    '-map', '0:v:0', '-map', '0:a:0?', '-sn', '-dn',
    '-vf', 'scale=' + p.w + ':-2', '-r', '25',
    '-f', 'mpegts',
    '-c:v', 'mpeg1video', '-b:v', p.vb, '-maxrate', p.max, '-bufsize', '3000k', '-bf', '0', '-g', '25',
    '-c:a', 'mp2', '-b:a', '128k', '-ar', '44100', '-ac', '2',
    '-output_ts_offset', String(ss), '-muxdelay', '0', '-flush_packets', '1',
    'pipe:1'
  ]);

  var ff;
  try { ff = spawn(h.ffmpegPath(), args, { stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { return h.sendText(res, 500, 'ffmpeg introuvable : ' + e.message); }

  var started = false, stderr = '', killed = false;
  function kill() { if (!killed) { killed = true; try { ff.kill('SIGKILL'); } catch (e) {} } }

  ff.stderr.on('data', function (d) { stderr += d; if (stderr.length > 4000) stderr = stderr.slice(-4000); });
  ff.stdout.on('data', function (chunk) {
    if (!started) {
      started = true;
      res.writeHead(200, {
        'Content-Type': 'video/mp2t',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
        'X-Segment-Start': String(ss),
        'X-Segment-Length': String(t),
        'X-Preset': p.w + 'px ' + p.vb
      });
    }
    if (!res.write(chunk)) { ff.stdout.pause(); res.once('drain', function () { ff.stdout.resume(); }); }
  });
  ff.on('error', function (e) { if (!started) h.sendText(res, 500, 'ffmpeg : ' + e.message); else res.end(); });
  ff.on('close', function (code) {
    if (!started) h.sendText(res, 502, 'ffmpeg a échoué (code ' + code + ')\n' + stderr.trim());
    else res.end();
  });
  req.on('close', kill);
  res.on('close', kill);
};
