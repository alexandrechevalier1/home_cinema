/**
 * Pont Home cinéma : sert le site web ET relaie les commandes vers les appareils du réseau local.
 * Doit tourner sur une machine allumée en permanence DANS la maison (Raspberry Pi, vieux PC…),
 * car un navigateur ne sait pas parler UDP/TCP et un serveur dans le cloud ne voit pas 192.168.1.x.
 *
 *   node web/server.ts                       → http://<ip-de-la-machine>:8080
 *   HC_TOKEN=mon-code node web/server.ts     → demande un code d'accès (obligatoire si exposé sur Internet)
 *
 * Variables : PORT (8080), HOST (0.0.0.0), HC_TOKEN (vide = pas de code).
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual, createHash } from 'node:crypto';
import {
  HOSTS, INPUTS, RADIOS, SCENES, SL12, SL12_BUTTON_COUNT, SL12_LABELS, SONY, ORANGE,
  type SceneId, type SonyKey, type OrangeKey,
} from '../src/homecinema/config.ts';
import { orange, sl12, sony, yamaha } from './bridge/devices.ts';
import { errMsg, runScene, runningScene } from './bridge/scenes.ts';

const PORT = Number(process.env.PORT ?? 8080);
const HOST = process.env.HOST ?? '0.0.0.0';
const TOKEN = process.env.HC_TOKEN ?? '';
const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), 'public');

/* ───────────── État partagé entre tous les navigateurs ───────────── */

const clients = new Set<ServerResponse>();
const history: string[] = [];
let volume: string | null = null;

function broadcast(event: string, data: unknown) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  clients.forEach((c) => c.write(msg));
}

function log(m: string) {
  const line = `${new Date().toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris' })}  ${m}`;
  console.log(line);
  history.unshift(m);
  history.length = Math.min(history.length, 20);
  broadcast('log', m);
}

/** État de l'ampli tel qu'il le renvoie (page Maintenance) */
const amp: Partial<Record<'PWR' | 'INP' | 'VOL' | 'MUTE', string>> = {};

yamaha.onUpdate((line) => {
  const m = line.match(/^@MAIN:(PWR|INP|VOL|MUTE)=(.+)$/);
  if (!m) return;
  const [, key, value] = m as unknown as [string, keyof typeof amp, string];
  amp[key] = value;
  broadcast('amp', amp);
  if (key === 'VOL') {
    volume = value;
    broadcast('volume', volume);
  }
});

/* ───────────── Tests des appareils (page Maintenance) ───────────── */

/** ok = répond et allumé · idle = répond mais en veille (ou état incertain) · down = injoignable */
type Health = { level: 'ok' | 'idle' | 'down'; text: string };
const DOWN: Health = { level: 'down', text: 'Injoignable' };
const POWER_TEXT: Record<string, string> = { On: 'Allumé', Standby: 'En veille' };

const HEALTH: Record<string, () => Promise<Health>> = {
  sl12: async () => ((await sl12.ping()) ? { level: 'ok', text: 'Répond' } : DOWN),
  yamaha: async () => {
    const pwr = await yamaha.ask('@MAIN:PWR');
    if (!pwr) return DOWN;
    // remplit le résumé de l'ampli : les réponses repartent par l'événement « amp »
    ['@MAIN:INP=?', '@MAIN:VOL=?', '@MAIN:MUTE=?'].forEach((c) => yamaha.cmd(c).catch(() => undefined));
    return { level: pwr === 'On' ? 'ok' : 'idle', text: POWER_TEXT[pwr] ?? pwr };
  },
  // le lecteur ne répond pas en veille : impossible de distinguer « en veille » de « débranché »
  sony: async () => ((await sony.isAwake()) ? { level: 'ok', text: 'Allumé' } : { level: 'idle', text: 'Veille ou injoignable' }),
  orange: async () => {
    const state = await orange.status();
    return state === 'standby' ? { level: 'idle', text: 'En veille' } : { level: 'ok', text: state === 'on' ? 'Allumé' : 'Répond' };
  },
};

