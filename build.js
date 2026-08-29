/*
 * Génère tous les médias de test à partir d'une vidéo source, via ffmpeg (paquet ffmpeg-static).
 *
 * Usage : node build.js
 * Variables d'environnement (facultatives) :
 *   SRC=/chemin/video.mp4   vidéo source
 *   START=0                 début de l'extrait (secondes)
 *   DURATION=20             durée de l'extrait (secondes)
 *   FPS=12                  cadence des méthodes "image par image" (sprites, frames)
 *   W=480                   largeur des méthodes "image par image"
 *   NATIVE_W=640            largeur du mp4/webm/jsmpeg
 *   COLS=6 ROWS=6           grille d'une planche de sprites
 *   JPEG_Q=5                qualité JPEG ffmpeg (2 = meilleure, 31 = pire)
 *   GIF_FPS=10 GIF_W=320    réglages du GIF animé
 */
var path = require('path');
var fs = require('fs');
var execFileSync = require('child_process').execFileSync;
var ffmpeg = require('ffmpeg-static');
var ffprobe = require('ffprobe-static').path;

var env = process.env;
var SRC = env.SRC || '/Users/marceau/Downloads/Un monde sans chiffre (Akim Omiri).mp4';
var START = +(env.START || 0);
var DURATION = +(env.DURATION || 20);
var FPS = +(env.FPS || 12);
var W = +(env.W || 480);
var NATIVE_W = +(env.NATIVE_W || 640);
var COLS = +(env.COLS || 6);
var ROWS = +(env.ROWS || 6);
var JPEG_Q = +(env.JPEG_Q || 5);
var GIF_FPS = +(env.GIF_FPS || 10);
var GIF_W = +(env.GIF_W || 320);

var OUT = path.join(__dirname, 'public', 'media');
var SPRITES = path.join(OUT, 'sprites');
var FRAMES = path.join(OUT, 'frames');

if (!fs.existsSync(SRC)) {
  console.error('Vidéo source introuvable : ' + SRC);
  process.exit(1);
}

function rmrf(p) { if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true }); }
function mkdirp(p) { fs.mkdirSync(p, { recursive: true }); }

function run(label, args) {
  var t = Date.now();
  process.stdout.write('▶ ' + label + ' ... ');
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y'].concat(args), { stdio: 'inherit' });
  console.log('ok (' + ((Date.now() - t) / 1000).toFixed(1) + 's)');
}

function probe(file) {
  var out = execFileSync(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
    'stream=width,height', '-of', 'json', file]).toString();
  return JSON.parse(out).streams[0];
}

function dirSize(dir) {
  var total = 0;
  var files = fs.readdirSync(dir);
  for (var i = 0; i < files.length; i++) total += fs.statSync(path.join(dir, files[i])).size;
  return total;
}
function fileSize(f) { return fs.statSync(f).size; }
function human(b) {
  if (b > 1024 * 1024) return (b / 1024 / 1024).toFixed(2) + ' Mo';
  if (b > 1024) return (b / 1024).toFixed(0) + ' Ko';
  return b + ' o';
}

rmrf(SPRITES); rmrf(FRAMES);
mkdirp(SPRITES); mkdirp(FRAMES);

var input = ['-ss', String(START), '-t', String(DURATION), '-i', SRC];

console.log('Source : ' + SRC);
console.log('Extrait : ' + START + 's → ' + (START + DURATION) + 's\n');

// 1. Vidéo native : mp4 H.264 baseline (compatibilité max) + webm VP8
run('native.mp4 (H.264 baseline + AAC)', input.concat([
  '-vf', 'scale=' + NATIVE_W + ':-2', '-r', '25',
  '-c:v', 'libx264', '-profile:v', 'baseline', '-level', '3.0', '-pix_fmt', 'yuv420p',
  '-crf', '23', '-preset', 'medium',
  '-c:a', 'aac', '-b:a', '128k', '-ac', '2',
  '-movflags', '+faststart',
  path.join(OUT, 'native.mp4')
]));
run('native.webm (VP8 + Vorbis)', input.concat([
  '-vf', 'scale=' + NATIVE_W + ':-2', '-r', '25',
  '-c:v', 'libvpx', '-b:v', '800k', '-deadline', 'good', '-cpu-used', '1',
  '-c:a', 'libvorbis', '-q:a', '4', '-ac', '2',
  path.join(OUT, 'native.webm')
]));
run('poster.jpg', input.concat([
  '-frames:v', '1', '-vf', 'scale=' + NATIVE_W + ':-2', '-q:v', '3',
  path.join(OUT, 'poster.jpg')
]));

