// The 480x480 panel. Screens come from the settings page; rooms and devices come from Home Assistant.
const $ = (s, r = document) => r.querySelector(s), esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const device = location.hash.slice(1);
let C = null, H = { areas: [], entities: [] }, lang = 'en';

const WORDS = {
  en: { home: 'Home', climate: 'Climate', energy: 'Energy', security: 'Security', scenes: 'Scenes', media: 'Media', entities: 'Devices', dashboard: 'Dashboard', other: 'Other devices', lights: 'lights on', light: 'light on',
    offline: 'No contact with Home Assistant', failed: 'That did not work', dead: 'Not responding', hold: 'Hold to unlock', holdopen: 'Hold to open', holdoff: 'Hold to disarm', lock: 'Lock', open: 'Open', close: 'Close', stop: 'Stop', on: 'Turn on', off: 'Turn off', drag: 'Drag to turn on', alloff: 'Turn all off',
    play: 'Play', pause: 'Pause', next: 'Next', prev: 'Previous', volume: 'Volume', speed: 'Speed', position: 'Position', clean: 'Clean', dock: 'Dock', now: 'Now', today: 'Used today', solar: 'Solar today', hourly: 'Use per hour, last 24 hours', top: 'Using the most now', back: 'Back', room: 'indoor', start: 'Start', run: 'Run', press: 'Press', target: 'Target',
    nothing: 'Nothing to show yet', nothing_home: 'Create areas in Home Assistant and put your devices in them. They appear here by themselves.', nothing_climate: 'No air conditioner, heater or thermometer found.', nothing_energy: 'Set up the Energy dashboard in Home Assistant, or choose power sensors for this screen.', nothing_security: 'No locks, doors, windows or cameras found.', nothing_scenes: 'Create scenes or scripts in Home Assistant.', nothing_media: 'No speakers or TVs found.', nothing_entities: 'Choose devices for this screen in the Telinha settings.',
    token: 'Dashboards need your permission', token2: 'Open Telinha in Home Assistant and press "Allow dashboards".' },
  pt: { home: 'Casa', climate: 'Clima', energy: 'Energia', security: 'Portas', scenes: 'Cenas', media: 'Mídia', entities: 'Aparelhos', dashboard: 'Painel', other: 'Outros aparelhos', lights: 'luzes acesas', light: 'luz acesa',
    offline: 'Sem contato com o Home Assistant', failed: 'Não deu certo', dead: 'Sem resposta', hold: 'Segure pra abrir', holdopen: 'Segure pra abrir', holdoff: 'Segure pra desarmar', lock: 'Trancar', open: 'Abrir', close: 'Fechar', stop: 'Parar', on: 'Ligar', off: 'Desligar', drag: 'Arraste pra acender', alloff: 'Apagar todas',
    play: 'Tocar', pause: 'Pausar', next: 'Próxima', prev: 'Anterior', volume: 'Volume', speed: 'Velocidade', position: 'Posição', clean: 'Limpar', dock: 'Ir pra base', now: 'Agora', today: 'Gasto de hoje', solar: 'Solar de hoje', hourly: 'Consumo por hora, últimas 24 horas', top: 'Quem mais gasta agora', back: 'Voltar', room: 'ambiente', start: 'Iniciar', run: 'Executar', press: 'Apertar', target: 'Temperatura',
    nothing: 'Nada pra mostrar ainda', nothing_home: 'Crie áreas no Home Assistant e coloque seus aparelhos nelas. Eles aparecem aqui sozinhos.', nothing_climate: 'Nenhum ar-condicionado, aquecedor ou termômetro encontrado.', nothing_energy: 'Configure o painel de Energia do Home Assistant ou escolha medidores de potência pra esta tela.', nothing_security: 'Nenhuma fechadura, porta, janela ou câmera encontrada.', nothing_scenes: 'Crie cenas ou scripts no Home Assistant.', nothing_media: 'Nenhuma TV ou caixa de som encontrada.', nothing_entities: 'Escolha os aparelhos desta tela nas configurações do Telinha.',
    token: 'Os painéis precisam da sua permissão', token2: 'Abra o Telinha no Home Assistant e aperte "Permitir painéis".' },
};
const STATES = { pt: { on: 'ligado', off: 'desligado', open: 'aberto', closed: 'fechado', opening: 'abrindo', closing: 'fechando', locked: 'trancada', unlocked: 'destrancada', locking: 'trancando', unlocking: 'destrancando', jammed: 'emperrada', playing: 'tocando', paused: 'pausado', idle: 'parado', standby: 'em espera', buffering: 'carregando', docked: 'na base', cleaning: 'limpando', returning: 'voltando pra base', error: 'com erro', heat: 'aquecendo', cool: 'frio', auto: 'automático', heat_cool: 'automático', dry: 'desumidificar', fan_only: 'só vento', home: 'em casa', not_home: 'fora', disarmed: 'desarmado', armed_home: 'armado em casa', armed_away: 'armado', armed_night: 'armado pra noite', triggered: 'disparado', pending: 'aguardando', arming: 'armando', sunny: 'sol', 'clear-night': 'céu limpo', cloudy: 'nublado', partlycloudy: 'parcialmente nublado', rainy: 'chuva', pouring: 'chuva forte', lightning: 'raios', 'lightning-rainy': 'tempestade', fog: 'neblina', windy: 'vento', snowy: 'neve', mowing: 'cortando' }, en: { not_home: 'away', partlycloudy: 'partly cloudy', 'clear-night': 'clear', heat_cool: 'auto', fan_only: 'fan', armed_away: 'armed', armed_home: 'armed home', armed_night: 'armed night' } };
const BIN = { en: { door: ['closed', 'open'], motion: ['clear', 'motion'], moisture: ['dry', 'wet'], smoke: ['clear', 'smoke'], other: ['off', 'on'] }, pt: { door: ['fechada', 'aberta'], motion: ['parado', 'movimento'], moisture: ['seco', 'molhado'], smoke: ['normal', 'fumaça'], other: ['desligado', 'ligado'] } };
const DOORS = ['door', 'window', 'garage_door', 'opening'];
const w = (k) => WORDS[lang][k] ?? k;

