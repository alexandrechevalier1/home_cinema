import React, { useEffect, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { RADIOS, SCENES, SL12, type Remote, type SceneId, type SonyKey, type OrangeKey } from './config';
import { orange, sl12, sony, yamaha } from './devices';
import { runScene } from './scenes';
import { Button, ListRow, Row, Screen, Section, type IconName } from '../ui/components';
import { I } from '../ui/icons';
import { type, useTheme } from '../ui/theme';

const ACTIVITIES: SceneId[] = ['film', 'tv', 'appletv', 'radio', 'cd'];

const ACTIVITY_ICONS: Record<SceneId, IconName> = {
  film: I.film, tv: I.tv, appletv: I.appletv, radio: I.radio, cd: I.cd, off: I.power,
};

export default function HomeCinemaScreen({ onOpenMaintenance }: { onOpenMaintenance: () => void }) {
  const t = useTheme();
  const [remote, setRemote] = useState<Remote | null>(null);
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState<SceneId | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [volume, setVolume] = useState<string | null>(null);

  const push = (m: string) => setLog((l) => [m, ...l].slice(0, 6));

  useEffect(() => {
    const unsub = yamaha.onUpdate((line) => {
      const v = line.match(/^@MAIN:VOL=(.+)$/);
      if (v) setVolume(v[1]);
    });
    // libère la connexion YNCA (une seule autorisée) quand l'app passe en arrière-plan
    const sub = AppState.addEventListener('change', (state: string) => state !== 'active' && yamaha.disconnect());
    return () => {
      unsub();
      sub.remove();
    };
  }, []);

  const start = async (id: SceneId) => {
    setBusy(true);
    setRunning(id);
    setRemote(SCENES[id].remote ?? null);
    await runScene(id, push);
    setBusy(false);
    setRunning(null);
  };

  /** Appui simple : n'affiche une erreur que si la commande échoue */
  const tap = (fn: () => Promise<unknown>) => () => {
    fn().catch((e) => push(`✗ ${String(e)}`));
  };

  return (
    <Screen>
      <View style={s.header}>
        <Text accessibilityRole="header" style={[type.largeTitle, s.title, { color: t.label }]}>Home cinéma</Text>
        <Button
          label="Maintenance" icon={I.maintenance} iconOnly style={s.headerBtn}
          hint="Commandes directes de chaque appareil" onPress={onOpenMaintenance}
        />
        <Button
          label="Tout éteindre" icon={I.power} iconOnly destructive variant="tinted" style={s.headerBtn}
          loading={running === 'off'} disabled={busy}
          onPress={() => { start('off'); setRemote(null); }}
        />
      </View>

      <Section title="Activités">
        <View style={s.grid}>
          {ACTIVITIES.map((id) => (
            <Button
              key={id} label={SCENES[id].label} icon={ACTIVITY_ICONS[id]} vertical haptic="selection"
              style={s.tile} selected={remote === SCENES[id].remote}
              loading={running === id} disabled={busy}
              onPress={() => start(id)}
            />
          ))}
        </View>
      </Section>

      <Section title="Volume" footer={volume ? `Ampli : ${volume} dB` : undefined}>
        <Row>
          <Button label="Baisser le volume" icon={I.volDown} iconOnly onPress={tap(yamaha.volDown)} />
          <Button label="Muet" icon={I.mute} onPress={tap(yamaha.muteToggle)} />
          <Button label="Monter le volume" icon={I.volUp} iconOnly onPress={tap(yamaha.volUp)} />
        </Row>
      </Section>

      {(remote === 'bluray' || remote === 'cd') && <BlurayRemote full={remote === 'bluray'} tap={tap} />}
      {remote === 'tv' && <TvRemote tap={tap} />}
      {remote === 'radio' && <RadioRemote tap={tap} />}
      {remote === 'appletv' && (
        <Section title="Apple TV">
          <Text style={[type.subheadline, { color: t.secondaryLabel }]}>
            Utilise la télécommande de l’Apple TV (ou l’app Apple TV Remote de l’iPhone).
          </Text>
        </Section>
      )}

      <Section title="Journal">
        {log.length === 0 ? (
          <Text style={[type.subheadline, { color: t.secondaryLabel }]}>Aucune action pour l’instant.</Text>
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

      <Button
        label="Tester la connexion" icon={I.test} variant="plain" style={s.testBtn}
        onPress={async () => {
          push((await sl12.ping()) ? 'SL-12 ✓' : 'SL-12 ✗ (injoignable)');
          push((await sony.isAwake()) ? 'Blu-ray allumé' : 'Blu-ray en veille / injoignable');
        }}
      />
    </Screen>
  );
}

type Tap = (fn: () => Promise<unknown>) => () => void;

/** Croix directionnelle avec OK au centre et quatre touches optionnelles dans les coins. */
function DPad({ onUp, onDown, onLeft, onRight, onOk, corners = [] }: {
  onUp: () => void; onDown: () => void; onLeft: () => void; onRight: () => void; onOk: () => void;
  corners?: (React.ReactNode | undefined)[];
}) {
  const [tl, tr, bl, br] = corners;
  const empty = <View style={s.cell} />;
  return (
    <View style={s.dpad}>
      <Row>{tl ?? empty}<Button label="Haut" icon={I.up} iconOnly style={s.cell} onPress={onUp} />{tr ?? empty}</Row>
      <Row>
        <Button label="Gauche" icon={I.left} iconOnly style={s.cell} onPress={onLeft} />
        <Button label="OK" variant="filled" style={s.cell} onPress={onOk} />
        <Button label="Droite" icon={I.right} iconOnly style={s.cell} onPress={onRight} />
      </Row>
      <Row>{bl ?? empty}<Button label="Bas" icon={I.down} iconOnly style={s.cell} onPress={onDown} />{br ?? empty}</Row>
    </View>
  );
}

function BlurayRemote({ full, tap }: { full: boolean; tap: Tap }) {
  const t = useTheme();
  const k = (key: SonyKey) => tap(() => sony.key(key));
  const colorKeys: [string, SonyKey, string][] = [
    ['A', 'yellow', t.keys.yellow], ['B', 'blue', t.keys.blue], ['C', 'red', t.keys.red], ['D', 'green', t.keys.green],
  ];
  return (
    <Section title={full ? 'Lecteur Blu-ray' : 'Lecteur CD'}>
      {full && (
        <>
          <DPad
            onUp={k('up')} onDown={k('down')} onLeft={k('left')} onRight={k('right')} onOk={k('enter')}
            corners={[
              <Button key="tm" label="Top menu" icon={I.topMenu} iconOnly variant="plain" style={s.cell} onPress={k('topMenu')} />,
              <Button key="pu" label="Menu pop-up" icon={I.popup} iconOnly variant="plain" style={s.cell} onPress={k('popupMenu')} />,
              <Button key="st" label="Sous-titres" icon={I.subtitle} iconOnly variant="plain" style={s.cell} onPress={k('subtitle')} />,
              <Button key="rt" label="Retour" icon={I.back} iconOnly variant="plain" style={s.cell} onPress={k('return')} />,
            ]}
          />
          <Row>
            {colorKeys.map(([label, key, color]) => (
              <Button key={key} label={label} onPress={k(key)}>
                <View style={[s.colorDot, { backgroundColor: color }]} />
              </Button>
            ))}
            <Button label="1.33" onPress={tap(() => sl12.button(SL12.format133))} />
          </Row>
          <Row>
            <Button label="Retour rapide" icon={I.rewind} iconOnly onPress={k('rewind')} />
            <Button label="Lecture / pause" icon={I.playPause} iconOnly variant="tinted" onPress={k('playPause')} />
            <Button label="Avance rapide" icon={I.forward} iconOnly onPress={k('forward')} />
          </Row>
        </>
      )}
      <Row>
        <Button label="Piste précédente" icon={I.previous} iconOnly onPress={k('previous')} />
        {full && <Button label="Stop" icon={I.stop} iconOnly onPress={k('stop')} />}
        <Button label="Piste suivante" icon={I.next} iconOnly onPress={k('next')} />
      </Row>
    </Section>
  );
}

function TvRemote({ tap }: { tap: Tap }) {
  const k = (key: OrangeKey) => tap(() => orange.key(key));
  const digits: OrangeKey[][] = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']];
  return (
    <Section title="Décodeur TV">
      {digits.map((r, i) => (
        <Row key={i}>{r.map((d) => <Button key={d} label={d} onPress={k(d)} />)}</Row>
      ))}
      <Row>
        <View style={s.spacer} />
        <Button label="0" onPress={k('0')} />
        <View style={s.spacer} />
      </Row>
      <Row>
        <Button label="Chaîne −" icon={I.minus} onPress={k('chDown')} />
        <Button label="Chaîne +" icon={I.plus} onPress={k('chUp')} />
      </Row>
      <DPad onUp={k('up')} onDown={k('down')} onLeft={k('left')} onRight={k('right')} onOk={k('ok')} />
    </Section>
  );
}

function RadioRemote({ tap }: { tap: Tap }) {
  return (
    <>
      <Section title="Radio FM">
        <Row>
          <Button label="Recherche −" icon={I.rewind} onPress={tap(yamaha.seekDown)} />
          <Button label="Recherche +" icon={I.forward} onPress={tap(yamaha.seekUp)} />
        </Row>
      </Section>
      <Section title="Stations" padded={false}>
        {RADIOS.map((r, i) => (
          <ListRow
            key={r.freq} title={r.name} detail={`${r.freq.replace('.', ',')} MHz`}
            last={i === RADIOS.length - 1} onPress={tap(() => yamaha.fm(r.freq))}
          />
        ))}
      </Section>
    </>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1 },
  headerBtn: { flexGrow: 0, flexBasis: 'auto', width: 50, height: 50, borderRadius: 25 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexBasis: '30%', minWidth: 96 },
  dpad: { gap: 10 },
  cell: { flexGrow: 1, flexBasis: 0, minHeight: 56 },
  spacer: { flexGrow: 1, flexBasis: 0 },
  colorDot: { width: 10, height: 10, borderRadius: 5 },
  log: { gap: 4 },
  testBtn: { flexGrow: 0, flexBasis: 'auto', alignSelf: 'center' },
});
