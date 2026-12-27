import React, {useEffect} from 'react';
import {SafeAreaProvider} from 'react-native-safe-area-context';

import AppNavigator from './src/navigation/AppNavigator';
import {useConnectionsStore} from './src/stores/connectionsStore';
import {useRecentsStore} from './src/stores/recentsStore';
import {useSettingsStore} from './src/stores/settingsStore';

export default function App() {
  useEffect(() => {
    void Promise.all([
      useSettingsStore.getState().load(),
      useConnectionsStore.getState().load(),
      useRecentsStore.getState().load(),
    ]);
  }, []);

  return (
    <SafeAreaProvider>
      <AppNavigator />
    </SafeAreaProvider>
  );
}