// ---------- Home Assistant ----------
const S = {}, info = new Map(), domain = (e) => e.split('.')[0], st = (e) => S[e]?.state, at = (e) => S[e]?.attributes || {};
const alive = (e) => S[e] && !['unavailable', 'unknown'].includes(S[e].state);
const num = (e) => { const v = parseFloat(st(e)); return isFinite(v) ? v : null; };
const isOn = (e) => { const s = st(e), d = domain(e); return ({ climate: alive(e) && s !== 'off', water_heater: alive(e) && s !== 'off', media_player: ['on', 'playing', 'paused', 'buffering', 'idle'].includes(s), cover: ['open', 'opening', 'closing'].includes(s), valve: s === 'open', lock: ['unlocked', 'unlocking', 'jammed', 'open'].includes(s), vacuum: ['cleaning', 'returning'].includes(s), lawn_mower: ['mowing', 'returning'].includes(s), person: s === 'home', alarm_control_panel: alive(e) && s !== 'disarmed' })[d] ?? s === 'on'; };
const name = (e) => at(e).friendly_name || info.get(e)?.name || e;
const fmt = (v, d = 1) => (v == null ? '—' : v.toLocaleString(lang === 'pt' ? 'pt-BR' : 'en', { maximumFractionDigits: d }));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
let ws, id = 0, waiting = {}, online = false, sub = 0;
const send = (o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
const ask = (m) => new Promise((ok, no) => { if (!online) return no(new Error('offline')); waiting[++id] = { ok, no }; send({ id, ...m }); });
const call = (service, e, data = {}) => { const [d, s] = service.split('.'); return ask({ type: 'call_service', domain: d, service: s, service_data: data, target: e ? { entity_id: e } : undefined }).catch((x) => { console.warn(service, x.message); toast(w('failed')); if (e) for (const i of [e].flat()) if (truth[i]) S[i] = truth[i]; changed(); }); };
const truth = {};      // what Home Assistant last said, to undo what was shown early when a command fails
function connect() {
  ws = new WebSocket(new URL(`ws/${device}`, location.href.split('#')[0]).href.replace(/^http/, 'ws'));
  ws.onclose = () => { online = false; for (const p of Object.values(waiting)) p.no?.(new Error('offline')); waiting = {}; sub = 0; changed(); setTimeout(connect, 2000); };
  ws.onmessage = (q) => {
    const m = JSON.parse(q.data), p = waiting[m.id];
    if (m.type === 'telinha') configure(m);
    else if (m.type === 'telinha_house') gotHouse(m);
    else if (m.type === 'event') p?.ev?.(m.event);
    else if (m.type === 'result' && p && !p.ev) { delete waiting[m.id]; m.success ? p.ok(m.result) : p.no(new Error(m.error.message)); }
  };
}
function gotHouse(h) { H = h; info.clear(); for (const e of h.entities) info.set(e.id, e); subscribe(); if (C.screens.some((s) => s.type === 'energy')) readEnergy(); }
function subscribe() {
  if (!online) return;
  if (sub) { send({ id: ++id, type: 'unsubscribe_events', subscription: sub }); delete waiting[sub]; }
  const wanted = new Set(C.screens.flatMap((s) => s.entities || []));
  for (const e of H.entities) if (useful(e)) wanted.add(e.id);
  for (const a of H.areas) for (const e of [a.temp, a.hum]) if (e) wanted.add(e);
  sub = ++id; waiting[sub] = { ev: arrived }; send({ id: sub, type: 'subscribe_entities', entity_ids: [...wanted] });
}
function arrived(ev) {   // compact format: a = added, c = changed, r = removed
  for (const [e, x] of Object.entries(ev.a || {})) S[e] = truth[e] = { state: x.s, attributes: x.a || {} };
  for (const [e, { '+': m = {}, '-': f = {} }] of Object.entries(ev.c || {})) { const o = truth[e]; if (!o) continue; const a = { ...o.attributes, ...(m.a || {}) }; for (const k of f.a || []) delete a[k]; S[e] = truth[e] = { state: m.s ?? o.state, attributes: a }; }
  for (const e of ev.r || []) { delete S[e]; delete truth[e]; }
  window.ready = true; changed();
}
let due = 0; const changed = () => { due ||= setTimeout(() => { due = 0; draw(); }, 60); };

// ---------- what goes where ----------
const CONTROLS = ['light', 'climate', 'water_heater', 'media_player', 'cover', 'fan', 'switch', 'input_boolean', 'lock', 'vacuum', 'lawn_mower', 'humidifier', 'valve', 'alarm_control_panel', 'siren', 'button', 'input_button', 'scene', 'script'];
const SENSORS = ['temperature', 'humidity', 'power', 'energy', 'carbon_dioxide', 'pm25', 'pm10', 'illuminance', 'aqi', 'moisture', 'volatile_organic_compounds', ...DOORS, 'motion', 'occupancy', 'presence', 'smoke', 'gas', 'carbon_monoxide'];
const useful = (e) => { const d = domain(e.id); return ['weather', 'camera', 'person'].includes(d) || CONTROLS.includes(d) || (['sensor', 'binary_sensor'].includes(d) && SENSORS.includes(e.class)); };
const all = (f) => H.entities.filter(f).map((e) => e.id).filter((e) => S[e]);
const order = (l) => l.sort((a, b) => (CONTROLS.indexOf(domain(a)) + 99) % 99 - (CONTROLS.indexOf(domain(b)) + 99) % 99);
const inRoom = (a) => order(all((e) => (a ? e.area === a : !e.area) && useful(e) && (a || CONTROLS.includes(domain(e.id))) && !['weather', 'camera', 'person', 'scene', 'script'].includes(domain(e.id))));
const lights = (l) => l.filter((e) => domain(e) === 'light');
const chosen = (s, f) => (s.entities?.length ? s.entities.filter((e) => S[e]) : all(f));

const ICONS = { light: 'lightbulb', climate: 'thermostat', water_heater: 'water-boiler', media_player: 'speaker', cover: 'window-shutter', fan: 'fan', switch: 'power-socket', input_boolean: 'toggle-switch', lock: 'lock', vacuum: 'robot-vacuum', lawn_mower: 'robot-mower', humidifier: 'air-humidifier', valve: 'pipe-valve', alarm_control_panel: 'shield-home', siren: 'bullhorn', button: 'gesture-tap-button', input_button: 'gesture-tap-button', scene: 'palette', script: 'script-text', camera: 'cctv', person: 'account', weather: 'weather-partly-cloudy', sensor: 'eye', binary_sensor: 'checkbox-blank-circle-outline' };
const CLASS = { temperature: 'thermometer', humidity: 'water-percent', power: 'flash', energy: 'lightning-bolt', carbon_dioxide: 'molecule-co2', illuminance: 'brightness-5', motion: 'motion-sensor', occupancy: 'motion-sensor', presence: 'motion-sensor', moisture: 'water', smoke: 'smoke-detector', gas: 'gas-cylinder', tv: 'television', garage: 'garage', gate: 'gate', door: 'door-closed', garage_door: 'garage', window: 'window-closed', opening: 'square-outline', outlet: 'power-socket', pm25: 'air-filter', pm10: 'air-filter', aqi: 'air-filter' };
const OPEN = { door: 'door-open', window: 'window-open', garage: 'garage-open', garage_door: 'garage-open', opening: 'square-off-outline', gate: 'gate-open' };
const mdi = (n) => `<i class="mdi mdi-${esc(String(n).replace(/^mdi:/, ''))}"></i>`;
const icon = (e) => { const a = at(e), c = a.device_class, on = isOn(e); return mdi(a.icon || info.get(e)?.icon || (on && OPEN[c]) || (domain(e) === 'lock' && on && 'lock-open-variant') || (domain(e) === 'cover' && on && !c && 'window-shutter-open') || CLASS[c] || ICONS[domain(e)] || 'eye'); };
function state(e) {
  const s = st(e), a = at(e), d = domain(e); if (!alive(e) && !['scene', 'button', 'input_button'].includes(d)) return w('dead');
  if (d === 'sensor') { const n = num(e); return a.device_class === 'timestamp' ? new Date(s).toLocaleString(lang) : `${n == null || !a.unit_of_measurement ? s : fmt(n)}${a.unit_of_measurement ? (/^[°%]/.test(a.unit_of_measurement) ? '' : ' ') + a.unit_of_measurement : ''}`; }
  if (d === 'binary_sensor') { const c = a.device_class, t = BIN[lang]; return cap((t[c] || (DOORS.includes(c) ? t.door : ['occupancy', 'presence'].includes(c) ? t.motion : c === 'gas' ? t.smoke : t.other))[s === 'on' ? 1 : 0]); }
  if (d === 'light' && s === 'on' && a.brightness) return `${Math.max(1, Math.round(a.brightness / 2.55))}%`;
  if (d === 'fan' && s === 'on' && a.percentage) return `${a.percentage}%`;
  if (d === 'cover' && a.current_position > 0 && a.current_position < 100) return `${a.current_position}%`;
  if (d === 'climate') return `${s !== 'off' && a.temperature != null ? `${fmt(a.temperature)}° · ` : ''}${cap(word(s))}`;
  if (d === 'media_player' && isOn(e) && a.media_title) return a.media_title;
  if (['scene', 'button', 'input_button'].includes(d) || (d === 'script' && s === 'off')) return '';
  return cap(word(s));
}
const word = (s) => STATES[lang][s] || String(s).replace(/_/g, ' ');

// ---------- pieces ----------
const SHEETS = ['light', 'climate', 'media_player', 'cover', 'fan', 'lock', 'vacuum', 'lawn_mower', 'alarm_control_panel', 'valve', 'humidifier', 'water_heater'];
const risky = (e) => domain(e) === 'lock' || domain(e) === 'valve' || (domain(e) === 'cover' && ['garage', 'gate', 'door'].includes(at(e).device_class));
const oneTap = (e) => !risky(e) && ['light', 'switch', 'input_boolean', 'fan', 'humidifier', 'siren', 'scene', 'script', 'button', 'input_button'].includes(domain(e));
// inside a room its own name is noise: "Kitchen temperature" is just "Temperature"
const short = (e, r) => { const n = name(e); return r && n.toLowerCase().startsWith(`${r.toLowerCase()} `) ? cap(n.slice(r.length + 1)) : n; };
function tile(e, r) {
  const d = domain(e), on = isOn(e), blue = ['climate', 'media_player', 'cover', 'fan', 'vacuum', 'lawn_mower', 'person', 'humidifier'].includes(d), warn = on && (d === 'lock' || (d === 'binary_sensor' && [...DOORS, 'smoke', 'gas', 'moisture', 'carbon_monoxide'].includes(at(e).device_class)) || (d === 'cover' && risky(e)) || st(e) === 'triggered');
  const more = SHEETS.includes(d) && oneTap(e), t = state(e);
  return `<div class="tile ${warn ? 'warn' : on ? (blue ? 'cool' : 'on') : ''} ${S[e] && st(e) !== 'unavailable' ? '' : 'dead'}"><button class="act" ${oneTap(e) ? `data-tap="${esc(e)}"` : SHEETS.includes(d) ? `data-sheet="${esc(e)}"` : d === 'camera' ? `data-cam="${esc(e)}"` : ''}>${icon(e)}<span class="txt"><b>${esc(short(e, r))}</b>${t ? `<small class="cut">${esc(t)}</small>` : ''}</span></button>${more ? `<button class="more" data-sheet="${esc(e)}">${mdi('tune-variant')}</button>` : ''}</div>`;
}
const tiles = (l, r) => `<div class="grid">${l.map((e) => tile(e, r)).join('')}</div>`;
const empty = (k, ic = 'home-search-outline') => `<div class="empty">${mdi(ic)}<b>${w('nothing')}</b><span>${w(`nothing_${k}`)}</span></div>`;
const clock = (d = new Date()) => d.toLocaleTimeString(lang === 'pt' ? 'pt-BR' : lang, { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M/i, '');
const day = (d = new Date()) => cap(d.toLocaleDateString(lang === 'pt' ? 'pt-BR' : lang, { weekday: 'long', day: 'numeric', month: 'long' }));
const climateCard = (e) => { const a = at(e), on = isOn(e); return `<div class="card row between"><button class="row" data-sheet="${esc(e)}" style="flex:1"><span style="font-size:30px;color:var(--${on ? 'accent' : 'dim'})">${icon(e)}</span><span style="min-width:0"><b class="cut">${esc(name(e))}</b><small class="cut">${esc(cap(word(st(e))))}${a.current_temperature != null ? ` · ${fmt(a.current_temperature)}° ${w('room')}` : ''}</small></span></button>${a.temperature != null ? steps(e) : ''}</div>`; };
const steps = (e) => `<div class="row" style="flex:none"><button class="round" data-step="-1" data-e="${esc(e)}">${mdi('minus')}</button><div class="num" style="min-width:58px;text-align:center;font-size:28px${isOn(e) ? '' : ';color:var(--dim)'}">${fmt(at(e).temperature)}°</div><button class="round" data-step="1" data-e="${esc(e)}">${mdi('plus')}</button></div>`;
const lockBt = (e) => (isOn(e) ? `<button class="bt on" data-do="lock.lock" data-e="${esc(e)}">${mdi('lock')}${w('lock')}</button>` : `<button class="bt hold" data-hold="lock.unlock" data-e="${esc(e)}"><span>${w('hold')}</span></button>`);
const picture = (e) => { const p = at(e).entity_picture; return p ? `${p}${p.includes('?') ? '&' : '?'}t=${Math.floor(Date.now() / 1e4)}` : ''; };

// ---------- screens ----------
let current = 0, room = null, energy = null;
const VIEW = {
  home(s) {
    const areas = H.areas.map((a) => ({ ...a, list: inRoom(a.id) })).filter((a) => a.list.length), rest = inRoom(null);
    if (room != null) {
      const a = areas.find((x) => x.id === room) || { name: w('other'), list: rest }, l = lights(a.list), n = l.filter(isOn).length;
      return `<div class="head"><button class="round" data-back>${mdi('chevron-left')}</button><div class="grow"><h1 class="cut">${esc(a.name)}</h1><small>${climateOf(a)}</small></div>${l.length ? `<button class="pill ${n ? 'on' : ''}" data-all="${esc(l.join())}">${mdi('lightbulb-group')}${n ? w('off') : w('on')}</button>` : ''}</div>${tiles(a.list, a.name)}`;
    }
    const we = chosenWeather(), on = lights(H.entities.map((e) => e.id)).filter((e) => S[e] && isOn(e));
    const top = `<div class="head"><div class="time">${clock()}</div><div class="grow"><small class="cut">${esc(day())}</small><small class="cut">${online ? (we ? `${fmt(at(we).temperature, 0)}° ${esc(word(st(we)))}` : esc(C.home)) : `<span class="amber">${w('offline')}</span>`}</small></div>${on.length ? `<button class="pill on" data-lights>${mdi('lightbulb-on')}${on.length}</button>` : ''}</div>`;
    if (!areas.length && !rest.length) return top + empty('home');
    const cards = [...areas, ...(rest.length ? [{ id: '', name: w('other'), icon: 'mdi:dots-grid', list: rest }] : [])], three = cards.length > 6;
    return `${top}<div class="grid rooms ${three ? 'three' : ''}" style="max-height:${Math.ceil(cards.length / (three ? 3 : 2)) * 160}px">${cards.map((a) => { const n = lights(a.list).filter(isOn).length; return `<button class="card room ${n ? 'on' : ''}" data-room="${esc(a.id)}">${mdi(a.icon || 'texture-box')}${n ? `<i class="n">${n}</i>` : ''}<span><b class="cut">${esc(a.name)}</b><small class="cut">${climateOf(a) || '&nbsp;'}</small></span></button>`; }).join('')}</div>`;
  },
  climate(s) {
    const l = chosen(s, (e) => ['climate', 'water_heater', 'humidifier'].includes(domain(e.id)) || (domain(e.id) === 'sensor' && e.class === 'temperature' && e.area)), cl = l.filter((e) => ['climate', 'water_heater'].includes(domain(e)));
    const rooms = s.entities?.length ? [] : H.areas.map((a) => ({ name: a.name, t: tempOf(a) })).filter((a) => a.t != null), rest = l.filter((e) => !cl.includes(e) && (s.entities?.length || domain(e) !== 'sensor'));
    if (!cl.length && !rooms.length && !rest.length) return empty('climate', 'thermometer-off');
    return cl.map(climateCard).join('') + (rest.length ? tiles(rest) : '') + (rooms.length ? `<div class="grid three">${rooms.map((a) => `<div class="card"><small class="cut">${esc(a.name)}</small><div class="num" style="font-size:26px">${fmt(a.t)}°</div></div>`).join('')}</div>` : '');
  },
  energy(s) {
    const power = chosen(s, (e) => e.class === 'power' && domain(e.id) === 'sensor').map((e) => [e, (num(e) || 0) * (/^kW$/i.test(at(e).unit_of_measurement) ? 1000 : 1)]).filter((x) => x[1] >= 1 && !(energy?.rates || []).includes(x[0])).sort((a, b) => b[1] - a[1]).slice(0, energy?.hours ? 3 : 7);
    const now = (energy?.rates || []).filter((e) => num(e) != null);
    if (!power.length && !energy?.hours) return empty('energy', 'lightning-bolt-outline');
    const kwh = (v) => `<div class="num">${fmt(v)}<em> kWh</em></div>`;
    return (energy?.hours ? `<div class="grid"><div class="card"><small>${w('today')}</small>${kwh(energy.used)}</div>${now.length ? `<div class="card"><small>${w('now')}</small><div class="num amber">${fmt(now.reduce((t, e) => t + num(e) * (/^kW$/i.test(at(e).unit_of_measurement) ? 1000 : 1), 0), 0)}<em> W</em></div></div>` : energy.solar != null ? `<div class="card"><small>${w('solar')}</small>${kwh(energy.solar)}</div>` : ''}</div><div class="card"><small>${w('hourly')}</small>${chart(energy.hours)}</div>` : '')
      + (power.length ? `<div class="card stack" style="gap:8px"><small>${w('top')}</small>${power.map(([e, v]) => `<div class="row between"><span class="cut">${esc(name(e))}</span><b style="white-space:nowrap">${v >= 1000 ? `${fmt(v / 1000, 2)} kW` : `${fmt(v, 0)} W`}</b></div>`).join('')}</div>` : '');
  },
  security(s) {
    const l = chosen(s, (e) => ['lock', 'camera', 'alarm_control_panel'].includes(domain(e.id)) || DOORS.includes(e.class) || (domain(e.id) === 'cover' && ['garage', 'gate', 'door'].includes(e.class))), locks = l.filter((e) => domain(e) === 'lock'), cams = l.filter((e) => domain(e) === 'camera'), rest = l.filter((e) => !['lock', 'camera'].includes(domain(e)));
    if (!l.length) return empty('security', 'shield-off-outline');
    return (locks.length ? `<div class="grid">${locks.map((e) => `<div class="card stack"><div class="row"><span style="font-size:28px" class="${isOn(e) ? 'bad' : 'good'}">${icon(e)}</span><span><b class="cut">${esc(name(e))}</b><small class="${isOn(e) ? 'bad' : 'good'}">${esc(state(e))}</small></span></div>${lockBt(e)}</div>`).join('')}</div>` : '') + (rest.length ? tiles(rest) : '')
      + (cams.length ? `<div class="grid">${cams.map((e) => `<button class="card cam" data-cam="${esc(e)}"><img data-live="${esc(e)}" src="${esc(picture(e))}" onerror="this.style.opacity=0" onload="this.style.opacity=1"><b class="cut">${esc(name(e))}</b></button>`).join('')}</div>` : '');
  },
  scenes(s) { const l = chosen(s, (e) => ['scene', 'script'].includes(domain(e.id))); return l.length ? tiles(l) : empty('scenes', 'palette-outline'); },
  media(s) {
    const l = chosen(s, (e) => domain(e.id) === 'media_player').filter((e) => domain(e) === 'media_player').sort((a, b) => isOn(b) - isOn(a)); if (!l.length) return empty('media', 'speaker-off');
    return l.map((e) => { const a = at(e), p = picture(e), on = isOn(e); return `<div class="card row between"><button class="row" style="flex:1" data-sheet="${esc(e)}"><span class="art" ${p && on ? `style="background-image:url('${esc(p)}')"` : ''}>${p && on ? '' : icon(e)}</span><span><b class="cut">${esc(name(e))}</b><small class="cut">${esc([state(e), a.media_artist].filter(Boolean).join(' · '))}</small></span></button>${on ? `<button class="round" data-do="media_player.media_play_pause" data-e="${esc(e)}">${mdi(st(e) === 'playing' ? 'pause' : 'play')}</button>` : `<button class="round" data-do="media_player.turn_on" data-e="${esc(e)}">${mdi('power')}</button>`}</div>`; }).join('');
  },
  entities(s) { const l = (s.entities || []).filter((e) => S[e]); return l.length ? tiles(l) : empty('entities', 'gesture-tap'); },
  dashboard() { return `<div class="empty">${mdi('view-dashboard-outline')}<b>${w('token')}</b><span>${w('token2')}</span></div>`; },
};
const chosenWeather = () => H.entities.map((e) => e.id).find((e) => domain(e) === 'weather' && alive(e));
const sensorOf = (a, c) => (S[c === 'temperature' ? a.temp : a.hum] ? (c === 'temperature' ? a.temp : a.hum) : H.entities.find((e) => e.area === a.id && e.class === c && domain(e.id) === 'sensor' && num(e.id) != null)?.id);
const tempOf = (a) => { const e = a.id ? sensorOf(a, 'temperature') : null; if (e) return num(e); const c = H.entities.find((x) => x.area === a.id && a.id && domain(x.id) === 'climate' && at(x.id).current_temperature != null); return c ? at(c.id).current_temperature : null; };
const climateOf = (a) => { if (!a.id) return ''; const t = tempOf(a), h = sensorOf(a, 'humidity'); return [t != null && `${fmt(t)}°`, h && num(h) != null && `${fmt(num(h), 0)}%`].filter(Boolean).join(' · '); };
function chart(h) {
  const W = 424, HH = 104, mx = Math.max(.1, ...h.map((x) => x.v)), l = W / h.length;
  return `<svg viewBox="0 0 ${W} ${HH + 20}" width="100%" style="display:block;margin-top:6px">${h.map((x, i) => { const y = Math.max(1, (HH * x.v) / mx), t = new Date(x.t).getHours(); return `<rect x="${i * l + 1.5}" y="${HH - y}" width="${l - 3}" height="${y}" rx="3" fill="#ffc14d"/>${t % 6 ? '' : `<text x="${i * l + l / 2}" y="${HH + 16}" fill="#9aabba" font-size="13" text-anchor="middle">${t}h</text>`}`; }).join('')}</svg>`;
}
async function readEnergy() {
  const prefs = await ask({ type: 'energy/get_prefs' }).catch(() => null), src = prefs?.energy_sources || [], ids = (t, k) => src.filter((s) => s.type === t).flatMap((s) => [s[k], ...(s.flow_from || []).map((f) => (k === 'stat_energy_from' ? f[k] : null)), ...(s.flow_to || []).map((f) => (k === 'stat_energy_to' ? f[k] : null))]).filter(Boolean);
  const plus = [...ids('grid', 'stat_energy_from'), ...ids('solar', 'stat_energy_from'), ...ids('battery', 'stat_energy_from')], minus = [...ids('grid', 'stat_energy_to'), ...ids('battery', 'stat_energy_to')], solar = ids('solar', 'stat_energy_from');
  if (!plus.length) { energy = null; return; }
  const from = new Date(Date.now() - 23 * 36e5); from.setMinutes(0, 0, 0); const midnight = new Date().setHours(0, 0, 0, 0);
  const r = await ask({ type: 'recorder/statistics_during_period', start_time: new Date(Math.min(from, midnight)).toISOString(), statistic_ids: [...plus, ...minus], period: 'hour', types: ['change'], units: { energy: 'kWh' } }).catch(() => null); if (!r) return;
  const hours = {}; let used = 0, sun = 0;
  for (let t = +from; t <= Date.now(); t += 36e5) hours[t] = 0;
  for (const [e, l] of Object.entries(r)) for (const x of l) { const v = (x.change || 0) * (minus.includes(e) ? -1 : 1); if (x.start in hours) hours[x.start] += v; if (x.start >= midnight) { used += v; if (solar.includes(e)) sun += v; } }
  energy = { hours: Object.entries(hours).map(([t, v]) => ({ t: +t, v: Math.max(0, v) })), used: Math.max(0, used), solar: solar.length ? sun : null, rates: src.filter((s) => s.type === 'grid').map((s) => s.stat_rate).filter(Boolean) };
  changed();
}

// dashboards run inside the page, signed in with the token given in the settings
function frame(s, i) {
  let f = $(`#frames [data-i="${i}"]`); const z = (s.zoom || 100) / 100;
  if (!f) {
    f = document.createElement('iframe'); f.dataset.i = i; $('#frames').append(f);
    f.onload = () => { try { const d = f.contentWindow; for (const t of ['pointerdown', 'pointermove']) d.addEventListener(t, touched, true); kiosk(d); } catch { /* the page went somewhere else */ } };
    f.src = s.path;
  }
  Object.assign(f.style, { width: `${480 / z}px`, height: `${(480 - (C.screens.length > 1 ? 72 : 0)) / z}px`, transform: `scale(${z})` });
  return f;
}
const kiosk = (d, n = 0) => { d.dispatchEvent(new d.CustomEvent('hass-kiosk-mode', { detail: { enable: true } })); if (n < 20) setTimeout(() => kiosk(d, n + 1), 500); };

// ---------- drawing ----------
let last = '', down = false, bar = null, sheet = null;
function draw() {
  if (!C || down) return;
  const s = C.screens[current], isFrame = s.type === 'dashboard' && C.dashboard_token;
  for (const f of $('#frames').children) f.hidden = !(isFrame && +f.dataset.i === current);
  $('#screen').hidden = isFrame;
  if (isFrame) frame(s, current).hidden = false;
  else { const h = (online || Object.keys(S).length ? VIEW[s.type](s) : `<div class="empty">${mdi('home-assistant')}<b>${w('offline')}</b></div>`); if (h !== last) { last = h; $('#screen').innerHTML = h; } }
  if (sheet) sheet();
  if (!$('#sleep').hidden && C.display.clock) sleepFace();
}
function show(i) { shut(); if (i === current && room == null) $('#screen').scrollTop = 0; current = i; room = null; last = ''; for (const b of $('#menu').children) b.classList.toggle('on', +b.dataset.i === i); draw(); $('#screen').scrollTop = 0; if (C.screens[i].type === 'energy') readEnergy().catch(() => {}); }
const DEFAULT_ICON = { home: 'home-variant', climate: 'thermometer', energy: 'lightning-bolt', security: 'shield-lock', scenes: 'palette', media: 'music', entities: 'view-grid', dashboard: 'view-dashboard' };
function configure(c) {
  const before = C && JSON.stringify([C.screens, C.dashboard_token]); online = true; C = c; lang = c.language?.startsWith('pt') ? 'pt' : 'en'; document.documentElement.lang = c.language || 'en';
  if (c.dashboard_token) localStorage.setItem('hassTokens', JSON.stringify({ hassUrl: location.origin, clientId: `${location.origin}/`, access_token: c.dashboard_token, token_type: 'Bearer', refresh_token: '', expires_in: 1e9, expires: Date.now() + 1e13 }));
  else localStorage.removeItem('hassTokens');
  if (before !== JSON.stringify([c.screens, c.dashboard_token])) $('#frames').innerHTML = '';
  document.body.classList.toggle('single', c.screens.length < 2);
  $('#menu').innerHTML = c.screens.map((s, i) => `<button data-i="${i}">${mdi(s.icon || DEFAULT_ICON[s.type])}<span class="cut">${esc(s.name || w(s.type))}</span></button>`).join('');
  if (sub && before) subscribe(); else send({ telinha: 'house' });
  show(Math.min(current, c.screens.length - 1)); light(true);
}
let toastT; function toast(t) { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { e.hidden = true; }, 2500); }

// ---------- sheets ----------
const shut = () => { sheet = null; $('#sheet').classList.remove('open'); $('#shade').hidden = true; };
let sheetLast = '';
const openSheet = (f) => { sheetLast = ''; sheet = () => { if (bar) return; const h = f(); if (h == null) return shut(); if (h !== sheetLast) { sheetLast = h; $('#sheet').innerHTML = h; } }; sheet(); if (!sheet) return; $('#sheet').classList.add('open'); $('#shade').hidden = false; };
const title = (t, sub = '') => `<div class="row between"><div><h2 class="cut">${esc(t)}</h2><small class="cut">${esc(sub)}</small></div><button class="round" data-close>${mdi('close')}</button></div>`;
const slider = (e, kind, v, text) => `<div class="bar ${kind === 'brightness' ? '' : 'blue'}" data-bar="${kind}" data-e="${esc(e)}"><div style="width:${v}%"></div><span>${esc(text)}</span></div>`;
const doBt = (s, e, t, ic, cls = '') => `<button class="bt ${cls}" data-do="${s}" data-e="${esc(e)}">${ic ? mdi(ic) : ''}${esc(t)}</button>`;
const holdBt = (s, e, t) => `<button class="bt hold" data-hold="${s}" data-e="${esc(e)}"><span>${t}</span></button>`;
const COLORS = [['#ffd9a0', { color_temp_kelvin: 2700 }], ['#fff', { color_temp_kelvin: 6000 }], ['#ff3b30', { rgb_color: [255, 30, 20] }], ['#ff9500', { rgb_color: [255, 120, 0] }], ['#34c759', { rgb_color: [30, 255, 60] }], ['#38b6ff', { rgb_color: [0, 140, 255] }], ['#5e5ce6', { rgb_color: [60, 40, 255] }], ['#ff4fd8', { rgb_color: [255, 30, 200] }]];
const SHEET = {
  light(e) {
    const m = at(e).supported_color_modes || [], on = isOn(e), dim = m.some((x) => x !== 'onoff'), rgb = m.some((x) => ['hs', 'rgb', 'xy', 'rgbw', 'rgbww'].includes(x)), white = m.includes('color_temp') || m.includes('rgbww'), v = on ? Math.max(1, Math.round((at(e).brightness ?? 255) / 2.55)) : 0;
    const c = COLORS.map((x, i) => [x, i]).filter(([x]) => (x[1].rgb_color ? rgb : white));
    return (dim ? slider(e, 'brightness', v, on ? `${v}%` : w('drag')) : '') + (c.length ? `<div class="colors" style="grid-template-columns:repeat(${c.length},1fr)">${c.map(([x, i]) => `<button style="background:${x[0]}" data-color="${i}" data-e="${esc(e)}"></button>`).join('')}</div>` : '') + `<button class="bt ${on ? '' : 'lit'}" style="flex:none" data-tap="${esc(e)}">${w(on ? 'off' : 'on')}</button>`;
  },
  climate(e) { const a = at(e), m = (a.hvac_modes || []).slice(0, 8); return (a.temperature != null ? `<div class="row between"><b>${w('target')}</b>${steps(e)}</div>` : '') + `<div class="grid three" style="gap:8px">${m.map((x) => `<button class="bt ${st(e) === x ? 'on' : ''}" data-mode="${x}" data-e="${esc(e)}"><span class="cut">${esc(cap(x === 'off' ? w('off') : word(x)))}</span></button>`).join('')}</div>`; },
  water_heater(e) { return `${at(e).temperature != null ? steps(e) : ''}<div class="row">${doBt('water_heater.turn_off', e, w('off'))}${doBt('water_heater.turn_on', e, w('on'), '', 'on')}</div>`; },
  media_player(e) { const a = at(e), on = isOn(e), v = Math.round((a.volume_level ?? 0) * 100); return (on && a.volume_level != null ? slider(e, 'volume', v, `${w('volume')} ${v}%`) : '') + (on ? `<div class="row">${doBt('media_player.media_previous_track', e, '', 'skip-previous')}${doBt('media_player.media_play_pause', e, w(st(e) === 'playing' ? 'pause' : 'play'), st(e) === 'playing' ? 'pause' : 'play', 'on')}${doBt('media_player.media_next_track', e, '', 'skip-next')}</div>` : '') + doBt(`media_player.turn_${on ? 'off' : 'on'}`, e, w(on ? 'off' : 'on'), 'power').replace('class="bt', 'style="flex:none" class="bt'); },
  cover(e) { const p = at(e).current_position; return (p != null && !risky(e) && at(e).supported_features & 4 ? slider(e, 'position', p, `${w('position')} ${p}%`) : '') + `<div class="row">${risky(e) ? holdBt('cover.open_cover', e, w('holdopen')) : doBt('cover.open_cover', e, w('open'), 'arrow-up')}${doBt('cover.stop_cover', e, w('stop'), 'stop')}${doBt('cover.close_cover', e, w('close'), 'arrow-down')}</div>`; },
  valve(e) { return `<div class="row">${holdBt('valve.open_valve', e, w('holdopen'))}${doBt('valve.close_valve', e, w('close'), '', 'on')}</div>`; },
  fan(e) { const p = at(e).percentage, on = isOn(e); return (p != null ? slider(e, 'speed', on ? p : 0, `${w('speed')} ${on ? p : 0}%`) : '') + `<button class="bt ${on ? '' : 'on'}" style="flex:none" data-tap="${esc(e)}">${w(on ? 'off' : 'on')}</button>`; },
  humidifier(e) { return `<button class="bt ${isOn(e) ? '' : 'on'}" style="flex:none" data-tap="${esc(e)}">${w(isOn(e) ? 'off' : 'on')}</button>`; },
  lock(e) { return `<div class="row">${lockBt(e)}</div>`; },
  vacuum(e) { return `<div class="row">${st(e) === 'cleaning' ? doBt('vacuum.pause', e, w('pause'), 'pause') : doBt('vacuum.start', e, w('clean'), 'play', 'on')}${doBt('vacuum.return_to_base', e, w('dock'), 'home-import-outline')}</div>`; },
  lawn_mower(e) { return `<div class="row">${st(e) === 'mowing' ? doBt('lawn_mower.pause', e, w('pause'), 'pause') : doBt('lawn_mower.start_mowing', e, w('start'), 'play', 'on')}${doBt('lawn_mower.dock', e, w('dock'), 'home-import-outline')}</div>`; },
  // ponytail: an alarm that wants a code can only be read here; add a keypad if people ask for it
  alarm_control_panel(e) { const f = at(e).supported_features || 0; if (at(e).code_format) return ''; return `<div class="row">${st(e) === 'disarmed' ? [[1, 'armed_home', 'arm_home'], [2, 'armed_away', 'arm_away'], [4, 'armed_night', 'arm_night']].filter(([b]) => f & b).map(([, t, s]) => doBt(`alarm_control_panel.alarm_${s}`, e, cap(word(t)))).join('') : holdBt('alarm_control_panel.alarm_disarm', e, w('holdoff'))}</div>`; },
};
const sheetFor = (e) => openSheet(() => (S[e] ? title(name(e), state(e)) + SHEET[domain(e)](e) : null));
const lightsSheet = () => openSheet(() => { const l = lights(H.entities.map((e) => e.id)).filter((e) => S[e] && isOn(e)); return l.length ? `${title(`${l.length} ${w(l.length > 1 ? 'lights' : 'light')}`)}<div class="grid" style="gap:8px">${l.slice(0, 8).map((e) => `<button class="bt lit" data-tap="${esc(e)}"><span class="cut">${esc(name(e))}</span></button>`).join('')}</div><button class="bt" style="flex:none" data-all="${esc(l.join())}">${w('alloff')}</button>` : null; });

// ---------- commands ----------
const early = (l, s, a = {}) => { for (const e of [l].flat()) if (S[e]) S[e] = { state: s ?? S[e].state, attributes: { ...S[e].attributes, ...a } }; changed(); };   // shown right away; Home Assistant confirms next
function toggle(l) {
  const e = l[0], d = domain(e);
  if (['scene', 'script'].includes(d)) return call(`${d}.turn_on`, e); if (['button', 'input_button'].includes(d)) return call(`${d}.press`, e);
  const v = l.filter(alive); if (!v.length) return toast(w('dead'));
  const on = !v.some(isOn); early(v, on ? 'on' : 'off'); call(`homeassistant.turn_${on ? 'on' : 'off'}`, v);
}
const stepT = {};
document.addEventListener('click', (ev) => {
  if (ev.target.id === 'shade') return shut();
  const b = ev.target.closest('button'); if (!b) return; const q = b.dataset, e = q.e;
  if (q.i != null) show(+q.i);
  else if ('close' in q) shut();
  else if ('back' in q) { room = null; last = ''; draw(); }
  else if (q.room != null) { room = q.room; draw(); $('#screen').scrollTop = 0; }
  else if ('lights' in q) lightsSheet();
  else if (q.all) toggle(q.all.split(','));
  else if (q.tap) toggle([q.tap]);
  else if (q.sheet) sheetFor(q.sheet);
  else if (q.color) { const c = COLORS[q.color][1]; early(e, 'on'); call('light.turn_on', e, c); }
  else if (q.mode) { early(e, q.mode); call('climate.set_hvac_mode', e, { hvac_mode: q.mode }); }
  else if (q.step) { const a = at(e), t = Math.min(a.max_temp ?? 35, Math.max(a.min_temp ?? 7, +(a.temperature + q.step * (a.target_temp_step || 1)).toFixed(1))); early(e, null, { temperature: t }); clearTimeout(stepT[e]); stepT[e] = setTimeout(() => call(`${domain(e)}.set_temperature`, e, { temperature: t }), 700); }
  else if (q.do) call(q.do, e);
  else if (q.cam) camera(q.cam);
});
const BAR = { brightness: (e, v) => { v = Math.max(1, v); early(e, 'on', { brightness: Math.round(v * 2.55) }); return ['light.turn_on', { brightness_pct: v }]; }, volume: (e, v) => { early(e, null, { volume_level: v / 100 }); return ['media_player.volume_set', { volume_level: v / 100 }]; }, position: (e, v) => ['cover.set_cover_position', { position: v }], speed: (e, v) => { early(e, v ? 'on' : 'off', { percentage: v }); return ['fan.set_percentage', { percentage: v }]; } };
const LABEL = { volume: () => `${w('volume')} `, position: () => `${w('position')} `, speed: () => `${w('speed')} `, brightness: () => '' };
const move = (ev) => { const r = bar.el.getBoundingClientRect(); bar.v = Math.round(Math.min(100, Math.max(0, ((ev.clientX - r.left) / r.width) * 100))); $('div', bar.el).style.width = `${bar.v}%`; $('span', bar.el).textContent = `${LABEL[bar.kind]()}${bar.v}%`; if (bar.kind === 'brightness' && performance.now() - bar.t > 300) { bar.t = performance.now(); apply(); } };
const apply = () => { const [s, d] = BAR[bar.kind](bar.e, bar.v); call(s, bar.e, d); };
let holdT;
document.addEventListener('pointerdown', (ev) => {
  down = true; const el = ev.target.closest('.bar'); if (el) { bar = { el, e: el.dataset.e, kind: el.dataset.bar, t: performance.now(), v: 0 }; move(ev); }
  const h = ev.target.closest('.hold'); if (h) { h.classList.add('go'); holdT = setTimeout(() => { h.classList.remove('go'); call(h.dataset.hold, h.dataset.e); }, 1200); }
});
document.addEventListener('pointermove', (ev) => bar && move(ev));
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, () => { if (bar) { apply(); bar = null; sheetLast = ''; } clearTimeout(holdT); $('.hold.go')?.classList.remove('go'); setTimeout(() => { down = false; changed(); }, 30); });

