'use strict';
/* Utilitaires partagés par les fonctions API (Vercel et serveur local). */
var fs = require('fs');
var os = require('os');
var path = require('path');

var cached = null;
function ffmpegPath() {
  if (cached) return cached;
  var p = require('ffmpeg-static');
  if (!p) throw new Error('ffmpeg-static : pas de binaire pour cette plateforme');
  try { fs.accessSync(p, fs.constants.X_OK); cached = p; return p; } catch (e) {}
  // Sur Vercel le binaire embarqué peut perdre son bit exécutable et le FS est en lecture seule :
  // on le copie dans /tmp et on le rend exécutable.
  var tmp = path.join(os.tmpdir(), 'ffmpeg-' + path.basename(p));
  if (!fs.existsSync(tmp)) fs.copyFileSync(p, tmp);
  fs.chmodSync(tmp, 493 /* 0755 */);
  cached = tmp;
  return tmp;
}

function checkUrl(u) {
  var parsed;
  try { parsed = new URL(u); } catch (e) { return 'URL invalide'; }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return 'seuls http:// et https:// sont acceptés';
  var h = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h === '::1' || /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h) || /^f[cd][0-9a-f]{2}:/i.test(h)) return 'adresse privée refusée';
  return null;
}

function query(req) {
  return require('url').parse(req.url, true).query || {};
}

function sendText(res, status, text) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(text);
}

var INPUT_ARGS = ['-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5',
  '-user_agent', 'Mozilla/5.0 (compatible; lecteur-test/1.0)'];

module.exports = { ffmpegPath: ffmpegPath, checkUrl: checkUrl, query: query, sendText: sendText, INPUT_ARGS: INPUT_ARGS };
