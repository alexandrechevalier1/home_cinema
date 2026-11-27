/**
 * Page Maintenance : chaque appareil piloté en direct, sans passer par les scénarios.
 * Sert à dépanner (qui répond ?), à bouger le projecteur et l'écran à la main,
 * et à identifier le rôle de chaque bouton du SL-12.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, StyleSheet, Text, View } from 'react-native';
import {
  HOSTS, INPUTS, SCENES, SL12, SL12_BUTTON_COUNT, SL12_LABELS, type Sl12Action,
} from './config';
import { orange, sl12, sony, yamaha } from './devices';
import { Button, ListRow, Row, Screen, Section, type IconName } from '../ui/components';
import { I } from '../ui/icons';
import { type, useTheme } from '../ui/theme';

/* ───────────── État des appareils ───────────── */

type Device = 'sl12' | 'yamaha' | 'sony' | 'orange';
/** ok = répond et allumé · idle = répond mais en veille (ou état incertain) · down = injoignable */
type Health = { level: 'checking' | 'ok' | 'idle' | 'down'; text: string };

const DEVICES: { id: Device; name: string; host: string }[] = [
  { id: 'sl12', name: 'Kramer SL-12', host: HOSTS.sl12.host },
  { id: 'yamaha', name: 'Ampli Yamaha', host: HOSTS.yamaha.host },
  { id: 'sony', name: 'Lecteur Blu-ray Sony', host: HOSTS.sony.host },
  { id: 'orange', name: 'Décodeur Orange', host: HOSTS.orange.host },
];

const health = (level: Health['level'], text: string): Health => ({ level, text });
const CHECKING = health('checking', 'Test…');
const ALL_CHECKING: Record<Device, Health> = { sl12: CHECKING, yamaha: CHECKING, sony: CHECKING, orange: CHECKING };

const POWER_TEXT: Record<string, string> = { On: 'Allumé', Standby: 'En veille' };

const CHECKS: Record<Device, () => Promise<Health>> = {
  sl12: async () => ((await sl12.ping()) ? health('ok', 'Répond') : health('down', 'Injoignable')),
  yamaha: async () => {
    const pwr = await yamaha.ask('@MAIN:PWR');
    if (!pwr) return health('down', 'Injoignable');
    // remplit le résumé de l'ampli : les réponses arrivent par yamaha.onUpdate
    ['@MAIN:INP=?', '@MAIN:VOL=?', '@MAIN:MUTE=?'].forEach((c) => yamaha.cmd(c).catch(() => undefined));
    return health(pwr === 'On' ? 'ok' : 'idle', POWER_TEXT[pwr] ?? pwr);
  },
  // le lecteur ne répond pas en veille : impossible de distinguer « en veille » de « débranché »
  sony: async () => ((await sony.isAwake()) ? health('ok', 'Allumé') : health('idle', 'Veille ou injoignable')),
  orange: async () => {
    const state = await orange.status();
    return state === 'standby' ? health('idle', 'En veille') : health('ok', state === 'on' ? 'Allumé' : 'Répond');
  },
};

/* ───────────── Boutons SL-12 ───────────── */

const SL12_ROLES = new Map<number, string>(
  (Object.keys(SL12) as Sl12Action[]).map((a) => [SL12[a], SL12_LABELS[a]]),
);
const SL12_USED = new Set(
  Object.values(SCENES).flatMap((sc) => sc.steps.flatMap((st) => (st.kind === 'sl12' ? [st.button] : []))),
);
/** Rôle supposé d'un bouton : « ? » s'il sert dans un scénario sans rôle connu, « — » s'il ne sert nulle part */
const sl12Role = (n: number) => SL12_ROLES.get(n) ?? (SL12_USED.has(n) ? '?' : '—');
const sl12Hint = (n: number) => {
  const role = sl12Role(n);
  return role === '?' ? 'Rôle inconnu, utilisé par un scénario' : role === '—' ? 'Utilisé par aucun scénario' : role;
};

const SL12_GRID: number[][] = Array.from({ length: Math.ceil(SL12_BUTTON_COUNT / 3) }, (_, r) =>
  Array.from({ length: 3 }, (_, c) => r * 3 + c + 1).filter((n) => n <= SL12_BUTTON_COUNT),
);

/* ───────────── Ampli ───────────── */

const AMP_INPUTS: { key: keyof typeof INPUTS; label: string; icon: IconName }[] = [
  { key: 'bluray', label: 'Blu-ray', icon: I.cd },
  { key: 'appletv', label: 'Apple TV', icon: I.appletv },
  { key: 'tv', label: 'TV', icon: I.tv },
  { key: 'tuner', label: 'Tuner FM', icon: I.radio },
];

type AmpState = Partial<Record<'PWR' | 'INP' | 'VOL' | 'MUTE', string>>;

function ampSummary(a: AmpState): string | undefined {
  if (!a.PWR) return undefined;
  const input = AMP_INPUTS.find((i) => INPUTS[i.key] === a.INP);
  return [
    POWER_TEXT[a.PWR] ?? a.PWR,
    a.INP && `Entrée ${input ? `${input.label} (${a.INP})` : a.INP}`,
    a.VOL && `${a.VOL.replace('.', ',')} dB`,
    a.MUTE === 'On' && 'muet',
  ].filter(Boolean).join(' · ');
}

