// The film is rendered by film/film.py; the frame numbers below are the ones in that file.
const html = document.documentElement, $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];
const store = (k, v) => { try { localStorage[k] = v; } catch { /* private window */ } };
$('#lang').onclick = () => { html.lang = html.lang === 'en' ? 'pt-BR' : 'en'; store('lang', html.lang); };
$('#theme').onclick = () => { html.dataset.theme = html.dataset.theme === 'dark' ? 'light' : 'dark'; store('theme', html.dataset.theme); };
const menu = (on) => { $('#menu').dataset.open = on; $('#open').setAttribute('aria-expanded', on); };
$('#open').onclick = () => menu($('#menu').dataset.open !== 'true');
$('#menu').onclick = (e) => e.target.closest('a') && menu(false);

const LAST = 380, HERO = 30, TRAVEL = 1;   // TRAVEL: screen heights between one chapter and the next
const CHAPTERS = [
  { id: 'hero', f: HERO, hold: 0.15 },
  { id: 'build', f: 72, to: 116, hold: 1.8 },
  { id: 'dash', f: 146, to: 184, hold: 1.7 },
  { id: 'touch', f: 208, to: 244, hold: 2.4 },
  { id: 'night', f: 272, to: 290, hold: 1 },
  { id: 'case', f: 320, to: LAST, hold: 3 },
];
const SCREENS = [['hero', 0], ['build', 58], ['dash', 130], ['touch', 194], ['night', 258], ['case', 306]];   // from which frame each screen is on
const SLIDE = [[208, .02], [212, .1], [240, 1], [250, 1], [262, .02]];   // the lamp in the film
const DARK = ['touch', 'night'];

// pieces of the real screenshots: [x, y, width, height, frame at which it pops in]
const PIECES = {
  build: ['home', [[14, 14, 452, 52, 82], [0, 408, 480, 72, 84], [14, 76, 144, 100, 86], [168, 76, 144, 100, 90], [322, 76, 144, 100, 94], [14, 186, 144, 100, 98], [168, 186, 144, 100, 102], [322, 186, 144, 100, 106], [14, 296, 144, 100, 110]]],
  dash: ['dash', [[0, 0, 480, 56, 130], [0, 408, 480, 72, 134], [6, 62, 468, 200, 160], [6, 266, 230, 142, 168], [242, 266, 232, 142, 176]]],
};
for (const [id, [shot, list]] of Object.entries(PIECES)) {
  $(`[data-screen="${id}"]`).innerHTML = list.map(([x, y, w, h, a]) => `<i class="shot pop ${shot}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;background-position:-${x}px -${y}px;--a:${a}"></i>`).join('');
}

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x) => x * x * (3 - 2 * x);
const STOPS = CHAPTERS.reduce((l, c, i) => { const a = i ? l[i - 1][1] + TRAVEL : 0; return [...l, [a, a + c.hold]]; }, []);
const LENGTH = STOPS.at(-1)[1];
const BANDS = STOPS.map(([a], i) => (i === 0 ? 0 : i === 1 ? 0.94 : a));
const bandAt = (v, y) => BANDS.reduce((now, top, i) => (v + y >= top ? i : now), 0);
const progress = (i, v) => clamp((v - STOPS[i][0] + 0.35) / (CHAPTERS[i].hold + 0.3));
function frameAt(v) {
  for (let i = 0; i < CHAPTERS.length; i++) {
    const c = CHAPTERS[i], [a, b] = STOPS[i], out = c.to ?? c.f, next = STOPS[i + 1];
    if (v <= b) return c.f + (out - c.f) * clamp((v - a) / (b - a));
    if (next && v < next[0]) return out + (CHAPTERS[i + 1].f - out) * ((v - b) / (next[0] - b));
  }
  return LAST;
}
function lamp(f) {
  for (let i = 1; i < SLIDE.length; i++) if (f <= SLIDE[i][0]) { const [a, x] = SLIDE[i - 1], [b, y] = SLIDE[i]; return x + (y - x) * clamp((f - a) / (b - a)); }
  return SLIDE.at(-1)[1];
}

