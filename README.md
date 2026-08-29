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
