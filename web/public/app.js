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

/**
 * Bouton : `label` est toujours le nom accessible, même quand seule l'icône est affichée.
 * `ariaLabel` le précise quand le texte visible ne suffit pas (« Descendre » → « Descendre l'écran »).
 */
function button({ label, ariaLabel, icon: ic, iconOnly, variant = '', extra = '', onPress }, ...children) {
  const cls = ['btn', variant, iconOnly && 'icon-only', extra].filter(Boolean).join(' ');
  return h('button', { class: cls, 'aria-label': ariaLabel ?? (iconOnly ? label : null), onclick: () => { haptic(); onPress(); } },
    ic && icon(ic), !iconOnly && h('span', {}, label), ...children);
}

const haptic = () => navigator.vibrate?.(10);

/* ───────────── Échanges avec le boîtier ───────────── */

let state = { scenes: {}, radios: [], running: null, volume: null, amp: {}, maintenance: null };
let log = [];
/** true une fois la configuration chargée (et le code d'accès accepté) */
let ready = false;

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

window.addEventListener('hashchange', () => {
  if (hashRemote()) setRemote(hashRemote());
  route();
});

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
      button({ label: '1.33', onPress: tap(`sl12/${state.maintenance.sl12.format133}`) }),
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
          h('span', { class: 'list-row-inner' }, h('span', { class: 'list-row-title' }, r.name), h('span', { class: 'list-row-detail' }, detail)));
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

/* ───────────── Page Maintenance (même contenu que MaintenanceScreen.tsx) ───────────── */

const DEVICES = [
  { id: 'sl12', name: 'Kramer SL-12' },
  { id: 'yamaha', name: 'Ampli Yamaha' },
  { id: 'sony', name: 'Lecteur Blu-ray Sony' },
  { id: 'orange', name: 'Décodeur Orange' },
];
const AMP_INPUTS = [
  { key: 'bluray', label: 'Blu-ray', icon: 'album' },
  { key: 'appletv', label: 'Apple TV', icon: 'connected_tv' },
  { key: 'tv', label: 'TV', icon: 'tv' },
  { key: 'tuner', label: 'Tuner FM', icon: 'radio' },
];
const POWER_TEXT = { On: 'Allumé', Standby: 'En veille' };

/** Éléments de la page qui changent (construits une fois, mis à jour ensuite) */
let maint = null;
let mlog = [];

/** Rôle supposé d'un bouton SL-12 : « ? » s'il sert dans un scénario sans rôle connu, « — » s'il ne sert nulle part */
function sl12Role(n) {
  const m = state.maintenance;
  const action = Object.keys(m.sl12).find((a) => m.sl12[a] === n);
  return action ? m.sl12Labels[action] : m.sl12Used.includes(n) ? '?' : '—';
}

function ampSummary(a) {
  if (!a.PWR) return '';
  const input = AMP_INPUTS.find((i) => state.maintenance.inputs[i.key] === a.INP);
  return [
    POWER_TEXT[a.PWR] ?? a.PWR,
    a.INP && `Entrée ${input ? `${input.label} (${a.INP})` : a.INP}`,
    a.VOL && `${a.VOL.replace('.', ',')} dB`,
    a.MUTE === 'On' && 'muet',
  ].filter(Boolean).join(' · ');
}

function mpush(m) {
  mlog = [m, ...mlog].slice(0, 12);
  renderMlog();
}

function renderMlog() {
  maint.log.replaceChildren(...(mlog.length
    ? mlog.map((l) => h('p', {}, l))
    : [h('p', { style: { fontSize: '15px', color: 'var(--secondary)' } }, 'Aucune commande pour l’instant.')]));
}

/** Teste un appareil et met à jour sa ligne */
async function check(id) {
  setHealth(id, { level: 'checking', text: 'Test…' });
  try {
    setHealth(id, await request('GET', `health/${id}`));
  } catch (e) {
    setHealth(id, { level: 'down', text: e.status ? e.message : 'Boîtier injoignable' });
  }
}