const el = $('.story'), stage = $('.stage'), box = $('.film'), cv = $('canvas', box), ctx = cv.getContext('2d'), plane = $('.plane'), screens = $$('.screen'), chapters = CHAPTERS.map((c) => $(`[data-chapter="${c.id}"]`));
el.style.height = `${(LENGTH + 1) * 100}vh`;
stage.insertAdjacentHTML('beforebegin', CHAPTERS.map((c, i) => `<div class="band" data-band="${c.id}" style="top:${BANDS[i] * 100}vh;height:${((BANDS[i + 1] ?? LENGTH + 1) - BANDS[i]) * 100}vh"></div>${i ? `<span id="${c.id}" class="story-anchor" style="top:${(STOPS[i][0] + 0.05) * 100}vh"></span>` : ''}`).join(''));
$('.rail').innerHTML = CHAPTERS.slice(1).map((c) => `<a href="#${c.id}" style="flex-grow:${c.hold}"><i></i></a>`).join('');
const rail = $$('.rail a'), marks = $$('.rail i');
const names = () => rail.forEach((a, i) => a.setAttribute('aria-label', $(`h2 [data-l="${html.lang.slice(0, 2)}"]`, chapters[i + 1]).textContent));
new MutationObserver(names).observe(html, { attributeFilter: ['lang'] }); names();
if (location.hash.length > 1) document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' });   // the anchors did not exist when the page opened

const film = await (await fetch('film.json')).json();
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = Math.min(innerWidth, innerHeight) * devicePixelRatio < 1000 || innerWidth < 700, px = small ? 720 : 1280;
cv.width = cv.height = px;

let raf = 0, vw = 0, vh = 0, size = 0, drawn = -1, last = 0, pose = 0, clock = 0;
const past = () => -el.getBoundingClientRect().top / (el.offsetHeight / (LENGTH + 1));
const scrolled = () => clamp(past(), 0, LENGTH);
let intro = calm || scrolled() > 0.1 ? -1 : 0;   // -1: over
let at = scrolled(), cur = intro < 0 ? frameAt(at) : 0;

// ---- loading: the opening first, then one frame in ten, then the rest ----
// there are two films: the black stand for the light theme, the white one for the dark theme
const colour = () => (html.dataset.theme === 'dark' ? 'white' : 'black'), reels = { black: { blobs: [] }, white: { blobs: [] } };
const url = (c, name) => `film/${c}/${small ? 'sm' : 'lg'}/${name}.webp`;
let shown = colour(), { blobs } = reels[shown], stale = false;
const maps = new Map(), busy = new Set();
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
let queue = [...new Set(calm ? CHAPTERS.flatMap((c) => [c.f, c.to ?? c.f]) : [...range(HERO + 1, (i) => (intro < 0 ? Math.round(cur) : i)), ...range(LAST / 10 + 1, (i) => i * 10), ...range(LAST + 1, (i) => i)])];
async function pull() {
  while (queue.length) {
    const f = queue.shift(), mine = blobs;
    try { const r = await fetch(url(shown, String(f).padStart(4, '0'))); if (r.ok) mine[f] = await r.blob(); } catch { /* the nearest frame stands in */ }
    wake();
  }
}
const nearest = (f, has) => { for (let d = 0; d <= LAST; d++) { if (has(f - d)) return f - d; if (has(f + d)) return f + d; } return -1; };
// only the frames around the current one stay decoded
function decode(f, dir) {
  const near = nearest(f, (i) => !!blobs[i]), want = [near, ...range(10, (d) => f + (d + 1) * dir), ...range(4, (d) => f - (d + 1) * dir)];
  for (const i of want) {
    if (!blobs[i] || maps.has(i) || busy.has(i) || busy.size > 5) continue;
    const mine = blobs;
    busy.add(i);
    createImageBitmap(mine[i]).then((b) => { if (mine === blobs) maps.set(i, b); else b.close(); }, () => { mine[i] = undefined; }).finally(() => { busy.delete(i); wake(); });
  }
  for (const [i, b] of maps) if (Math.abs(i - f) > 16 && i !== near && i !== drawn) { b.close(); maps.delete(i); }
}

