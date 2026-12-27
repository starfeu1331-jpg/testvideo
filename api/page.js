'use strict';
/*
 * GET /api/page?url=… → JSON décrivant une page web en version simplifiée :
 * { title, text, videos:[{src,label}], items:[{url,title,image}], note }
 * Ne lit que ce que la page publie ouvertement (balises <video>, métadonnées, liens directs, API publiques
 * d'Internet Archive et de PeerTube). Ne suit pas les lecteurs intégrés d'autres sites, ne contourne rien.
 */
var dns = require('dns').promises;
var h = require('./_ffmpeg');

var UA = 'Mozilla/5.0 (compatible; lecteur-test/1.0)';
var VIDEO_EXT = /\.(mp4|m4v|webm|ogv|mov|m3u8)(\?|#|$)/i;
var REFUSES = /(^|\.)(youtube\.com|youtu\.be|netflix\.com|primevideo\.com|disneyplus\.com|canalplus\.com|max\.com|twitch\.tv)$/i;

async function get(url, max) {
  for (var i = 0; i < 6; i++) {
    var bad = h.checkUrl(url);
    if (bad) throw new Error(bad);
    var ips = await dns.lookup(new URL(url).hostname.replace(/^\[|\]$/g, ''), { all: true });
    ips.forEach(function (a) {
      var ip = a.address.replace(/^::ffff:/i, '');
      if (h.checkUrl('http://' + (ip.indexOf(':') >= 0 ? '[' + ip + ']' : ip)) || /^fe80/i.test(ip)) throw new Error('adresse privée refusée');
    });
    var r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(12000), headers: { 'User-Agent': UA, 'Accept-Language': 'fr,en;q=0.7' } });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { url = new URL(r.headers.get('location'), url).href; continue; }
    if (!r.ok) throw new Error('le site a répondu ' + r.status);
    var type = r.headers.get('content-type') || '';
    if (/^(video|audio)\//.test(type) || /mpegurl/i.test(type)) { r.body.cancel(); return { url: url, type: type, body: '' }; }
    var parts = [], n = 0;
    for await (var c of r.body) { parts.push(c); n += c.length; if (n > (max || 3e6)) break; }
    return { url: url, type: type, body: Buffer.concat(parts).toString('utf8') };
  }
  throw new Error('trop de redirections');
}
async function json(url) { return JSON.parse((await get(url, 8e6)).body); }

