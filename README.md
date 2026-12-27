# Banc de test — lecteurs vidéo alternatifs

Objectif : comparer, sur une même vidéo, plusieurs façons de lire une vidéo dans des navigateurs
où `<video>` se fige (autoplay bloqué, codec absent, vieux moteur).

## Solutions testées (une carte par solution sur la page)

| # | Solution | Repose sur | Son | Poids (20 s) |
|---|----------|-----------|-----|--------------|
| 1 | `<video>` natif | mp4 H.264 / webm VP8 | oui | ~1 Mo |
| 2 | Sprites + `<canvas>` | canvas 2D + `<audio>` | oui (audio séparé) | ~2,2 Mo + 0,3 Mo |
| 3 | Sprites + CSS `background-position` | rien (IE6 ok) + `<audio>` | oui (audio séparé) | idem |
| 4 | Séquence de JPEG + `<img>` | rien + `<audio>` | oui (audio séparé) | ~2,2 Mo (240 fichiers) |
| 5 | jsmpeg (MPEG-1 décodé en JS) | typed arrays, canvas/WebGL, Web Audio | oui | ~4 Mo |
| 6 | GIF animé | rien | non | ~3,8 Mo |
| 7 | Auto : natif → sprites en secours | — | — | selon le chemin |

## Commandes

```bash
npm install                 # ffmpeg-static + ffprobe-static (ffmpeg fourni par npm)
npm run media               # génère public/media/ à partir de la vidéo source (pas `build` : Vercel le lancerait)
npm start                   # http://localhost:3000
```

Réglages du build par variables d'environnement, ex. :

```bash
SRC="/chemin/video.mp4" START=30 DURATION=15 FPS=15 W=640 npm run media
```

## Déploiement Vercel

Le site est 100 % statique (`public/`). Les médias générés sont committés (Vercel n'a pas la vidéo source).

```bash
git init && git add -A && git commit -m "banc de test lecteurs vidéo"
npx vercel          # ou lier le dépôt GitHub dans le dashboard Vercel
```

## Tester vite

- `http://localhost:3000/?auto` lance automatiquement toutes les cartes 1 s après le chargement.
- Le tableau en haut de page résume ce que le navigateur supporte (codecs, canvas, WebGL, Web Audio…) :
  fais-en une capture pour chaque navigateur testé.
- Dans chaque carte : `fps réel` = images réellement affichées par seconde, `sautées` = frames ignorées
  parce que la machine ne suivait pas, `attentes` = fois où l'image n'était pas encore téléchargée.

## Plein écran : 5 méthodes testées par cadre

| Bouton | Mécanisme | Cache la barre du navigateur ? |
|---|---|---|
| A · API cadre | `requestFullscreen()` (préfixes webkit/moz/ms) sur le cadre | oui, si le navigateur l'autorise |
| B · API page | même API sur `document.documentElement` + CSS qui ne laisse que le cadre | oui, si autorisé ; sinon retombe sur C |
| C · CSS fixe | `position:fixed` plein viewport + `scrollTo(0,1)` (masque la barre d'adresse sur vieux mobiles) | non sur bureau, partiel sur mobile |
| D · iOS vidéo | `video.webkitEnterFullscreen()` (Safari iOS, cartes 1 et 7 seulement) | oui |
| E · Popup | `window.open(..., 'fullscreen=yes,toolbar=no,location=no')` vers `player.html` | seulement sur de vieux IE ; ailleurs simple fenêtre |

`player.html?s=<id>` affiche un seul lecteur plein fenêtre (ids : `native`, `sprites-canvas`, `sprites-css`,
`frames`, `jsmpeg`, `gif`, `auto`), pratique pour tester F11 ou « Ajouter à l'écran d'accueil ».
Le journal sous chaque cadre indique la raison d'un refus (`NotAllowedError`, API absente, popup bloquée…).
Sortie : Échap ou le bouton « ✕ Quitter ».

## Test automatisé

```bash
npm test     # pilote le Chrome installé (puppeteer-core), serveur lancé au préalable avec npm start
```

## Lecteur URL : n'importe quel mp4 en ligne → jsmpeg ([public/stream.html](public/stream.html))

jsmpeg ne lit que du MPEG-1, donc une vidéo en ligne doit être convertie. Ici c'est fait **à la volée,
sur Vercel**, par segments :

1. `GET /api/probe?url=…` : `ffmpeg -i` sur l'URL distante → durée, codecs (JSON).
2. `GET /api/stream?url=…&ss=120&t=120&q=360` : ffmpeg convertit les secondes 120→240 en MPEG-1/MP2
   (mpegts) et les envoie au fil de l'eau (réponse chunked). `-output_ts_offset` garde des timestamps
   continus d'un segment à l'autre.
3. Le navigateur ([public/js/stream.js](public/js/stream.js)) enchaîne les segments dans un seul
   décodeur jsmpeg via une source personnalisée (`fetch` en flux, ou XHR progressif sur les vieux
   navigateurs). Il attend 2 s de tampon avant de démarrer, se met en pause si les données prennent du
   retard, et un clic sur la barre relance une chaîne de segments à partir de la position voulue.

Pourquoi des segments : une fonction Vercel est limitée à **300 s** par requête (plan Hobby, Fluid
compute). Un segment de 120 s se convertit en ~5-30 s (la conversion MPEG-1 est ~20× temps réel ; le
réseau vers la source domine), donc on est loin de la limite et un film entier passe.

Réglages dans `vercel.json` : `maxDuration: 300` et `includeFiles` pour embarquer le binaire ffmpeg
(`ffmpeg-static`, copié dans `/tmp` et rendu exécutable au premier appel).

Limites : 1 processus ffmpeg par spectateur en cours de lecture (CPU facturé), les sources doivent
être des liens directs vers un fichier (pas de pages YouTube), et les URL privées/localhost sont
refusées. Les fichiers sont lus par ffmpeg via HTTP ; les serveurs sans support des requêtes Range
forcent un téléchargement séquentiel jusqu'au point de départ (plus lent pour les sauts).

## Lecteur de site ([public/site.html](public/site.html))

`GET /api/page?url=…` lit une page web et renvoie ses vidéos publiées ouvertement et ses liens (JSON).
`site.html` en affiche une version simplifiée et lit les vidéos dans jsmpeg. Internet Archive et PeerTube
passent par leur API publique. Limites : pages fabriquées en JavaScript, lecteurs intégrés d'autres sites,
vidéos protégées et YouTube ne sont pas pris en charge ; certains sites (Wikimedia) limitent les demandes.
