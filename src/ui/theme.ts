/**
 * Couleurs et typographie inspirées des Human Interface Guidelines d'Apple.
 * Les valeurs reprennent les couleurs système iOS (clair / sombre) pour que l'app
 * ressemble à une app native et suive le réglage d'apparence du téléphone.
 */
import { Platform, StatusBar, useColorScheme, type TextStyle } from 'react-native';

const light = {
  groupedBackground: '#F2F2F7', // systemGroupedBackground
  card: '#FFFFFF', // secondarySystemGroupedBackground
  label: '#000000',
  secondaryLabel: 'rgba(60,60,67,0.6)',
  separator: 'rgba(60,60,67,0.29)',
  fill: 'rgba(118,118,128,0.12)', // tertiarySystemFill
  tint: '#007AFF', // systemBlue
  tintFill: 'rgba(0,122,255,0.15)',
  red: '#FF3B30',
  redFill: 'rgba(255,59,48,0.15)',
  green: '#34C759',
  orange: '#FF9500',
  onTint: '#FFFFFF',
  keys: { yellow: '#FFCC00', blue: '#007AFF', red: '#FF3B30', green: '#34C759' },
};

const dark: typeof light = {
  groupedBackground: '#000000',
  card: '#1C1C1E',
  label: '#FFFFFF',
  secondaryLabel: 'rgba(235,235,245,0.6)',
  separator: 'rgba(84,84,88,0.65)',
  fill: 'rgba(118,118,128,0.24)',
  tint: '#0A84FF',
  tintFill: 'rgba(10,132,255,0.22)',
  red: '#FF453A',
  redFill: 'rgba(255,69,58,0.22)',
  green: '#30D158',
  orange: '#FF9F0A',
  onTint: '#FFFFFF',
  keys: { yellow: '#FFD60A', blue: '#0A84FF', red: '#FF453A', green: '#30D158' },
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}

/** Styles de texte iOS (tailles « Large » par défaut, la police système est SF Pro sur iOS). */
export const type = {
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: '700' },
  title3: { fontSize: 20, lineHeight: 25, fontWeight: '600' },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 17, lineHeight: 22 },
  subheadline: { fontSize: 15, lineHeight: 20 },
  footnote: { fontSize: 13, lineHeight: 18 },
} satisfies Record<string, TextStyle>;

/** Taille minimale d'une zone de toucher selon les HIG (44 × 44 pt). */
export const MIN_TOUCH = 44;

/**
 * Marges des zones sûres. Sur iOS, la ScrollView les gère elle-même
 * (contentInsetAdjustmentBehavior) ; sur Android (affichage bord à bord), on laisse
 * la place de la barre d'état en haut et de la barre de gestes en bas.
 */
export const SAFE = Platform.OS === 'android'
  ? { top: StatusBar.currentHeight ?? 24, bottom: 48 }
  : { top: 0, bottom: 0 };
