// The settings page. Everything saves by itself and shows up on the panel at once.
const $ = (s, r = document) => r.querySelector(s), esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const INSTALLER = 'https://hudsonbrendon.github.io/hapanel/';
let PT = navigator.language.startsWith('pt'); const t = (en, pt) => (PT ? pt : en);
const mdi = (n) => `<i class="mdi mdi-${esc(String(n).replace(/^mdi:/, ''))}"></i>`;
const api = async (method, path, body) => { const r = await fetch(`api/${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); if (!r.ok) throw new Error(await r.text()); return r.json(); };

let st, house, now = null, open = -1, adding = false, problem = '';
const dev = () => (now === 'preview' ? { id: 'preview', name: t('Try it', 'Experimentar'), ...st.preview } : st.devices.find((d) => d.id === now));
const DOORS = ['door', 'window', 'garage_door', 'opening'], dom = (e) => e.id.split('.')[0];
const TYPES = {
  home: { icon: 'home-variant', name: ['Home', 'Casa'], text: ['Your rooms, and everything in them', 'Seus cômodos e tudo que tem neles'] },
  climate: { icon: 'thermometer', name: ['Climate', 'Clima'], text: ['Air conditioning, heating, temperatures', 'Ar-condicionado, aquecimento, temperaturas'], pick: (e) => ['climate', 'water_heater', 'humidifier', 'fan'].includes(dom(e)) || e.class === 'temperature' },
  energy: { icon: 'lightning-bolt', name: ['Energy', 'Energia'], text: ['Use today and what is using the most', 'Consumo de hoje e quem mais gasta'], pick: (e) => e.class === 'power' && dom(e) === 'sensor' },
  security: { icon: 'shield-lock', name: ['Security', 'Portas'], text: ['Locks, doors, windows, cameras', 'Fechaduras, portas, janelas, câmeras'], pick: (e) => ['lock', 'camera', 'alarm_control_panel', 'cover'].includes(dom(e)) || DOORS.includes(e.class) },
  scenes: { icon: 'palette', name: ['Scenes', 'Cenas'], text: ['Scenes and scripts', 'Cenas e scripts'], pick: (e) => ['scene', 'script'].includes(dom(e)) },
  media: { icon: 'music', name: ['Media', 'Mídia'], text: ['TVs and speakers', 'TVs e caixas de som'], pick: (e) => dom(e) === 'media_player' },
  entities: { icon: 'view-grid', name: ['Devices', 'Aparelhos'], text: ['Only the devices you choose', 'Só os aparelhos que você escolher'], pick: () => true, must: true },
  dashboard: { icon: 'view-dashboard', name: ['Dashboard', 'Dashboard'], text: ['One of your own dashboards', 'Um dos seus dashboards'] },
};
const label = (s) => s.name || t(...TYPES[s.type].name), entity = (i) => house.entities.find((e) => e.id === i);

// ---------- live view: the same page the board shows ----------
let live, liveFor = null, retry;
function watch() {
  const want = document.hidden ? null : now; if (want === liveFor) return;
  liveFor = want; clearTimeout(retry); live?.close(); live = null; if (!want) return;
  $('#wait').textContent = t('Drawing the panel…', 'Desenhando a tela…');
  const s = live = new WebSocket(new URL(`api/preview/${want}`, location.href).href.replace(/^http/, 'ws')); s.binaryType = 'blob';
  s.onmessage = async (m) => { const b = await createImageBitmap(m.data); if (s !== live) return; $('#view').getContext('2d').drawImage(b, 0, 0); $('#wait').textContent = ''; };
  s.onclose = () => { if (s === live) { liveFor = null; retry = setTimeout(watch, 3000); } };
}
document.addEventListener('visibilitychange', watch);
const finger = (e) => { const r = $('#view').getBoundingClientRect(); live?.readyState === 1 && live.send(JSON.stringify(e ? [[((e.clientX - r.left) / r.width) * 480, ((e.clientY - r.top) / r.height) * 480]] : [])); };
let pressing = false;
$('#view').addEventListener('pointerdown', (e) => { pressing = true; e.target.setPointerCapture(e.pointerId); finger(e); });
$('#view').addEventListener('pointermove', (e) => pressing && finger(e));
for (const k of ['pointerup', 'pointercancel']) $('#view').addEventListener(k, () => { if (pressing) { pressing = false; finger(); } });

// ---------- drawing ----------
function draw() {
  document.documentElement.lang = PT ? 'pt-BR' : 'en';
  $('#tabs').innerHTML = [...st.devices.map((d) => `<button class="tab ${now === d.id && !adding ? 'on' : ''}" data-tab="${d.id}"><span class="dot ${d.online ? 'live' : ''}" title="${d.online ? t('Connected', 'Conectada') : t('Not connected', 'Desconectada')}"></span>${esc(d.name)}</button>`), ...(st.devices.length ? [] : [`<button class="tab ${adding ? '' : 'on'}" data-tab="preview">${mdi('eye')}${t('Try it', 'Experimentar')}</button>`]), `<button class="tab ${adding ? 'on' : ''}" data-act="adding">${mdi('plus')}${t('Add a panel', 'Adicionar tela')}</button>`].join('');
  drawPending();
  const d = dev();
  $('#hint').textContent = t('This is live: click it as if it were the panel.', 'É ao vivo: clique como se fosse a tela.');
  $('#cards').innerHTML = (adding ? howTo() : '') + (now === 'preview' && !adding ? `<div class="note">${t('No board yet? Set the screens up here and see how they look. The first panel you add starts from this.', 'Ainda não tem a placa? Monte as telas aqui e veja como ficam. A primeira tela que você adicionar já começa assim.')}</div>` : '') + screens(d) + display(d) + (now === 'preview' ? '' : panelCard(d));
  watch();
}
const drawPending = () => { $('#pending').innerHTML = st.pending.map((p) => `<div class="card row wrap" style="gap:20px"><div class="grow"><h2>${t('A new panel wants to connect', 'Uma tela nova quer se conectar')}</h2><p class="dim">${t('Is this the code on its screen?', 'É este o código que aparece nela?')}</p></div><span class="code">${p.code.slice(0, 3)} ${p.code.slice(3)}</span><button class="btn main" data-pair="${p.id}" data-code="${p.code}">${t('Yes, add it', 'Sim, adicionar')}</button></div>`).join(''); };
const howTo = () => `<div class="card"><h2>${t('Add a panel', 'Adicionar uma tela')}</h2><ol><li>${t('Get the board: <b>Guition ESP32-S3-4848S040</b> (4 inches, 480×480, touch).', 'Compre a placa: <b>Guition ESP32-S3-4848S040</b> (4 polegadas, 480×480, com toque).')}</li><li>${t('Plug it into a computer with a USB-C data cable and open the installer in Chrome or Edge. It installs everything and asks for your Wi-Fi.', 'Ligue no computador com um cabo USB-C de dados e abra o instalador no Chrome ou no Edge. Ele instala tudo e pede o seu Wi-Fi.')}</li><li>${t('The panel shows a six-digit code. The same code shows up here: press “Yes, add it”.', 'A tela mostra um código de seis números. O mesmo código aparece aqui: aperte “Sim, adicionar”.')}</li></ol><a class="btn main" href="${INSTALLER}" target="_blank" rel="noopener">${mdi('open-in-new')}${t('Open the installer', 'Abrir o instalador')}</a></div>`;
const iconBt = (act, i, ic, title, off) => `<button class="ic" data-act="${act}" data-i="${i}" title="${title}" aria-label="${title}" ${off ? 'disabled' : ''}>${mdi(ic)}</button>`;
function screens(d) {
  return `<div class="card"><h2>${t('Screens', 'Telas')}</h2><p class="dim">${t('They become the buttons at the bottom of the panel. The first one is where it starts.', 'Viram os botões de baixo da tela. A primeira é onde ela começa.')}</p>${d.screens.map((s, i) => `<div class="screen"><div class="row"><button class="name" data-act="open" data-i="${i}" aria-expanded="${open === i}">${mdi(s.icon || TYPES[s.type].icon)}<span>${esc(label(s))}</span><small>${esc(about(s))}</small></button>${iconBt('up', i, 'arrow-up', t('Move up', 'Subir'), !i)}${iconBt('down', i, 'arrow-down', t('Move down', 'Descer'), i === d.screens.length - 1)}${iconBt('remove', i, 'delete-outline', t('Remove', 'Tirar'), d.screens.length < 2)}</div>${open === i ? editor(s) : ''}</div>`).join('')}
  ${d.screens.length < 7 ? `<p class="dim" style="margin:18px 0 0">${t('Add a screen', 'Adicionar uma tela')}</p><div class="add">${Object.entries(TYPES).filter(([k]) => ['entities', 'dashboard'].includes(k) || !d.screens.some((s) => s.type === k)).map(([k, v]) => `<button data-new="${k}">${mdi(v.icon)}<span><b>${t(...v.name)}</b><br><small class="dim">${t(...v.text)}</small></span></button>`).join('')}</div>` : ''}</div>`;
}
const about = (s) => (s.type === 'dashboard' ? house.dashboards.find((d) => d.path === s.path)?.name || s.path : s.entities?.length ? `${s.entities.length} ${t(s.entities.length > 1 ? 'devices' : 'device', s.entities.length > 1 ? 'aparelhos' : 'aparelho')}` : TYPES[s.type].must ? t('choose the devices', 'escolha os aparelhos') : t('automatic', 'automática'));
function editor(s) {
  const T = TYPES[s.type], known = house.dashboards.some((d) => d.path === s.path);
  let h = `<div class="two"><label>${t('Name', 'Nome')}<input type="text" maxlength="24" data-k="name" value="${esc(s.name || '')}" placeholder="${esc(t(...T.name))}"></label><div class="field">${t('Icon', 'Ícone')}<button class="btn" data-act="icon" style="justify-self:start">${mdi(s.icon || T.icon)}${t('Change', 'Trocar')}</button></div></div>`;
  if (s.type === 'dashboard') h += (st.dashboards_ok ? '' : allow()) + `<label>Dashboard<select data-k="path">${house.dashboards.map((d) => `<option value="${esc(d.path)}" ${d.path === s.path ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}<option value="" ${known ? '' : 'selected'}>${t('Another address…', 'Outro endereço…')}</option></select></label>${known ? '' : `<label>${t('Address inside Home Assistant', 'Endereço dentro do Home Assistant')}<input type="text" data-k="path" value="${esc(s.path)}" placeholder="/lovelace/0"></label>`}<label>${t('Size of things', 'Tamanho das coisas')}: ${s.zoom || 100}%<input type="range" min="50" max="150" step="5" data-k="zoom" value="${s.zoom || 100}"></label>`;
  if (T.pick) {
    const picked = !!s.entities;
    h += T.must ? '' : `<div class="stack" style="gap:8px"><label class="opt"><input type="radio" name="auto" data-act="auto" ${picked ? '' : 'checked'}>${t('Automatic: everything Home Assistant has of this kind', 'Automática: tudo desse tipo que o Home Assistant tem')}</label><label class="opt"><input type="radio" name="auto" data-act="choose" ${picked ? 'checked' : ''}>${t('Only what I choose', 'Só o que eu escolher')}</label></div>`;
    if (picked || T.must) h += `<div class="chosen">${(s.entities || []).map((e, n) => `<div class="row"><span class="grow">${esc(entity(e)?.name || e)}</span>${iconBt('eup', n, 'arrow-up', t('Move up', 'Subir'), !n)}${iconBt('erm', n, 'close', t('Remove', 'Tirar'))}</div>`).join('')}</div><button class="btn" data-act="pick" style="justify-self:start">${mdi('playlist-plus')}${t('Choose devices', 'Escolher aparelhos')}</button>`;
  }
  return `<div class="edit">${h}</div>`;
}
const allow = () => `<div class="note"><span>${t('To show your dashboards, the panel signs in to Home Assistant as you. The key stays inside this app and you can cancel it in your profile, under Security.', 'Pra mostrar seus dashboards, a tela entra no Home Assistant como você. A chave fica guardada neste app e pode ser cancelada no seu perfil, em Segurança.')}</span><span class="err">${esc(problem)}</span>${parentHass() ? `<button class="btn main" data-act="allow" style="justify-self:start">${t('Allow dashboards', 'Permitir dashboards')}</button>` : `<label>${t('Paste a long-lived access token (profile → Security)', 'Cole um token de acesso de longa duração (perfil → Segurança)')}<input type="password" id="token" autocomplete="off"></label><button class="btn main" data-act="paste" style="justify-self:start">${t('Allow dashboards', 'Permitir dashboards')}</button>`}</div>`;
function display(d) {
  const x = d.display, range = (k, text, min = 5) => `<label>${text}: ${x[k]}%<input type="range" min="${min}" max="100" step="5" data-d="${k}" value="${x[k]}"></label>`, n = (k, text, max) => `<label>${text}<input type="number" min="0" max="${max}" data-d="${k}" value="${x[k]}"></label>`;
  return `<div class="card"><h2>${t('Light and rest', 'Brilho e descanso')}</h2><div class="stack" style="margin-top:12px"><div class="two">${range('day', t('Brightness by day', 'Brilho de dia'))}${range('night', t('Brightness at night', 'Brilho à noite'))}</div><div class="two">${n('night_from', t('Night starts at (hour)', 'A noite começa às (hora)'), 23)}${n('night_to', t('Night ends at (hour)', 'A noite termina às (hora)'), 23)}</div><div class="two">${n('idle', t('Rest after (minutes, 0 = never)', 'Descansar depois de (minutos, 0 = nunca)'), 240)}${range('idle_light', t('Light while resting', 'Brilho descansando'), 0)}</div><label class="opt"><input type="checkbox" data-d="clock" ${x.clock ? 'checked' : ''}>${t('Show a big clock while resting', 'Mostrar um relógio grande no descanso')}</label>${n('back', t('Go back to the first screen after (seconds, 0 = never)', 'Voltar pra primeira tela depois de (segundos, 0 = nunca)'), 3600)}</div></div>`;
}
const panelCard = (d) => `<div class="card"><h2>${t('This panel', 'Esta tela')}</h2><div class="stack" style="margin-top:12px"><label>${t('Name', 'Nome')}<input type="text" maxlength="40" id="devname" value="${esc(d.name)}"></label><label>${t('Turn the picture', 'Girar a imagem')}<select data-d="turn">${[0, 90, 180, 270].map((a) => `<option value="${a}" ${(d.display.turn || 0) === a ? 'selected' : ''}>${a ? `${a}°` : t('No', 'Não')}</option>`).join('')}</select></label><p class="dim">${d.online ? `${t('Connected', 'Conectada')} · ${esc(d.ip)} · ${t('version', 'versão')} ${esc(d.version)}` : t('Not connected. Is it plugged in?', 'Desconectada. Está na tomada?')}</p>${st.devices.length > 1 ? `<label>${t('Copy the screens from', 'Copiar as telas de')}<select id="copy"><option value="">—</option>${st.devices.filter((o) => o.id !== d.id).map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select></label>` : ''}<button class="btn bad" data-act="forget" style="justify-self:start">${t('Remove this panel', 'Remover esta tela')}</button></div></div>`;

// ---------- choosing ----------
let icons;
async function pickIcon(done) {
  icons ||= [...(await (await fetch('icons/mdi.css')).text()).matchAll(/\.mdi-([\w-]+)::?before/g)].map((m) => m[1]);
  const common = ['home-variant', 'sofa', 'bed', 'countertop', 'shower', 'desk', 'garage', 'tree', 'lightbulb-group', 'thermometer', 'air-conditioner', 'fan', 'lightning-bolt', 'solar-power', 'water', 'shield-lock', 'door', 'cctv', 'music', 'television', 'speaker', 'robot-vacuum', 'washing-machine', 'fridge', 'printer-3d', 'car', 'weather-partly-cloudy', 'calendar', 'heart', 'star', 'view-dashboard', 'view-grid', 'palette', 'movie-open', 'gamepad-variant', 'baby-face-outline', 'dog', 'flower'];
  dialog(t('Choose an icon', 'Escolha um ícone'), (q) => `<div class="icons">${(q ? icons.filter((i) => i.includes(q)).slice(0, 120) : common).map((i) => `<button data-icon="${i}" title="${i}" aria-label="${i}">${mdi(i)}</button>`).join('')}</div>`, t('Search in English: lamp, dog…', 'Busque em inglês: lamp, dog…'));
  $('#pick .list').onclick = (e) => { const b = e.target.closest('[data-icon]'); if (b) { $('#pick').close(); done(`mdi:${b.dataset.icon}`); } };
}
function pickEntities(s) {
  const l = house.entities.filter(TYPES[s.type].pick), rooms = [...house.areas, { id: null, name: t('No area', 'Sem área') }], norm = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  s.entities ||= [];
  dialog(t('Choose devices', 'Escolher aparelhos'), (q) => rooms.map((a) => { const x = l.filter((e) => e.area === a.id && norm(`${e.name} ${e.id} ${a.name}`).includes(norm(q))); return x.length ? `<h3>${esc(a.name)}</h3>${x.map((e) => `<label class="opt"><input type="checkbox" value="${esc(e.id)}" ${s.entities.includes(e.id) ? 'checked' : ''}><span>${esc(e.name)}<small>${esc(e.id)}</small></span></label>`).join('')}` : ''; }).join('') || `<p class="dim" style="padding:20px 0">${t('Nothing found.', 'Nada encontrado.')}</p>`, t('Search', 'Buscar'));
  $('#pick .list').onclick = null;
  $('#pick .list').onchange = (e) => { const v = e.target.value; s.entities = e.target.checked ? [...s.entities, v] : s.entities.filter((x) => x !== v); save(); };
  $('#pick').onclose = () => draw();
}
function dialog(title, list, hint) {
  const d = $('#pick'); d.onclose = null; d.innerHTML = `<div class="top"><h2>${title}</h2><input type="search" placeholder="${hint}" aria-label="${hint}"></div><div class="list">${list('')}</div><div class="end"><button class="btn main">${t('Done', 'Pronto')}</button></div>`;
  $('input', d).oninput = (e) => { $('.list', d).innerHTML = list(e.target.value.trim().toLowerCase()); }; $('.end button', d).onclick = () => d.close(); d.showModal();
}

// ---------- changes ----------
let saving; const save = (wait = 0) => { const d = dev(), id = now; clearTimeout(saving); saving = setTimeout(() => api('PUT', `device/${id}`, { ...(id === 'preview' ? {} : { name: d.name }), screens: d.screens, display: d.display }).catch((e) => console.error(e)), wait); };
const swap = (l, i, j) => { [l[i], l[j]] = [l[j], l[i]]; };
// inside Home Assistant this page can ask it directly for the key, so nobody has to copy anything
const parentHass = () => { try { return parent !== window && parent.document.querySelector('home-assistant')?.hass; } catch { return null; } };
async function token(get) { problem = ''; try { await api('PUT', 'token', { token: await get() }); st.dashboards_ok = true; } catch (e) { problem = e.message; } draw(); }
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button,input[type=radio]'); if (!b || b.closest('dialog')) return; const q = b.dataset, d = dev(), i = +q.i, s = d.screens[open];
  if (q.tab) { now = q.tab; open = -1; adding = false; return draw(); }
  if (q.pair) { await api('POST', `pair/${q.pair}`, { code: q.code }).catch(() => {}); now = q.pair; adding = false; b.disabled = true; return; }
  if (q.new) { d.screens.push({ type: q.new, ...(q.new === 'dashboard' ? { path: house.dashboards[0]?.path || '/lovelace', zoom: 100 } : q.new === 'entities' ? { entities: [] } : {}) }); open = d.screens.length - 1; save(); draw(); if (q.new === 'entities') pickEntities(d.screens[open]); return; }
  switch (q.act) {
    case 'adding': adding = !adding; break;
    case 'open': open = open === i ? -1 : i; break;
    case 'up': swap(d.screens, i, i - 1); open = -1; save(); break;
    case 'down': swap(d.screens, i, i + 1); open = -1; save(); break;
    case 'remove': d.screens.splice(i, 1); open = -1; save(); break;
    case 'icon': return pickIcon((n) => { s.icon = n; save(); draw(); });
    case 'auto': delete s.entities; save(); break;
    case 'choose': s.entities ||= []; draw(); return pickEntities(s);
    case 'pick': return pickEntities(s);
    case 'eup': swap(s.entities, i, i - 1); save(); break;
    case 'erm': s.entities.splice(i, 1); save(); break;
    case 'allow': return token(() => parentHass().callWS({ type: 'auth/long_lived_access_token', client_name: `HAPanel ${new Date().toISOString().slice(0, 16)}`, lifespan: 3650 }));
    case 'paste': return token(async () => $('#token').value);
    case 'forget': if (!confirm(t('Remove this panel and its screens?', 'Remover esta tela e a configuração dela?'))) return; await api('DELETE', `device/${now}`); st = await api('GET', 'state'); now = null; first(); break;
    default: return;
  }
  draw();
});
document.addEventListener('input', (ev) => {
  const e = ev.target, d = dev(), s = d?.screens[open]; if (e.closest('dialog')) return;
  if (e.id === 'devname') { d.name = e.value; save(600); }
  else if (e.dataset.k) { const k = e.dataset.k; if (k === 'zoom') { s.zoom = +e.value; e.parentNode.firstChild.textContent = `${t('Size of things', 'Tamanho das coisas')}: ${s.zoom}%`; } else if (e.value) s[k] = e.value; else if (k === 'path') s.path = '/'; else delete s[k]; save(e.type === 'text' || e.type === 'range' ? 500 : 0); }
  else if (e.dataset.d) { const k = e.dataset.d; d.display[k] = e.type === 'checkbox' ? e.checked : +e.value; if (e.type === 'range') e.parentNode.firstChild.textContent = e.parentNode.firstChild.textContent.replace(/\d+%$/, `${e.value}%`); save(300); }
});
document.addEventListener('change', (ev) => {
  const e = ev.target; if (e.closest('dialog')) return;
  if (e.id === 'copy' && e.value) { const o = st.devices.find((x) => x.id === e.value); dev().screens = structuredClone(o.screens); open = -1; save(); draw(); }
  else if (e.dataset.k || e.id === 'devname') draw();
});

const first = () => { if (!dev()) now = st.devices[0]?.id || 'preview'; };
async function poll() {   // who is connected and who wants in; what is being edited stays as it is here
  try {
    const n = await api('GET', 'state'), was = JSON.stringify([st.devices.map((d) => [d.id, d.online]), now]);
    if (JSON.stringify(n.pending) !== JSON.stringify(st.pending)) { st.pending = n.pending; drawPending(); }
    st.devices = n.devices.map((d) => { const o = st.devices.find((x) => x.id === d.id); return o ? Object.assign(o, { online: d.online, ip: d.ip, version: d.version }) : d; });
    first(); if (was !== JSON.stringify([st.devices.map((d) => [d.id, d.online]), now]) && !$('#pick').open && !document.activeElement?.matches('input[type=text]')) draw();
  } catch { /* the app is restarting */ }
  setTimeout(poll, 2000);
}
try { [st, house] = await Promise.all([api('GET', 'state'), api('GET', 'house')]); PT = house.language.startsWith('pt'); first(); draw(); poll(); } catch (e) { $('#cards').innerHTML = `<div class="card"><h2>${t('Home Assistant is not answering', 'O Home Assistant não está respondendo')}</h2><p class="dim">${t('Reload this page in a moment.', 'Recarregue esta página daqui a pouco.')}</p></div>`; }