/** the matrix3d that lays the 480 x 480 screen on the board; null when it faces away */
function pin(f) {
  const m = film.m[f], p = (x, y) => { const w = m[2] * x + m[5] * y + m[11]; return [(m[0] * x + m[3] * y + m[9]) / w, (m[1] * x + m[4] * y + m[10]) / w]; };
  const [o, r, d] = [p(0, 0), p(480, 0), p(0, 480)];
  if ((r[0] - o[0]) * (d[1] - o[1]) - (r[1] - o[1]) * (d[0] - o[0]) < 0.002) return null;
  const col = (c) => [m[c * 3] * size, m[c * 3 + 1] * size, c === 2 ? 1 : 0, m[c * 3 + 2]];
  return `matrix3d(${[0, 1, 2, 3].flatMap(col).map((x) => +x.toFixed(7)).join()})`;
}

// wide: the stage stays on the right; phone: centred, and closer when there is nothing around the stand
function place(f) {
  const wide = vw > 820, near = (a, b) => ease(clamp((f - a) / 25)) * (1 - ease(clamp((f - b) / 25))), hero = 1 - ease(clamp((f - 34) / 26));
  size = wide ? Math.min(vh * 0.98, vw * 0.64) : Math.min(vh * 0.74, vw * 1.7) * (1 - 0.36 * hero - 0.34 * near(124, 184) - 0.34 * near(186, 252) - 0.32 * near(254, 400));
  const cx = vw * (wide ? 0.665 + 0.02 * hero : 0.5), cy = vh * (wide ? 0.53 : 0.38 - 0.06 * hero), s = box.style, k = pose, w = clock;
  s.width = s.height = `${size}px`;
  s.transform = `translate3d(${cx - size / 2}px, ${cy - size / 2 + k * size * 0.006 * Math.sin(w * 1.25)}px, 0)` + (k ? ` perspective(${size * 1.6}px) rotateY(${k * 4 * Math.sin(w * 0.8)}deg) rotateX(${k * 1.4 * Math.sin(w * 1.05 + 1)}deg)` : '');
}

// the opening again, in two layers, so that each tile can move over the rest
const layers = (reel, c) => { if (!calm && !reel.img) Promise.all(['base', 'tiles'].map(async (n) => createImageBitmap(await (await fetch(url(c, n))).blob()))).then((l) => { [reel.base, reel.img] = l; wake(); }, () => { /* they stay still */ }); };
layers(reels[shown], shown);
function float() {
  const { base, img } = reels[shown], moving = pose && img;
  ctx.clearRect(0, 0, px, px); ctx.drawImage(moving ? base : maps.get(HERO), 0, 0, px, px);
  if (!moving) return;
  film.hero.forEach(([x, y, w, h], i) => {
    const c = clock + i * 1.6;
    ctx.save();
    ctx.translate((x + w / 2 + pose * 0.006 * Math.sin(c * 0.9)) * px, (y + h / 2 + pose * 0.014 * Math.sin(c * 1.5)) * px);
    ctx.rotate(pose * 0.06 * Math.sin(c * 1.1 + 1));
    ctx.drawImage(img, x * img.width, y * img.height, w * img.width, h * img.height, -w / 2 * px, -h / 2 * px, w * px, h * px);
    ctx.restore();
  });
}

// the HTML screen follows the frame on the canvas, so the two never come apart
function attach(f) {
  const m = pin(f), id = SCREENS.reduce((now, [k, from]) => (f >= from ? k : now), 'hero');
  plane.style.visibility = m ? 'visible' : 'hidden';
  if (m) plane.style.transform = m;
  plane.style.setProperty('--f', calm ? CHAPTERS.find((c) => c.id === id).to ?? f : f);
  for (const s of screens) s.dataset.on = s.dataset.screen === id;
  if (id === 'touch') {
    const p = Math.max(.01, lamp(f)), text = `${Math.round(p * 100)}%`;
    plane.style.setProperty('--p', p); $('.slider b').textContent = $('.pct').textContent = text;
  }
}