/** Ce dont la page Maintenance a besoin pour s'afficher */
const MAINTENANCE = {
  hosts: { sl12: HOSTS.sl12.host, yamaha: HOSTS.yamaha.host, sony: HOSTS.sony.host, orange: HOSTS.orange.host },
  sl12: SL12,
  sl12Labels: SL12_LABELS,
  sl12Count: SL12_BUTTON_COUNT,
  /** boutons SL-12 utilisés par au moins un scénario */
  sl12Used: [...new Set(Object.values(SCENES).flatMap((s) => s.steps.flatMap((st) => (st.kind === 'sl12' ? [st.button] : []))))],
  inputs: INPUTS,
};

/* ───────────── Commandes autorisées (liste blanche) ───────────── */

const INPUT_VALUES: string[] = Object.values(INPUTS);

const YAMAHA: Record<string, (arg?: string) => Promise<unknown>> = {
  on: yamaha.on,
  standby: yamaha.standby,
  input: (value) => {
    if (!value || !INPUT_VALUES.includes(value)) throw new HttpError(400, 'entrée inconnue');
    return yamaha.input(value);
  },
  volUp: yamaha.volUp,
  volDown: yamaha.volDown,
  mute: yamaha.muteToggle,
  seekUp: yamaha.seekUp,
  seekDown: yamaha.seekDown,
  fm: (freq) => {
    if (!RADIOS.some((r) => r.freq === freq)) throw new HttpError(400, 'fréquence inconnue');
    return yamaha.fm(freq!);
  },
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/* ───────────── Code d'accès ───────────── */

const sha = (s: string) => createHash('sha256').update(s).digest();
const COOKIE = 'hc_token';

function cookieToken(req: IncomingMessage) {
  const m = (req.headers.cookie ?? '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : '';
}

/** Compare les empreintes pour éviter les attaques temporelles. */
const tokenOk = (t: string) => !TOKEN || timingSafeEqual(sha(t), sha(TOKEN));

/* ───────────── Routes ───────────── */

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 10_000) throw new HttpError(413, 'requête trop grosse');
  }
  try {
    return body ? JSON.parse(body) : {};
  } catch {
    throw new HttpError(400, 'JSON invalide');
  }
}