// 2. Piste audio seule (pour les lecteurs image par image)
run('audio.mp3', input.concat(['-vn', '-c:a', 'libmp3lame', '-b:a', '128k', '-ac', '2', path.join(OUT, 'audio.mp3')]));
run('audio.ogg', input.concat(['-vn', '-c:a', 'libvorbis', '-q:a', '4', '-ac', '2', path.join(OUT, 'audio.ogg')]));

// 3. Frames JPEG individuelles
run('frames/*.jpg (' + FPS + ' fps, ' + W + 'px)', input.concat([
  '-vf', 'fps=' + FPS + ',scale=' + W + ':-2', '-q:v', String(JPEG_Q),
  '-start_number', '0', path.join(FRAMES, 'f_%04d.jpg')
]));

// 4. Planches de sprites (tile)
run('sprites/*.jpg (grille ' + COLS + 'x' + ROWS + ')', input.concat([
  '-vf', 'fps=' + FPS + ',scale=' + W + ':-2,tile=' + COLS + 'x' + ROWS, '-q:v', String(JPEG_Q),
  '-start_number', '0', path.join(SPRITES, 's_%03d.jpg')
]));

// 5. MPEG-1 pour jsmpeg (pas de B-frames : jsmpeg ne les gère pas)
run('jsmpeg.ts (MPEG-1 + MP2)', input.concat([
  '-vf', 'scale=' + NATIVE_W + ':-2', '-r', '25',
  '-f', 'mpegts', '-c:v', 'mpeg1video', '-b:v', '1500k', '-bf', '0', '-g', '25',
  '-c:a', 'mp2', '-b:a', '128k', '-ar', '44100', '-ac', '2',
  path.join(OUT, 'jsmpeg.ts')
]));

// 6. GIF animé (comparaison)
run('anim.gif (' + GIF_FPS + ' fps, ' + GIF_W + 'px)', input.concat([
  '-vf', 'fps=' + GIF_FPS + ',scale=' + GIF_W + ':-2:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse',
  '-loop', '0', path.join(OUT, 'anim.gif')
]));

// Manifest
var frameFiles = fs.readdirSync(FRAMES).filter(function (f) { return /\.jpg$/.test(f); }).sort();
var sheetFiles = fs.readdirSync(SPRITES).filter(function (f) { return /\.jpg$/.test(f); }).sort();
var dim = probe(path.join(FRAMES, frameFiles[0]));
var gifDim = probe(path.join(OUT, 'anim.gif'));
var nativeDim = probe(path.join(OUT, 'native.mp4'));

var manifest = {
  generated: new Date().toISOString(),
  source: path.basename(SRC),
  start: START,
  duration: frameFiles.length / FPS,
  fps: FPS,
  frameWidth: dim.width,
  frameHeight: dim.height,
  totalFrames: frameFiles.length,
  native: { width: nativeDim.width, height: nativeDim.height, mp4: 'media/native.mp4', webm: 'media/native.webm', poster: 'media/poster.jpg' },
  audio: { mp3: 'media/audio.mp3', ogg: 'media/audio.ogg' },
  frames: { pattern: 'media/frames/f_%04d.jpg', count: frameFiles.length },
  sprites: { pattern: 'media/sprites/s_%03d.jpg', cols: COLS, rows: ROWS, perSheet: COLS * ROWS, count: sheetFiles.length },
  jsmpeg: { url: 'media/jsmpeg.ts' },
  gif: { url: 'media/anim.gif', width: gifDim.width, height: gifDim.height, fps: GIF_FPS },
  sizes: {
    'native.mp4': fileSize(path.join(OUT, 'native.mp4')),
    'native.webm': fileSize(path.join(OUT, 'native.webm')),
    'audio.mp3': fileSize(path.join(OUT, 'audio.mp3')),
    'audio.ogg': fileSize(path.join(OUT, 'audio.ogg')),
    'frames/': dirSize(FRAMES),
    'sprites/': dirSize(SPRITES),
    'jsmpeg.ts': fileSize(path.join(OUT, 'jsmpeg.ts')),
    'anim.gif': fileSize(path.join(OUT, 'anim.gif'))
  }
};
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));

console.log('\nRésumé (' + manifest.duration.toFixed(1) + 's, ' + manifest.totalFrames + ' frames à ' + FPS + ' fps, ' + dim.width + 'x' + dim.height + ') :');
var keys = ['native.mp4', 'native.webm', 'jsmpeg.ts', 'sprites/', 'frames/', 'audio.mp3', 'audio.ogg', 'anim.gif'];
for (var i = 0; i < keys.length; i++) {
  var k = keys[i];
  var pad = '                '.slice(k.length);
  console.log('  ' + k + pad + human(manifest.sizes[k]).replace(/^/, '      ').slice(-10) + '   (' + human(manifest.sizes[k] / manifest.duration) + '/s)');
}
console.log('\n→ public/media/manifest.json écrit.');
