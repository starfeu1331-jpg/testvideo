const puppeteer = require('puppeteer-core');
const OUT = require('path').join(__dirname, 'out') + '/'; require('fs').mkdirSync(OUT, { recursive: true });
(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: 'new',
    args: ['--autoplay-policy=no-user-gesture-required', '--window-size=1400,1000', '--no-sandbox'],
    defaultViewport: { width: 1400, height: 1000 }
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
  await page.goto('http://localhost:3000/', { waitUntil: 'networkidle0' });
  await page.waitForSelector('#card-auto .stats');
  await page.click('#play-all');
  await new Promise(r => setTimeout(r, 4000));
  const stats = await page.$$eval('.card', cards => cards.map(c => c.id + ' | ' + c.querySelector('.state').textContent + ' | ' + c.querySelector('.stats').textContent));
  console.log('--- après 4 s de lecture ---'); stats.forEach(s => console.log(s));

  // C · CSS fixe sur la carte sprites-canvas
  const btns = await page.$$('#card-sprites-canvas .fs-row button');
  await btns[2].click();
  await new Promise(r => setTimeout(r, 700));
  const fsC = await page.$eval('#card-sprites-canvas .screen', s => s.className + ' ' + s.clientWidth + 'x' + s.clientHeight + ' stage=' + s.querySelector('.stage').style.transform);
  console.log('--- C · CSS fixe : ' + fsC);
  await page.screenshot({ path: OUT + 'e2e-fixed.png' });
  await page.keyboard.press('Escape');
  await new Promise(r => setTimeout(r, 300));
  console.log('après Échap : ' + await page.$eval('#card-sprites-canvas .screen', s => s.className + ' ' + s.clientWidth + 'x' + s.clientHeight + ' stage=' + s.querySelector('.stage').style.transform));

  // A · API cadre (headless : souvent refusé, on veut juste le message)
  await btns[0].click();
  await new Promise(r => setTimeout(r, 800));
  console.log('--- A/log : ' + await page.$eval('#card-sprites-canvas .log', l => l.innerText.split('\n').slice(-3).join(' // ')));
  await page.keyboard.press('Escape');
  // B · API page
  await btns[1].click();
  await new Promise(r => setTimeout(r, 800));
  console.log('--- B/log : ' + await page.$eval('#card-sprites-canvas .log', l => l.innerText.split('\n').slice(-3).join(' // ')));
  console.log('B screen : ' + await page.$eval('#card-sprites-canvas .screen', s => s.className + ' ' + s.clientWidth + 'x' + s.clientHeight));
  await page.click('#card-sprites-canvas .fs-close');
  await new Promise(r => setTimeout(r, 300));
  console.log('après ✕ : ' + await page.$eval('#card-sprites-canvas .screen', s => s.className + ' ' + s.clientWidth + 'x' + s.clientHeight));
  // D sur native
  const nb = await page.$$('#card-native .fs-row button');
  await nb[3].click();
  await new Promise(r => setTimeout(r, 300));
  console.log('--- D/log native : ' + await page.$eval('#card-native .log', l => l.innerText.split('\n').slice(-1)[0]));

  // page seule
  const p2 = await browser.newPage();
  p2.on('pageerror', e => errors.push('single pageerror: ' + e.message));
  await p2.setViewport({ width: 1280, height: 720 });
  await p2.goto('http://localhost:3000/player.html?s=frames', { waitUntil: 'networkidle0' });
  await p2.click('.controls button');
  await new Promise(r => setTimeout(r, 4000));
  console.log('--- page seule frames : ' + await p2.$eval('.stats', s => s.textContent));
  console.log('stage transform : ' + await p2.$eval('.stage', s => s.style.transform));
  await p2.screenshot({ path: OUT + 'e2e-single.png' });

  console.log('--- erreurs console : ' + (errors.length ? '\n' + errors.join('\n') : 'aucune'));
  await browser.close();
})().catch(e => { console.error('E2E FAIL', e); process.exit(1); });