function setHealth(id, { level, text }) {
  const s = maint.status[id];
  s.icon.replaceChildren(h('span', { class: level === 'checking' ? 'spinner' : `dot ${level}` }));
  s.detail.textContent = text;
  s.detail.classList.toggle('down', level === 'down');
  s.line.setAttribute('aria-label', `${s.name}, ${text}`);
}

/**
 * Envoie une commande : sablier sur son bouton, réponse au journal, puis nouveau test de
 * l'appareil (après `delayMs`, le temps qu'il change d'état).
 */
async function act(btn, label, path, { body, after, delayMs = 0 } = {}) {
  btn.classList.add('loading');
  btn.setAttribute('aria-busy', 'true');
  try {
    const r = await request('POST', path, body);
    mpush(label + ('reply' in r ? (r.reply ? ` → ${r.reply}` : ' : pas de réponse') : ' ✓'));
  } catch (e) {
    mpush(`${label} ✗ ${e.message}`);
  } finally {
    btn.classList.remove('loading');
    btn.removeAttribute('aria-busy');
    if (after) setTimeout(() => check(after), delayMs);
  }
}

function actionButton(props, label, path, opts, ...children) {
  const b = button({ ...props, onPress: () => act(b, label, path, opts) }, ...children);
  return b;
}

/** Appui répété (volume) : rien au journal sauf en cas d'erreur */
const mtap = (label, path) => () => {
  request('POST', path).catch((e) => mpush(`${label} ✗ ${e.message}`));
};

function setSelected(b, on) {
  b.classList.toggle('selected', on);
  b.setAttribute('aria-pressed', String(on));
}

function renderAmp() {
  if (!maint) return;
  const a = state.amp;
  for (const [pwr, b] of Object.entries(maint.power)) setSelected(b, a.PWR === pwr);
  for (const [inp, b] of Object.entries(maint.inputs)) setSelected(b, a.INP === inp);
  setSelected(maint.mute, a.MUTE === 'On');
  maint.ampFooter.textContent = ampSummary(a);
}

function msection(title, footer, ...children) {
  return h('section', { class: 'section' },
    h('h2', { class: 'section-header' }, title),
    h('div', { class: 'card padded' }, ...children),
    footer && (typeof footer === 'string' ? h('p', { class: 'section-footer' }, footer) : footer));
}