/* ───────────── Journal ───────────── */

/** Résumé de la réponse d'un appareil */
function describe(reply: unknown): string {
  if (reply === null) return ' : pas de réponse';
  if (typeof reply === 'string') return ` → ${reply.trim()}`;
  if (reply instanceof Response && !reply.ok) return ` ✗ HTTP ${reply.status}`;
  return ' ✓';
}

/* ───────────── Page ───────────── */

export default function MaintenanceScreen({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const [status, setStatus] = useState<Record<Device, Health>>(ALL_CHECKING);
  const [amp, setAmp] = useState<AmpState>({});
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [log, setLog] = useState<string[]>([]);

  const push = (m: string) => setLog((l) => [m, ...l].slice(0, 12));

  const check = useCallback(async (d: Device) => {
    setStatus((x) => ({ ...x, [d]: CHECKING }));
    const r = await CHECKS[d]().catch(() => health('down', 'Injoignable'));
    setStatus((x) => ({ ...x, [d]: r }));
  }, []);

  useEffect(() => {
    DEVICES.forEach((d) => { check(d.id); });
    const unsub = yamaha.onUpdate((line) => {
      const m = line.match(/^@MAIN:(PWR|INP|VOL|MUTE)=(.+)$/);
      if (m) setAmp((a) => ({ ...a, [m[1]]: m[2] }));
    });
    return () => { unsub(); };
  }, [check]);

  // bouton Retour d'Android
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  /**
   * Envoie une commande : sablier sur son bouton, réponse au journal, puis nouveau test de
   * l'appareil (après `delayMs`, le temps qu'il change d'état).
   */
  const run = (id: string, label: string, fn: () => Promise<unknown>, after?: Device, delayMs = 0) => async () => {
    setPending((p) => new Set(p).add(id));
    try {
      push(`${label}${describe(await fn())}`);
    } catch (e) {
      push(`${label} ✗ ${String(e)}`);
    } finally {
      setPending((p) => {
        const next = new Set(p);
        next.delete(id);
        return next;
      });
      if (after) setTimeout(() => check(after), delayMs);
    }
  };
  const busy = (id: string) => pending.has(id);

  /** Appui répété (volume) : rien au journal sauf en cas d'erreur */
  const tap = (label: string, fn: () => Promise<unknown>) => () => {
    fn().catch((e) => push(`${label} ✗ ${String(e)}`));
  };

  const sl12Press = (n: number) =>
    run(`sl12-${n}`, `SL-12 bouton ${n} (${sl12Role(n)})`, () => sl12.button(n));
  /** Props d'un bouton qui envoie l'action SL-12 `a` */
  const sl = (a: Sl12Action) => ({ onPress: sl12Press(SL12[a]), loading: busy(`sl12-${SL12[a]}`) });

  const footer = ampSummary(amp);

  return (
    <Screen>
      <View style={s.header}>
        <Button label="Home cinéma" icon={I.navBack} variant="plain" style={s.backBtn} onPress={onClose} />
        <Text accessibilityRole="header" style={[type.largeTitle, { color: t.label }]}>Maintenance</Text>
        <Text style={[type.subheadline, { color: t.secondaryLabel }]}>
          Commandes directes, appareil par appareil, sans lancer de scénario.
        </Text>
      </View>

      <Section title="État des appareils" footer="Touche un appareil pour le tester à nouveau." padded={false}>
        {DEVICES.map((d, i) => {
          const h = status[d.id];
          const color = { checking: t.secondaryLabel, ok: t.green, idle: t.orange, down: t.red }[h.level];
          return (
            <ListRow
              key={d.id} title={d.name} subtitle={d.host} detail={h.text}
              detailColor={h.level === 'down' ? t.red : undefined} hint="Tester à nouveau"
              last={i === DEVICES.length - 1} onPress={() => check(d.id)}
              leading={(
                <View style={s.statusIcon}>
                  {h.level === 'checking'
                    ? <ActivityIndicator size="small" color={t.secondaryLabel} />
                    : <View style={[s.dot, { backgroundColor: color }]} />}
                </View>
              )}
            />
          );
        })}
      </Section>

      <Section
        title="Projecteur"
        footer={`Boutons SL-12 : allumer ${SL12.projectorOn}, éteindre ${SL12.projectorOff}, descendre ${SL12.liftDown}, monter ${SL12.liftUp}, format 1.33 ${SL12.format133}.`}
      >
        <Row>
          <Button label="Descendre" hint="Descend le lift du projecteur" icon={I.lower} vertical {...sl('liftDown')} />
          <Button label="Monter" hint="Remonte le lift du projecteur" icon={I.raise} vertical {...sl('liftUp')} />
        </Row>
        <Row>
          <Button label="Allumer" hint="Allume le projecteur" icon={I.powerOn} {...sl('projectorOn')} />
          <Button label="Éteindre" hint="Éteint le projecteur" icon={I.powerOff} {...sl('projectorOff')} />
        </Row>
        <Row>
          <Button label="Format 1.33" icon={I.aspect} {...sl('format133')} />
        </Row>
      </Section>

      <Section title="Écran" footer={`Boutons SL-12 : descendre ${SL12.screenDown}, monter ${SL12.screenUp}.`}>
        <Row>
          <Button label="Descendre" hint="Descend l'écran" icon={I.lower} vertical {...sl('screenDown')} />
          <Button label="Monter" hint="Remonte l'écran" icon={I.raise} vertical {...sl('screenUp')} />
        </Row>
      </Section>

      <Section
        title="Boutons SL-12"
        footer="Rôles déduits des scénarios K-Touch, pas encore vérifiés (? : utilisé par un scénario, rôle inconnu ; — : utilisé nulle part). Appuie sur chaque bouton, regarde ce qui bouge, puis corrige SL12 dans config.ts."
      >
        {SL12_GRID.map((row) => (
          <Row key={row[0]}>
            {row.map((n) => (
              <Button key={n} label={String(n)} hint={sl12Hint(n)} vertical style={s.key} loading={busy(`sl12-${n}`)} onPress={sl12Press(n)}>
                <Text numberOfLines={1} style={[type.footnote, { color: t.secondaryLabel }]}>{sl12Role(n)}</Text>
              </Button>
            ))}
          </Row>
        ))}
      </Section>

      <Section title="Ampli Yamaha" footer={footer}>
        <Row>
          <Button
            label="Allumer" icon={I.powerOn} selected={amp.PWR === 'On'} loading={busy('y-on')}
            onPress={run('y-on', 'Ampli : allumer', yamaha.on, 'yamaha')}
          />
          <Button
            label="Veille" icon={I.standby} selected={amp.PWR === 'Standby'} loading={busy('y-off')}
            onPress={run('y-off', 'Ampli : veille', yamaha.standby, 'yamaha')}
          />
        </Row>
        {[AMP_INPUTS.slice(0, 2), AMP_INPUTS.slice(2)].map((row) => (
          <Row key={row[0].key}>
            {row.map((i) => (
              <Button
                key={i.key} label={i.label} icon={i.icon} haptic="selection"
                selected={amp.INP === INPUTS[i.key]} loading={busy(`y-${i.key}`)}
                onPress={run(`y-${i.key}`, `Ampli : entrée ${INPUTS[i.key]}`, () => yamaha.input(INPUTS[i.key]))}
              />
            ))}
          </Row>
        ))}
        <Row>
          <Button label="Baisser le volume" icon={I.volDown} iconOnly onPress={tap('Ampli : volume −', yamaha.volDown)} />
          <Button label="Muet" icon={I.mute} selected={amp.MUTE === 'On'} onPress={tap('Ampli : muet', yamaha.muteToggle)} />
          <Button label="Monter le volume" icon={I.volUp} iconOnly onPress={tap('Ampli : volume +', yamaha.volUp)} />
        </Row>
      </Section>

      <Section
        title="Lecteur Blu-ray Sony"
        footer="Allumer : Wake-on-LAN puis Power, seulement s'il dort (≈ 10 s). Éteindre : Power seulement s'il répond. Power : envoie la touche sans condition (bascule)."
      >
        <Row>
          <Button label="Allumer" icon={I.powerOn} loading={busy('s-on')} onPress={run('s-on', 'Blu-ray : allumer', sony.wake, 'sony')} />
          <Button label="Éteindre" icon={I.powerOff} loading={busy('s-off')} onPress={run('s-off', 'Blu-ray : éteindre', sony.off, 'sony', 5000)} />
        </Row>
        <Row>
          <Button
            label="Power" icon={I.power} hint="Bascule marche / veille" loading={busy('s-pwr')}
            onPress={run('s-pwr', 'Blu-ray : Power', () => sony.key('power'), 'sony', 5000)}
          />
        </Row>
      </Section>

      <Section title="Décodeur TV Orange" footer="Code 116 : standard chez Orange, mais pas relevé dans K-Touch.">
        <Row>
          <Button
            label="Marche / veille" icon={I.power} loading={busy('o-pwr')}
            onPress={run('o-pwr', 'Décodeur : marche / veille', () => orange.key('power'), 'orange', 3000)}
          />
        </Row>
      </Section>

      <Section title="Journal">
        {log.length === 0 ? (
          <Text style={[type.subheadline, { color: t.secondaryLabel }]}>Aucune commande pour l’instant.</Text>
        ) : (
          <View accessibilityLiveRegion="polite" style={s.log}>
            {log.map((l, i) => (
              <Text key={i} style={[i === 0 ? type.subheadline : type.footnote, { color: i === 0 ? t.label : t.secondaryLabel }]}>
                {l}
              </Text>
            ))}
          </View>
        )}
      </Section>
    </Screen>
  );
}

const s = StyleSheet.create({
  header: { gap: 4 },
  backBtn: { flexGrow: 0, flexBasis: 'auto', alignSelf: 'flex-start', paddingHorizontal: 0, gap: 4 },
  statusIcon: { width: 20, alignItems: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  key: { gap: 2, paddingVertical: 10 },
  log: { gap: 4 },
});
