import React, { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import HomeCinemaScreen from './src/homecinema/HomeCinemaScreen';
import MaintenanceScreen from './src/homecinema/MaintenanceScreen';

/**
 * Deux pages. L'accueil reste monté sous la page Maintenance pour garder son état
 * (télécommande affichée, journal).
 * Pas d'Expo Router : il exige react-native-screens et react-native-safe-area-context,
 * dont le C++ casse le build Android sous Windows (chemins > 260 caractères).
 */
export default function App() {
  const [maintenance, setMaintenance] = useState(false);
  const open = useCallback(() => setMaintenance(true), []);
  const close = useCallback(() => setMaintenance(false), []);

  return (
    <View style={s.root}>
      <View
        style={s.root}
        importantForAccessibility={maintenance ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={maintenance}
      >
        <HomeCinemaScreen onOpenMaintenance={open} />
      </View>
      {maintenance && (
        <View style={StyleSheet.absoluteFill}>
          <MaintenanceScreen onClose={close} />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
});
