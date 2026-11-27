/** Briques d'interface façon iOS : sections groupées, boutons, lignes de liste, icônes. */
import React, { type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SymbolView, type AndroidSymbol, type SFSymbol } from 'expo-symbols';
import { MIN_TOUCH, SAFE, type, useTheme } from './theme';
import { selectionFeedback, tapFeedback } from './haptics';

/** Page de l'app : fond groupé, défilement, marges des zones sûres. */
export function Screen({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={[s.screen, { backgroundColor: t.groupedBackground }]}>
      <StatusBar style="auto" />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[s.content, { paddingTop: SAFE.top + 8, paddingBottom: SAFE.bottom + 32 }]}
      >
        {children}
      </ScrollView>
    </View>
  );
}

/** Une icône : SF Symbol sur iOS, Material Symbol sur Android. */
export type IconName = { ios: SFSymbol; android: AndroidSymbol };

export function Icon({ name, size = 22, color }: { name: IconName; size?: number; color: string }) {
  return <SymbolView name={name} size={size} tintColor={color} fallback={null} />;
}

/** Section « inset grouped » : en-tête en petites capitales, carte arrondie, pied de section. */
export function Section({ title, footer, children, padded = true }: {
  title?: string; footer?: string; children: ReactNode; padded?: boolean;
}) {
  const t = useTheme();
  return (
    <View style={s.section}>
      {title && (
        <Text accessibilityRole="header" style={[type.footnote, s.sectionHeader, { color: t.secondaryLabel }]}>
          {title.toUpperCase()}
        </Text>
      )}
      <View style={[s.card, padded && s.cardPadded, { backgroundColor: t.card }]}>{children}</View>
      {footer && <Text style={[type.footnote, s.sectionFooter, { color: t.secondaryLabel }]}>{footer}</Text>}
    </View>
  );
}

type Variant = 'filled' | 'tinted' | 'gray' | 'plain';

/**
 * Bouton iOS. `label` sert aussi de libellé VoiceOver : il est obligatoire, même
 * pour un bouton qui n'affiche qu'une icône (`iconOnly`).
 */
export function Button(p: {
  label: string;
  /** Précision lue par VoiceOver / TalkBack après le libellé */
  hint?: string;
  onPress: () => void;
  icon?: IconName;
  iconOnly?: boolean;
  vertical?: boolean;
  variant?: Variant;
  destructive?: boolean;
  selected?: boolean;
  disabled?: boolean;
  loading?: boolean;
  haptic?: 'tap' | 'selection';
  style?: ViewStyle;
  children?: ReactNode;
}) {
  const t = useTheme();
  const variant: Variant = p.selected ? 'filled' : p.variant ?? 'gray';
  const accent = p.destructive ? t.red : t.tint;
  const bg = { filled: accent, tinted: p.destructive ? t.redFill : t.tintFill, gray: t.fill, plain: 'transparent' }[variant];
  const fg = variant === 'filled' ? t.onTint : variant === 'gray' && !p.destructive ? t.label : accent;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.label}
      accessibilityHint={p.hint}
      accessibilityState={{ disabled: !!p.disabled, selected: !!p.selected, busy: !!p.loading }}
      disabled={p.disabled}
      hitSlop={8}
      onPress={() => {
        (p.haptic === 'selection' ? selectionFeedback : tapFeedback)();
        p.onPress();
      }}
      style={({ pressed }) => [
        s.btn,
        p.vertical && s.btnVertical,
        p.iconOnly && s.btnIconOnly,
        { backgroundColor: bg },
        p.style,
        pressed && s.pressed,
        p.disabled && !p.loading && s.disabled,
      ]}
    >
      {p.loading ? <ActivityIndicator color={fg} /> : p.icon && <Icon name={p.icon} color={fg} size={p.vertical ? 28 : 22} />}
      {!p.iconOnly && (
        <Text numberOfLines={2} style={[p.vertical ? type.subheadline : type.body, s.btnText, { color: fg }]}>
          {p.label}
        </Text>
      )}
      {p.children}
    </Pressable>
  );
}

/** Ligne de liste iOS (élément de tête, titre et sous-titre à gauche, détail à droite, séparateur fin). */
export function ListRow({ title, subtitle, detail, detailColor, leading, hint, onPress, last }: {
  title: string; subtitle?: string; detail?: string; detailColor?: string; leading?: ReactNode;
  hint?: string; onPress: () => void; last?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${title}, ${detail}` : title}
      accessibilityHint={hint}
      onPress={() => { tapFeedback(); onPress(); }}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: t.fill }]}
    >
      <View style={[s.rowInner, !last && { borderBottomColor: t.separator, borderBottomWidth: StyleSheet.hairlineWidth }]}>
        {leading}
        <View style={s.rowText}>
          <Text style={[type.body, { color: t.label }]}>{title}</Text>
          {subtitle && <Text style={[type.footnote, { color: t.secondaryLabel }]}>{subtitle}</Text>}
        </View>
        {detail && <Text style={[type.body, { color: detailColor ?? t.secondaryLabel }]}>{detail}</Text>}
      </View>
    </Pressable>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[s.hRow, style]}>{children}</View>;
}

const s = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: 24, paddingHorizontal: 16 },
  section: { gap: 6 },
  sectionHeader: { paddingHorizontal: 16 },
  sectionFooter: { paddingHorizontal: 16 },
  card: { borderRadius: 12, overflow: 'hidden' },
  cardPadded: { padding: 12, gap: 10 },
  btn: {
    flexGrow: 1,
    flexBasis: 0,
    minHeight: MIN_TOUCH + 6,
    minWidth: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
  },
  btnVertical: { flexDirection: 'column', gap: 6, paddingVertical: 16 },
  btnIconOnly: { paddingHorizontal: 0 },
  btnText: { fontWeight: '600', textAlign: 'center' },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.4 },
  row: { paddingLeft: 16 },
  rowInner: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', paddingRight: 16, paddingVertical: 11, gap: 12 },
  rowText: { flex: 1 },
  hRow: { flexDirection: 'row', gap: 10 },
});
