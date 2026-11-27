/**
 * Retours haptiques légers sur les appuis (recommandés par les HIG).
 * Sur Android on utilise l'API haptique système plutôt que le vibreur.
 */
import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

export function tapFeedback() {
  const p = Platform.OS === 'android'
    ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Virtual_Key)
    : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  p.catch(() => undefined);
}

export function selectionFeedback() {
  const p = Platform.OS === 'android'
    ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Segment_Tick)
    : Haptics.selectionAsync();
  p.catch(() => undefined);
}