function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function api(req: IncomingMessage, res: ServerResponse, path: string[]) {
  const [route, arg] = path;

  if (route === 'login' && req.method === 'POST') {
    const { token } = await readJson(req);
    if (typeof token !== 'string' || !tokenOk(token)) {
      await new Promise((r) => setTimeout(r, 1000)); // freine les essais en série
      throw new HttpError(401, 'code incorrect');
    }
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000${secure}`);
    return json(res, 200, { ok: true });
  }

  if (!tokenOk(cookieToken(req))) throw new HttpError(401, 'code d\'accès requis');

  // Les commandes exigent un en-tête maison : un autre site ne peut pas l'ajouter sans
  // passer par une requête CORS que ce serveur refuse → protège contre le CSRF sur le réseau local.
  if (req.method === 'POST' && req.headers['x-homecinema'] !== '1') throw new HttpError(403, 'en-tête manquant');

  if (route === 'config' && req.method === 'GET') {
    return json(res, 200, {
      scenes: Object.fromEntries(Object.entries(SCENES).map(([id, s]) => [id, { label: s.label, remote: s.remote ?? null }])),
      radios: RADIOS,
      running: runningScene(),
      volume,
      amp,
      history,
      maintenance: MAINTENANCE,
    });
  }

  if (route === 'health' && req.method === 'GET') {
    const check = arg && Object.hasOwn(HEALTH, arg) ? HEALTH[arg] : null;
    if (!check) throw new HttpError(404, 'appareil inconnu');
    return json(res, 200, await check().catch(() => DOWN));
  }

  if (route === 'events' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(': ok\n\n');
    clients.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000); // garde la connexion ouverte derrière un tunnel
    req.on('close', () => {
      clearInterval(ping);
      clients.delete(res);
    });
    yamaha.volQuery().catch(() => undefined); // rafraîchit l'affichage du volume
    return;
  }

  if (route === 'status' && req.method === 'GET') {
    const [sl, so] = await Promise.all([sl12.ping(), sony.isAwake()]);
    log(sl ? 'SL-12 ✓' : 'SL-12 ✗ (injoignable)');
    log(so ? 'Blu-ray allumé' : 'Blu-ray en veille / injoignable');
    return json(res, 200, { sl12: sl, sony: so });
  }

  if (req.method !== 'POST') throw new HttpError(404, 'introuvable');

  switch (route) {
    case 'scene': {
      if (!arg || !(arg in SCENES)) throw new HttpError(400, 'scénario inconnu');
      if (!runScene(arg as SceneId, log, (id) => broadcast('running', id))) {
        log('Un scénario est déjà en cours');
        throw new HttpError(409, 'un scénario est déjà en cours');
      }
      return json(res, 202, { ok: true });
    }
    case 'yamaha': {
      const fn = arg && Object.hasOwn(YAMAHA, arg) ? YAMAHA[arg] : null;
      if (!fn) throw new HttpError(400, 'commande inconnue');
      const { value } = await readJson(req);
      await fn(typeof value === 'string' ? value : undefined);
      return json(res, 200, { ok: true });
    }
    case 'sony': {
      // wake : Wake-on-LAN puis Power seulement s'il dort (≈ 10 s) · off : Power seulement s'il répond
      if (arg === 'wake' || arg === 'off') {
        await sony[arg]();
        return json(res, 200, { ok: true });
      }
      if (!arg || !Object.hasOwn(SONY, arg)) throw new HttpError(400, 'touche inconnue');
      await sony.key(arg as SonyKey);
      return json(res, 200, { ok: true });
    }
    case 'orange':
      if (!arg || !Object.hasOwn(ORANGE, arg)) throw new HttpError(400, 'touche inconnue');
      await orange.key(arg as OrangeKey);
      return json(res, 200, { ok: true });
    case 'sl12': {
      const n = Number(arg);
      if (!Number.isInteger(n) || n < 1 || n > SL12_BUTTON_COUNT) throw new HttpError(400, 'bouton invalide');
      // réponse brute du SL-12 (« ~01@BTN 9,11,R OK »), ou null s'il n'a rien répondu
      return json(res, 200, { ok: true, reply: (await sl12.button(n))?.trim() ?? null });
    }
  }
  throw new HttpError(404, 'introuvable');
}

/* ───────────── Fichiers du site ───────────── */

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  json: 'application/manifest+json',
  png: 'image/png',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
};

async function serveStatic(res: ServerResponse, urlPath: string) {
  const name = urlPath === '/' ? 'index.html' : urlPath.slice(1);
  // uniquement des noms simples du dossier public : pas de « .. » ni de sous-dossiers
  if (!/^[\w-]+\.(html|css|js|json|png|svg|woff2)$/.test(name)) throw new HttpError(404, 'introuvable');
  const data = await readFile(join(PUBLIC, name)).catch(() => null);
  if (!data) throw new HttpError(404, 'introuvable');
  const ext = name.split('.').pop()!;
  res.writeHead(200, {
    'Content-Type': TYPES[ext],
    'Cache-Control': ext === 'woff2' || ext === 'png' ? 'public, max-age=604800' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(data);
}

/* ───────────── Serveur ───────────── */

const DEVICE_NAMES: Record<string, string> = { sony: 'Blu-ray', orange: 'Décodeur', yamaha: 'Ampli', sl12: 'SL-12' };

const server = createServer(async (req, res) => {
  // une adresse illisible (ex. « // ») ne doit pas faire tomber tout le pont
  const url = URL.parse(req.url ?? '/', 'http://x');
  if (!url) return json(res, 400, { error: 'adresse invalide' });
  try {
    if (url.pathname.startsWith('/api/')) {
      await api(req, res, url.pathname.slice(5).split('/').map(decodeURIComponent));
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      await serveStatic(res, url.pathname);
    } else {
      throw new HttpError(405, 'méthode non autorisée');
    }
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 502; // 502 = appareil injoignable
    const message = errMsg(e);
    if (status === 502) log(`✗ ${DEVICE_NAMES[url.pathname.split('/')[2]] ?? 'Appareil'} ${message}`);
    if (!res.headersSent) json(res, status, { error: message });
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Home cinéma : http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}${TOKEN ? ' (code d\'accès activé)' : ' (sans code d\'accès : réseau local uniquement !)'}`);
});

const stop = () => {
  yamaha.disconnect();
  server.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
