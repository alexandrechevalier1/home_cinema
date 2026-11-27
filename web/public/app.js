// Interface web du home cinéma : même écran que l'app mobile (HomeCinemaScreen.tsx).
// Toutes les commandes passent par le boîtier (server.ts), qui parle aux appareils du réseau local.

const ACTIVITIES = ['film', 'tv', 'appletv', 'radio', 'cd'];
const ACTIVITY_ICONS = { film: 'movie', tv: 'tv', appletv: 'connected_tv', radio: 'radio', cd: 'album' };

const $ = (id) => document.getElementById(id);

/** Petit créateur d'éléments : h('button', { class: 'btn', onclick }, enfant, …) */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

const icon = (name) => h('span', { class: 'i', 'aria-hidden': 'true' }, name);

/** Bouton : `label` est toujours le nom accessible, même quand seule l'icône est affichée. */
function button({ label, icon: ic, iconOnly, variant = '', extra = '', onPress }, ...children) {
  const cls = ['btn', variant, iconOnly && 'icon-only', extra].filter(Boolean).join(' ');
  return h('button', { class: cls, 'aria-label': iconOnly ? label : null, onclick: () => { haptic(); onPress(); } },
    ic && icon(ic), !iconOnly && h('span', {}, label), ...children);
}

const haptic = () => navigator.vibrate?.(10);

/* ───────────── Échanges avec le boîtier ───────────── */

let state = { scenes: {}, radios: [], running: null, volume: null };
let log = [];

/* Télécommande affichée : mémorisée dans ce navigateur, ou choisie par l'adresse (…/#tv, #bluray, #cd, #radio). */
const REMOTES = ['bluray', 'cd', 'tv', 'radio', 'appletv'];
const hashRemote = () => (REMOTES.includes(location.hash.slice(1)) ? location.hash.slice(1) : null);
let remote = hashRemote() ?? (() => { try { return localStorage.getItem('remote'); } catch { return null; } })();

function setRemote(r) {
  remote = r;
  try { r ? localStorage.setItem('remote', r) : localStorage.removeItem('remote'); } catch { /* stockage indisponible */ }
  renderRemote();
  renderActivities();
}

window.addEventListener('hashchange', () => { if (hashRemote()) setRemote(hashRemote()); });