function tick(now) {
  raf = 0;
  const dt = Math.min(64, now - (last || now - 16)); last = now;
  const v = scrolled(), wide = vw > 820;
  if (intro >= 0) {
    if (v > 0.1) intro = -1;
    else if (blobs[HERO] && blobs[Math.min(HERO, Math.ceil(cur) + 3)]) intro += dt / 2300;
    if (intro >= 1) intro = -1;
  }
  const ch = bandAt(v, 0.5);
  chapters.forEach((c, i) => {
    const away = v - clamp(v, STOPS[i][0], STOPS[i][1]), seen = 1 - clamp((Math.abs(away) - (wide ? 0.4 : 0.05)) / (wide ? 0.3 : 0.22));
    c.style.visibility = seen ? 'visible' : 'hidden'; c.style.opacity = seen;
    c.style.setProperty('--dy', `${-away * vh * (wide ? 1 : 0.35)}px`);
    const l = $$('.feats li', c), n = Math.min(l.length - 1, Math.floor(progress(i, v) * l.length));
    l.forEach((e, k) => { e.dataset.on = k === n; });
  });
  marks.forEach((m, i) => { m.style.transform = `scaleY(${clamp((v - BANDS[i + 1] + 0.5) / (CHAPTERS[i + 1].hold + TRAVEL))})`; });
  const goal = calm ? STOPS[STOPS.reduce((best, [a], i) => (v >= a - TRAVEL / 2 ? i : best), 0)][0] : v, forward = goal >= at;
  // at rest on the opening the stand sways; it straightens up before the film moves
  const resting = !calm && intro < 0 && goal <= STOPS[0][1] && at <= STOPS[0][1];
  clock += dt / 1000;
  pose += ((resting ? 1 : 0) - pose) * (1 - Math.exp(-dt / (resting ? 900 : 90)));
  if (!resting && pose < 0.02) pose = 0;
  const wait = !resting && pose > 0.15 && at <= STOPS[0][1];
  at = calm ? goal : wait ? Math.min(goal, STOPS[0][1]) : at + (goal - at) * (1 - Math.exp(-dt / 110));
  if (Math.abs(goal - at) < 0.0005) at = goal;
  cur = intro >= 0 ? HERO * (1 - (1 - intro) ** 3) : frameAt(at);

  const f = Math.round(cur); decode(f, forward ? 1 : -1);
  const show = nearest(f, (i) => maps.has(i));
  if (show === HERO) { float(); drawn = show; }
  else if (show >= 0 && (show !== drawn || stale)) { ctx.clearRect(0, 0, px, px); ctx.drawImage(maps.get(show), 0, 0, px, px); drawn = show; }
  if (show >= 0) stale = false;
  place(cur);
  if (drawn >= 0) attach(drawn);
  stage.dataset.glow = [0, 1].every((y) => !DARK.includes(CHAPTERS[bandAt(v, y)].id));
  stage.dataset.ink = DARK.includes(CHAPTERS[ch].id) ? 'light' : 'dark';
  const top = past() < LENGTH + 0.96 ? CHAPTERS[bandAt(v + Math.max(0, past() - LENGTH), 0.04)].id : '';
  if (top) html.dataset.band = top; else delete html.dataset.band;
  if (DARK.includes(top) || $('.closing').getBoundingClientRect().top < 34) html.dataset.scene = 'night'; else delete html.dataset.scene;
  if (intro >= 0 || pose || resting || at !== goal || (drawn !== f && busy.size)) wake(); else last = 0;
}
// the other film, starting with what is on the screen; the old picture stays until it arrives
function recolour() {
  if (colour() === shown) return;
  shown = colour(); ({ blobs } = reels[shown]); stale = true;
  for (const b of maps.values()) b.close();
  maps.clear();
  const f = Math.round(cur), far = (i) => Math.abs(i - f), all = calm ? CHAPTERS.flatMap((c) => [c.f, c.to ?? c.f]) : range(LAST + 1, (i) => i).sort((a, b) => (far(a) > 12) - (far(b) > 12) || (a % 10 > 0) - (b % 10 > 0) || far(a) - far(b)), idle = !queue.length;
  queue = [...new Set(all)].filter((i) => !blobs[i]);
  layers(reels[shown], shown);
  if (idle) range(8, pull);
  wake();
}
new MutationObserver(recolour).observe(html, { attributeFilter: ['data-theme'] });
function wake() { raf ||= requestAnimationFrame(tick); }
const measure = () => { vw = html.clientWidth; vh = innerHeight; wake(); };
addEventListener('scroll', wake, { passive: true });
addEventListener('resize', measure);
measure();
range(8, pull);