let fullT; const closeFull = () => { clearInterval(fullT); $('#full').hidden = true; $('#full').innerHTML = ''; };
function camera(e) {
  $('#full').hidden = false; $('#full').innerHTML = `<img><button class="pill">${mdi('chevron-left')}${w('back')}</button>`; $('#full button').onclick = (x) => { x.stopPropagation(); closeFull(); };
  const next = () => { const p = at(e).entity_picture, n = new Image(); if (!p) return; n.onload = () => { const i = $('#full img'); if (i) i.src = n.src; }; n.src = `${p}&t=${Date.now()}`; };
  clearInterval(fullT); next(); fullT = setInterval(next, 1500);
}

// ---------- rest ----------
let touchedAt = performance.now(), shown = -1;
const touched = () => { touchedAt = performance.now(); if (!$('#sleep').hidden) setTimeout(() => { $('#sleep').hidden = true; light(); }, 350); };   // the touch that wakes it does nothing else
for (const t of ['pointerdown', 'pointermove']) addEventListener(t, touched, true);
const night = () => { const h = new Date().getHours(), { night_from: a, night_to: b } = C.display; return a <= b ? h >= a && h < b : h >= a || h < b; };
const sleepFace = () => { $('#sleep').innerHTML = `<div class="time">${clock()}</div><small>${esc(day())}</small>`; };
function light(force) { const d = C.display, base = night() ? d.night : d.day, v = $('#sleep').hidden ? base : Math.round((base * d.idle_light) / 100); if (v !== shown || force) { shown = v; send({ telinha: 'light', value: v }); } }
setInterval(() => {
  if (!C) return; const s = (performance.now() - touchedAt) / 1000, d = C.display;
  if (d.back && s > d.back && $('#sleep').hidden && (current || room != null || sheet)) show(0);
  if (d.idle && s > d.idle * 60 && $('#sleep').hidden) { closeFull(); shut(); $('#sleep').hidden = false; $('#sleep').className = d.clock ? 'clock' : ''; $('#sleep').innerHTML = ''; if (d.clock) sleepFace(); }
  light();
}, 2000);
setInterval(() => { changed(); for (const i of document.querySelectorAll('[data-live]')) { const u = picture(i.dataset.live); if (u && i.getAttribute('src') !== u) i.src = u; } }, 10e3);
setInterval(() => online && send({ telinha: 'house' }), 10 * 60e3);     // new devices and rooms
connect();
Object.assign(window, { S, show, sheetFor });