async function request(method, path, body) {
  const res = await fetch(`api/${path}`, {
    method,
    headers: { 'X-HomeCinema': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) showLogin();
  if (!res.ok) {
    const err = new Error(data.error ?? `erreur ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Appui simple. Les erreurs « appareil injoignable » (502) sont déjà annoncées par le boîtier. */
const tap = (path, body) => () => {
  request('POST', path, body).catch((e) => { if (e.status !== 502 && e.status !== 409) pushLog(`✗ ${e.message}`); });
};

function pushLog(m) {
  log = [m, ...log].slice(0, 6);
  renderLog();
}

/* ───────────── Rendu ───────────── */

function renderActivities() {
  const busy = state.running !== null;
  $('activities').replaceChildren(...ACTIVITIES.map((id) => {
    const scene = state.scenes[id];
    const b = button({
      label: scene.label, icon: ACTIVITY_ICONS[id], variant: 'vertical',
      extra: [remote && remote === scene.remote && 'selected', state.running === id && 'loading'].filter(Boolean).join(' '),
      onPress: () => start(id),
    });
    b.disabled = busy;
    b.setAttribute('aria-pressed', String(remote === scene.remote));
    if (state.running === id) b.setAttribute('aria-busy', 'true');
    return b;
  }));
  const off = $('off');
  off.disabled = busy;
  off.classList.toggle('loading', state.running === 'off');
}

function renderVolume() {
  $('volume').textContent = state.volume ? `Ampli : ${state.volume} dB` : '';
}

function renderLog() {
  $('log').replaceChildren(...(log.length
    ? log.map((l) => h('p', {}, l))
    : [h('p', { class: 'secondary', style: { fontSize: '15px', color: 'var(--secondary)' } }, 'Aucune action pour l\'instant.')]));
}

function section(title, ...children) {
  return h('section', { class: 'section' }, h('h2', { class: 'section-header' }, title), h('div', { class: 'card padded' }, ...children));
}

const row = (...children) => h('div', { class: 'row' }, ...children);
const cell = (props) => button({ ...props, extra: 'cell' });
const empty = () => h('div', { class: 'spacer' });

function dpad(device, keys, corners = []) {
  const [tl, tr, bl, br] = corners;
  const k = (key) => tap(`${device}/${key}`);
  return h('div', { class: 'dpad' },
    row(tl ?? empty(), cell({ label: 'Haut', icon: 'keyboard_arrow_up', iconOnly: true, onPress: k(keys.up) }), tr ?? empty()),
    row(
      cell({ label: 'Gauche', icon: 'keyboard_arrow_left', iconOnly: true, onPress: k(keys.left) }),
      cell({ label: 'OK', variant: 'filled', onPress: k(keys.ok) }),
      cell({ label: 'Droite', icon: 'keyboard_arrow_right', iconOnly: true, onPress: k(keys.right) }),
    ),
    row(bl ?? empty(), cell({ label: 'Bas', icon: 'keyboard_arrow_down', iconOnly: true, onPress: k(keys.down) }), br ?? empty()),
  );
}

function blurayRemote(full) {
  const k = (key) => tap(`sony/${key}`);
  const corner = (label, ic, key) => cell({ label, icon: ic, iconOnly: true, variant: 'plain', onPress: k(key) });
  const colors = [['A', 'yellow'], ['B', 'blue'], ['C', 'red'], ['D', 'green']];
  return section(full ? 'Lecteur Blu-ray' : 'Lecteur CD',
    full && dpad('sony', { up: 'up', down: 'down', left: 'left', right: 'right', ok: 'enter' }, [
      corner('Top menu', 'menu', 'topMenu'),
      corner('Menu pop-up', 'more_horiz', 'popupMenu'),
      corner('Sous-titres', 'subtitles', 'subtitle'),
      corner('Retour', 'undo', 'return'),
    ]),
    full && row(
      ...colors.map(([label, key]) => button({ label, onPress: k(key) }, h('span', { class: 'dot', style: { background: `var(--key-${key})` } }))),
      button({ label: '1.33', onPress: tap('sl12/4') }),
    ),
    full && row(
      button({ label: 'Retour rapide', icon: 'fast_rewind', iconOnly: true, onPress: k('rewind') }),
      button({ label: 'Lecture / pause', icon: 'play_pause', iconOnly: true, variant: 'tinted', onPress: k('playPause') }),
      button({ label: 'Avance rapide', icon: 'fast_forward', iconOnly: true, onPress: k('forward') }),
    ),
    row(
      button({ label: 'Piste précédente', icon: 'skip_previous', iconOnly: true, onPress: k('previous') }),
      full && button({ label: 'Stop', icon: 'stop', iconOnly: true, onPress: k('stop') }),
      button({ label: 'Piste suivante', icon: 'skip_next', iconOnly: true, onPress: k('next') }),
    ),
  );
}

function tvRemote() {
  const k = (key) => tap(`orange/${key}`);
  const digit = (d) => button({ label: d, onPress: k(d) });
  return section('Décodeur TV',
    ...[['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']].map((r) => row(...r.map(digit))),
    row(empty(), digit('0'), empty()),
    row(
      button({ label: 'Chaîne −', icon: 'remove', onPress: k('chDown') }),
      button({ label: 'Chaîne +', icon: 'add', onPress: k('chUp') }),
    ),
    dpad('orange', { up: 'up', down: 'down', left: 'left', right: 'right', ok: 'ok' }),
  );
}

function radioRemote() {
  return [
    section('Radio FM', row(
      button({ label: 'Recherche −', icon: 'fast_rewind', onPress: tap('yamaha/seekDown') }),
      button({ label: 'Recherche +', icon: 'fast_forward', onPress: tap('yamaha/seekUp') }),
    )),
    h('section', { class: 'section' },
      h('h2', { class: 'section-header' }, 'Stations'),
      h('div', { class: 'card' }, ...state.radios.map((r) => {
        const detail = `${r.freq.replace('.', ',')} MHz`;
        return h('button', { class: 'list-row', 'aria-label': `${r.name}, ${detail}`, onclick: () => { haptic(); tap('yamaha/fm', { value: r.freq })(); } },
          h('span', { class: 'list-row-inner' }, h('span', {}, r.name), h('span', {}, detail)));
      })),
    ),
  ];
}

function renderRemote() {
  const el = $('remote');
  if (remote === 'bluray' || remote === 'cd') el.replaceChildren(blurayRemote(remote === 'bluray'));
  else if (remote === 'tv') el.replaceChildren(tvRemote());
  else if (remote === 'radio') el.replaceChildren(...radioRemote());
  else if (remote === 'appletv') {
    el.replaceChildren(section('Apple TV', h('p', { class: 'subheadline secondary' },
      'Utilise la télécommande de l\'Apple TV (ou l\'app Apple TV Remote de l\'iPhone).')));
  } else el.replaceChildren();
}

/* ───────────── Actions ───────────── */

async function start(id) {
  setRemote(state.scenes[id].remote);
  try {
    await request('POST', `scene/${id}`);
  } catch (e) {
    if (e.status !== 409) pushLog(`✗ ${e.message}`);
  }
}

$('off').addEventListener('click', () => {
  haptic();
  start('off');
});

document.querySelectorAll('[data-yamaha]').forEach((b) => {
  b.addEventListener('click', () => { haptic(); tap(`yamaha/${b.dataset.yamaha}`)(); });
});

$('test').addEventListener('click', () => {
  haptic();
  request('GET', 'status').catch((e) => pushLog(`✗ ${e.message}`));
});

/* ───────────── Code d'accès ───────────── */

function showLogin() {
  $('remote-ui').hidden = true;
  $('login').hidden = false;
  $('offline').hidden = true;
  $('app').setAttribute('aria-busy', 'false');
  events?.close();
  $('token').focus();
}

$('login-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  $('login-error').textContent = '';
  try {
    await request('POST', 'login', { token: $('token').value });
    $('login').hidden = true;
    $('token').value = '';
    init();
  } catch (e) {
    $('login-error').textContent = e.status === 401 ? 'Code incorrect.' : e.message;
  }
});

/* ───────────── Temps réel (journal, volume, scénario en cours) ───────────── */

let events = null;

function connectEvents() {
  events?.close();
  events = new EventSource('api/events');
  events.addEventListener('open', () => { $('offline').hidden = true; });
  events.addEventListener('error', () => {
    $('offline').hidden = false;
    // EventSource se reconnecte tout seul ; si c'est le code qui a expiré, on le redemande
    if (events.readyState === EventSource.CLOSED) setTimeout(init, 3000);
  });
  events.addEventListener('log', (e) => pushLog(JSON.parse(e.data)));
  events.addEventListener('volume', (e) => { state.volume = JSON.parse(e.data); renderVolume(); });
  events.addEventListener('running', (e) => { state.running = JSON.parse(e.data); renderActivities(); });
}

async function init() {
  try {
    const cfg = await request('GET', 'config');
    state = { scenes: cfg.scenes, radios: cfg.radios, running: cfg.running, volume: cfg.volume };
    log = cfg.history.slice(0, 6);
    $('remote-ui').hidden = false;
    $('app').setAttribute('aria-busy', 'false');
    renderActivities();
    renderVolume();
    renderRemote();
    renderLog();
    connectEvents();
  } catch (e) {
    if (e.status === 401) return; // le formulaire de code est affiché
    $('offline').hidden = false;
    setTimeout(init, 3000);
  }
}

// Revenir sur l'onglet : on resynchronise (le navigateur a pu couper le flux en arrière-plan)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !$('remote-ui').hidden && events?.readyState !== EventSource.OPEN) init();
});

init();