function buildMaintenance() {
  const m = state.maintenance;
  const refs = { status: {}, power: {}, inputs: {} };

  const slButton = (n, props, ...children) =>
    actionButton(props, `SL-12 bouton ${n} (${sl12Role(n)})`, `sl12/${n}`, {}, ...children);
  const sl = (action, props) => slButton(m.sl12[action], props);

  const title = h('h1', { class: 'large-title', tabindex: '-1' }, 'Maintenance');
  refs.title = title;

  const statusRows = DEVICES.map(({ id, name }) => {
    const icon = h('span', { class: 'status-icon', 'aria-hidden': 'true' });
    const detail = h('span', { class: 'list-row-detail' });
    const line = h('button', { class: 'list-row', title: 'Tester à nouveau', onclick: () => { haptic(); check(id); } },
      h('span', { class: 'list-row-inner' },
        icon,
        h('span', { class: 'list-row-title' }, h('span', { class: 'block' }, name), h('span', { class: 'block footnote secondary' }, m.hosts[id])),
        detail));
    refs.status[id] = { line, icon, detail, name };
    return line;
  });

  refs.power.On = actionButton({ label: 'Allumer', ariaLabel: 'Allumer l’ampli', icon: 'power_settings_new' }, 'Ampli : allumer', 'yamaha/on', { after: 'yamaha' });
  refs.power.Standby = actionButton({ label: 'Veille', ariaLabel: 'Mettre l’ampli en veille', icon: 'bedtime' }, 'Ampli : veille', 'yamaha/standby', { after: 'yamaha' });
  for (const i of AMP_INPUTS) {
    const value = m.inputs[i.key];
    refs.inputs[value] = actionButton({ label: i.label, icon: i.icon }, `Ampli : entrée ${value}`, 'yamaha/input', { body: { value } });
  }
  refs.mute = button({ label: 'Muet', icon: 'volume_off', onPress: mtap('Ampli : muet', 'yamaha/mute') });
  refs.ampFooter = h('p', { class: 'section-footer', 'aria-live': 'polite' });
  refs.log = h('div', { class: 'log', 'aria-live': 'polite' });
  const inputs = Object.values(refs.inputs);

  $('maintenance-ui').replaceChildren(
    h('header', { class: 'page-header' },
      button({ label: 'Home cinéma', icon: 'arrow_back', variant: 'plain', extra: 'back', onPress: closeMaintenance }),
      title,
      h('p', { class: 'subheadline secondary' }, 'Commandes directes, appareil par appareil, sans lancer de scénario.')),

    h('section', { class: 'section' },
      h('h2', { class: 'section-header' }, 'État des appareils'),
      h('div', { class: 'card' }, ...statusRows),
      h('p', { class: 'section-footer' }, 'Touche un appareil pour le tester à nouveau.')),

    msection('Projecteur',
      `Boutons SL-12 : allumer ${m.sl12.projectorOn}, éteindre ${m.sl12.projectorOff}, descendre ${m.sl12.liftDown}, monter ${m.sl12.liftUp}, format 1.33 ${m.sl12.format133}.`,
      row(
        sl('liftDown', { label: 'Descendre', ariaLabel: 'Descendre le projecteur', icon: 'vertical_align_bottom', variant: 'vertical' }),
        sl('liftUp', { label: 'Monter', ariaLabel: 'Monter le projecteur', icon: 'vertical_align_top', variant: 'vertical' }),
      ),
      row(
        sl('projectorOn', { label: 'Allumer', ariaLabel: 'Allumer le projecteur', icon: 'power_settings_new' }),
        sl('projectorOff', { label: 'Éteindre', ariaLabel: 'Éteindre le projecteur', icon: 'power_settings_new' }),
      ),
      row(sl('format133', { label: 'Format 1.33', icon: 'aspect_ratio' })),
    ),

    msection('Écran', `Boutons SL-12 : descendre ${m.sl12.screenDown}, monter ${m.sl12.screenUp}.`,
      row(
        sl('screenDown', { label: 'Descendre', ariaLabel: 'Descendre l’écran', icon: 'vertical_align_bottom', variant: 'vertical' }),
        sl('screenUp', { label: 'Monter', ariaLabel: 'Monter l’écran', icon: 'vertical_align_top', variant: 'vertical' }),
      ),
    ),

    msection('Boutons SL-12',
      'Rôles déduits des scénarios K-Touch, pas encore vérifiés (? : utilisé par un scénario, rôle inconnu ; — : utilisé nulle part). Appuie sur chaque bouton, regarde ce qui bouge, puis corrige SL12 dans config.ts.',
      h('div', { class: 'keys' }, ...Array.from({ length: m.sl12Count }, (_, i) => i + 1).map((n) =>
        slButton(n, { label: String(n), variant: 'vertical', extra: 'key' }, h('span', { class: 'footnote secondary' }, sl12Role(n))))),
    ),

    msection('Ampli Yamaha', refs.ampFooter,
      row(refs.power.On, refs.power.Standby),
      row(inputs[0], inputs[1]),
      row(inputs[2], inputs[3]),
      row(
        button({ label: 'Baisser le volume', icon: 'volume_down', iconOnly: true, onPress: mtap('Ampli : volume −', 'yamaha/volDown') }),
        refs.mute,
        button({ label: 'Monter le volume', icon: 'volume_up', iconOnly: true, onPress: mtap('Ampli : volume +', 'yamaha/volUp') }),
      ),
    ),

    msection('Lecteur Blu-ray Sony',
      'Allumer : Wake-on-LAN puis Power, seulement s’il dort (≈ 10 s). Éteindre : Power seulement s’il répond. Power : envoie la touche sans condition (bascule).',
      row(
        actionButton({ label: 'Allumer', ariaLabel: 'Allumer le Blu-ray', icon: 'power_settings_new' }, 'Blu-ray : allumer', 'sony/wake', { after: 'sony' }),
        actionButton({ label: 'Éteindre', ariaLabel: 'Éteindre le Blu-ray', icon: 'power_settings_new' }, 'Blu-ray : éteindre', 'sony/off', { after: 'sony', delayMs: 5000 }),
      ),
      row(actionButton({ label: 'Power', ariaLabel: 'Power du Blu-ray, bascule marche / veille', icon: 'power_settings_new' }, 'Blu-ray : Power', 'sony/power', { after: 'sony', delayMs: 5000 })),
    ),

    msection('Décodeur TV Orange', 'Code 116 : standard chez Orange, mais pas relevé dans K-Touch.',
      row(actionButton({ label: 'Marche / veille', ariaLabel: 'Marche / veille du décodeur', icon: 'power_settings_new' }, 'Décodeur : marche / veille', 'orange/power', { after: 'orange', delayMs: 3000 })),
    ),

    h('section', { class: 'section' },
      h('h2', { class: 'section-header' }, 'Journal'),
      h('div', { class: 'card padded' }, refs.log)),
  );

  maint = refs;
  renderMlog();
}

