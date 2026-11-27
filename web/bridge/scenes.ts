/** Exécution des scénarios (copie Node de src/homecinema/scenes.ts). */
import { SCENES, SL12_GAP_MS, type SceneId, type Step } from '../../src/homecinema/config.ts';
import { sl12, yamaha, sony } from './devices.ts';
import { sleep } from './transport.ts';

export type Log = (msg: string) => void;

async function runStep(step: Step, log: Log) {
  switch (step.kind) {
    case 'sl12': {
      const reply = await sl12.button(step.button);
      log(`SL-12 bouton ${step.button}${reply ? ' ✓' : ' (pas de réponse)'}`);
      await sleep(SL12_GAP_MS);
      return;
    }
    case 'yamaha':
      await yamaha.cmd(step.cmd);
      log(`Ampli ${step.cmd}`);
      if (step.cmd === '@MAIN:PWR=On') await sleep(1500);
      return;
    case 'sonyWake':
      log('Blu-ray : réveil…');
      // en parallèle du reste : le WOL prend ~10 s
      sony.wake().then(() => log('Blu-ray prêt'), (e) => log(`Blu-ray ✗ ${errMsg(e)}`));
      return;
    case 'sonyOff':
      await sony.off().catch(() => undefined);
      log('Blu-ray éteint');
      return;
    case 'wait':
      await sleep(step.ms);
  }
}

export function errMsg(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  if (e.name === 'TimeoutError' || e.name === 'AbortError') return 'injoignable (délai dépassé)';
  const code = (e.cause as { code?: string } | undefined)?.code ?? (e as { code?: string }).code;
  if (code === 'ECONNREFUSED') return 'connexion refusée';
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return 'injoignable (réseau)';
  return e.cause instanceof Error ? e.cause.message : e.message;
}

let running: SceneId | null = null;

export const runningScene = () => running;

/** Lance un scénario ; renvoie false si un autre est déjà en cours. */
export function runScene(id: SceneId, log: Log, onState: (id: SceneId | null) => void): boolean {
  if (running) return false;
  running = id;
  onState(id);
  (async () => {
    log(`▶ ${SCENES[id].label}`);
    for (const step of SCENES[id].steps) {
      try {
        await runStep(step, log);
      } catch (e) {
        log(`✗ ${step.kind} : ${errMsg(e)}`); // on continue : un appareil en panne ne bloque pas les autres
      }
    }
    log('✔ terminé');
  })().finally(() => {
    running = null;
    onState(null);
  });
  return true;
}