function decode(s) {
  return String(s || '').replace(/<[^>]*>/g, ' ').replace(/&#x([0-9a-f]+);/gi, function (m, x) { return safeChar(parseInt(x, 16)); })
    .replace(/&#(\d+);/g, function (m, d) { return safeChar(+d); })
    .replace(/&quot;/g, '"').replace(/&(apos|rsquo);/g, "'").replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}
function safeChar(n) { return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
function attr(tag, name) {
  var m = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag);
  return m ? decode(m[1] || m[2] || m[3]) : '';
}
function abs(u, base) { try { var x = new URL(u, base); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch (e) { return ''; } }

function parseHtml(html, base) {
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  var metas = {}, videos = [], items = [], seen = {}, seenItem = {}, m, re;
  (html.match(/<meta\s[^>]*>/gi) || []).forEach(function (t) { var k = (attr(t, 'property') || attr(t, 'name')).toLowerCase(); if (k && !metas[k]) metas[k] = attr(t, 'content'); });
  function add(src, label) { src = src && abs(src, base); if (src && !seen[src]) { seen[src] = 1; videos.push({ src: src, label: label || decodeURIComponent2(src.split('?')[0].split('/').pop()) }); } }

  // Une balise <video> = une vidéo : on ne garde qu'une source, la plus proche de 480p.
  re = /<video\b([^>]*)>([\s\S]*?)<\/video>/gi;
  while ((m = re.exec(html))) {
    var cand = attr(m[1], 'src') ? [{ src: attr(m[1], 'src'), hgt: 480 }] : [];
    (m[2].match(/<source\s[^>]*>/gi) || []).forEach(function (t) {
      if (/dash/.test(attr(t, 'type')) || /\.mpd(\?|$)/.test(attr(t, 'src'))) return;
      cand.push({ src: attr(t, 'src'), hgt: +attr(t, 'data-height') || 480 });
    });
    cand.sort(function (a, b) { return Math.abs(a.hgt - 480) - Math.abs(b.hgt - 480); });
    if (cand[0]) add(cand[0].src, attr(m[1], 'title') || attr(m[1], 'aria-label'));
  }
  var og = metas['og:video:secure_url'] || metas['og:video:url'] || metas['og:video'];
  if (og && VIDEO_EXT.test(og)) add(og);
  re = /"contentUrl"\s*:\s*"([^"]+)"/g;
  while ((m = re.exec(html))) { var cu = m[1].replace(/\\\//g, '/'); if (VIDEO_EXT.test(cu)) add(cu); }

  re = /<a\s([^>]*)>([\s\S]*?)<\/a>/gi;
  while ((m = re.exec(html)) && items.length < 80) {
    var u = abs(attr(m[1], 'href'), base);
    if (!u) continue;
    u = u.split('#')[0];
    var img = (/<img\s[^>]*>/i.exec(m[2]) || [''])[0];
    var title = decode(m[2]) || attr(m[1], 'title') || attr(m[1], 'aria-label') || attr(img, 'alt');
    if (VIDEO_EXT.test(u) && !/\/wiki\/|\/File:/i.test(u)) { add(u, title); continue; }
    if (!title || title.length < 3 || u === base.split('#')[0]) continue;
    var src = img && (attr(img, 'data-src') || attr(img, 'src'));
    var pic = src && !/^data:/.test(src) ? abs(src, base) : '';
    if (seenItem[u]) { if (pic && !seenItem[u].image) seenItem[u].image = pic; if (title.length > seenItem[u].title.length) seenItem[u].title = title.slice(0, 140); continue; }
    items.push(seenItem[u] = { url: u, title: title.slice(0, 140), image: pic });
  }
  items.sort(function (a, b) { return (b.image ? 1 : 0) - (a.image ? 1 : 0); });
  return { title: metas['og:title'] || decode((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1]) || base, text: metas['og:description'] || metas.description || '', videos: videos, items: items };
}
function decodeURIComponent2(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }

/* Internet Archive : la page est en JavaScript, on passe par son API publique. */
async function archive(u) {
  var m = /^\/(?:details|embed)\/([^/]+)/.exec(u.pathname), q = u.searchParams.get('query');
  var coll = null;
  if (m) {
    var d = await json('https://archive.org/metadata/' + m[1]);
    if (!d.metadata) throw new Error('fiche introuvable sur Internet Archive');
    if (d.metadata.mediatype !== 'collection') {
      var best = {};
      (d.files || []).forEach(function (f) {
        if (!/\.(mp4|ogv|webm|m4v)$/i.test(f.name) || f.private === 'true') return;
        var key = f.source === 'derivative' && f.original ? f.original : f.name, hgt = +f.height || 480;
        var score = Math.abs(hgt - 480) + (/\.mp4$/i.test(f.name) ? 0 : 100);
        if (!best[key] || score < best[key].score) best[key] = { score: score, src: 'https://archive.org/download/' + m[1] + '/' + f.name.split('/').map(encodeURIComponent).join('/'), label: f.title || f.name };
      });
      return { title: decode(d.metadata.title), text: decode([].concat(d.metadata.description || '').join(' ')).slice(0, 600), videos: Object.keys(best).slice(0, 60).map(function (k) { return { src: best[k].src, label: best[k].label }; }), items: [] };
    }
    coll = m[1];
  }
  var query = (coll ? 'collection:' + coll : (q ? '(' + q + ')' : 'collection:prelinger')) + ' AND mediatype:movies';
  var s = await json('https://archive.org/advancedsearch.php?q=' + encodeURIComponent(query) + '&fl[]=identifier&fl[]=title&rows=48&sort[]=' + encodeURIComponent('downloads desc') + '&output=json');
  return { title: 'Internet Archive' + (coll || q ? ' : ' + (coll || q) : ''), text: '', videos: [], items: s.response.docs.map(function (x) { return { url: 'https://archive.org/details/' + x.identifier, title: String(x.title || x.identifier), image: 'https://archive.org/services/img/' + x.identifier }; }) };
}

/* PeerTube : même API publique sur toutes les instances. */
async function peertube(u) {
  var m = /^\/(?:w|videos\/watch)\/(?!p\/|playlist)([\w-]+)/.exec(u.pathname);
  if (m) {
    var v = await json(u.origin + '/api/v1/videos/' + m[1]);
    var files = (v.files || []).concat.apply(v.files || [], (v.streamingPlaylists || []).map(function (p) { return p.files || []; }))
      .filter(function (f) { return f.fileUrl && f.resolution && f.resolution.id > 0; });
    files.sort(function (a, b) { return Math.abs(a.resolution.id - 480) - Math.abs(b.resolution.id - 480); });
    return { title: v.name, text: decode(v.description).slice(0, 600), videos: files[0] ? [{ src: files[0].fileUrl, label: v.name }] : [], items: [] };
  }
  var q = u.searchParams.get('search'), s = await json(u.origin + '/api/v1/' + (q ? 'search/videos?search=' + encodeURIComponent(q) + '&' : 'videos?sort=-publishedAt&') + 'count=48&nsfw=false');
  return { title: u.hostname, text: '', videos: [], items: s.data.map(function (x) { return { url: (x.url && /^https?:/.test(x.url) ? x.url : u.origin + '/w/' + x.uuid), title: x.name, image: x.thumbnailUrl || (x.thumbnailPath ? u.origin + x.thumbnailPath : '') }; }) };
}

async function read(url) {
  var u = new URL(url);
  if (REFUSES.test(u.hostname)) return { title: u.hostname, text: '', videos: [], items: [], note: 'Ce site n\'autorise pas la lecture de ses vidéos en dehors de son propre lecteur (règles du site ou protection). À ouvrir dans son appli.' };
  if (/(^|\.)archive\.org$/i.test(u.hostname) && !/^\/download\//.test(u.pathname)) return archive(u);
  if (VIDEO_EXT.test(u.pathname) && !/\/wiki\//.test(u.pathname)) return { title: decodeURIComponent2(u.pathname.split('/').pop()), text: '', videos: [{ src: url, label: 'Vidéo' }], items: [] };
  var p = await get(url);
  if (/^(video|audio)\//.test(p.type) || /mpegurl/i.test(p.type)) return { title: u.hostname, text: '', videos: [{ src: p.url, label: 'Vidéo' }], items: [] };
  if (/<meta[^>]+content="PeerTube"|<peertube-app|window\.PeerTubeServerConfig/i.test(p.body)) return peertube(new URL(p.url));
  var r = parseHtml(p.body, p.url);
  if (!r.videos.length) r.note = r.items.length ? 'Pas de vidéo lisible directement sur cette page. Essaie un des liens ci-dessous.' : 'Rien de lisible ici : ce site fabrique sa page en JavaScript ou cache ses vidéos.';
  return r;
}

module.exports = function (req, res) {
  var url = h.query(req).url || '';
  if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
  function send(code, o) { res.statusCode = code; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(o)); }
  var bad = url ? h.checkUrl(url) : 'adresse manquante';
  if (bad) return send(400, { ok: false, error: bad });
  return read(url).then(function (r) { r.ok = true; r.url = url; send(200, r); }, function (e) { send(502, { ok: false, error: (e.cause && e.cause.code) || e.message }); });
};