/* ───────────── Navigation : accueil ↔ Maintenance (…/#maintenance) ───────────── */

const isMaintenance = () => location.hash === '#maintenance';
let cameFromHome = false;
let homeScroll = 0;

/** Affiche la page voulue par l'adresse ; les effets d'ouverture / fermeture seulement si elle change. */
function route() {
  if (!ready) return;
  const m = isMaintenance();
  const changed = m === $('maintenance-ui').hidden;
  if (m && changed) homeScroll = window.scrollY;
  $('home-header').hidden = m;
  $('remote-ui').hidden = m;
  $('maintenance-ui').hidden = !m;
  document.title = m ? 'Maintenance · Home cinéma' : 'Home cinéma';
  if (!changed) return;
  if (m) {
    window.scrollTo(0, 0);
    maint.title.focus();
    DEVICES.forEach((d) => check(d.id));
    renderAmp();
  } else {
    cameFromHome = false;
    window.scrollTo(0, homeScroll);
    $('open-maintenance').focus();
  }
}

function closeMaintenance() {
  if (cameFromHome) return history.back(); // le bouton Retour du téléphone fait la même chose
  history.replaceState(null, '', location.pathname + location.search);
  route();
}

$('open-maintenance').addEventListener('click', () => {
  haptic();
  cameFromHome = true;
  location.hash = 'maintenance';
});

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
  ready = false;
  $('remote-ui').hidden = true;
  $('maintenance-ui').hidden = true;
  $('home-header').hidden = false;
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
  events.addEventListener('amp', (e) => { state.amp = JSON.parse(e.data); renderAmp(); });
}

async function init() {
  try {
    const cfg = await request('GET', 'config');
    state = {
      scenes: cfg.scenes, radios: cfg.radios, running: cfg.running, volume: cfg.volume,
      amp: cfg.amp, maintenance: cfg.maintenance,
    };
    log = cfg.history.slice(0, 6);
    if (!maint) buildMaintenance();
    ready = true;
    $('open-maintenance').disabled = false;
    $('app').setAttribute('aria-busy', 'false');
    renderActivities();
    renderVolume();
    renderRemote();
    renderLog();
    renderAmp();
    route();
    connectEvents();
  } catch (e) {
    if (e.status === 401) return; // le formulaire de code est affiché
    $('offline').hidden = false;
    setTimeout(init, 3000);
  }
}

// Revenir sur l'onglet : on resynchronise (le navigateur a pu couper le flux en arrière-plan)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && ready && events?.readyState !== EventSource.OPEN) init();
});

init();
