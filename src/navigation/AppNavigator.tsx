import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  type Theme,
} from '@react-navigation/native';
import {createBottomTabNavigator} from '@react-navigation/bottom-tabs';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import React from 'react';
import {ActivityIndicator, StatusBar, Text, View} from 'react-native';

import BrowserScreen from '../features/browser/BrowserScreen';
import ComicReaderScreen from '../features/reader/ComicReaderScreen';
import HomeScreen from '../features/home/HomeScreen';
import PlayerScreen from '../features/player/PlayerScreen';
import SettingsScreen from '../features/settings/SettingsScreen';
import SmbFormScreen from '../features/smb/SmbFormScreen';
import SourcesScreen from '../features/sources/SourcesScreen';
import {useConnectionsStore} from '../stores/connectionsStore';
import {useRecentsStore} from '../stores/recentsStore';
import {useSettingsStore} from '../stores/settingsStore';
import {Icon} from '../ui/icons';
import {useAppTheme} from '../ui/theme';
import type {MainTabParamList, RootStackParamList} from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tabs = createBottomTabNavigator<MainTabParamList>();

function MainTabs() {
  const {tokens: t} = useAppTheme();
  return (
    <Tabs.Navigator
      screenOptions={({route}) => ({
        headerShown: false,
        tabBarActiveTintColor: t.primary,
        tabBarInactiveTintColor: t.textMuted,
        tabBarStyle: {
          backgroundColor: t.tabBar,
          borderTopColor: t.border,
          borderTopWidth: 1,
        },
        tabBarLabelStyle: {fontSize: 10.5, fontWeight: '600'},
        tabBarIcon: ({color}) => (
          <Icon
            name={
              route.name === 'Home'
                ? 'home'
                : route.name === 'Sources'
                  ? 'server'
                  : 'settings'
            }
            size={22}
            color={color}
          />
        ),
      })}>
      <Tabs.Screen
        name="Home"
        component={HomeScreen}
        options={{title: '首页', tabBarAccessibilityLabel: '首页'}}
      />
      <Tabs.Screen
        name="Sources"
        component={SourcesScreen}
        options={{title: '来源', tabBarAccessibilityLabel: '来源'}}
      />
      <Tabs.Screen
        name="Settings"
        component={SettingsScreen}
        options={{title: '设置', tabBarAccessibilityLabel: '设置'}}
      />
    </Tabs.Navigator>
  );
}

export default function AppNavigator() {
  const {tokens: t, isDark} = useAppTheme();
  const settingsHydrated = useSettingsStore(state => state.hydrated);
  const connectionsHydrated = useConnectionsStore(state => state.hydrated);
  const recentsHydrated = useRecentsStore(state => state.hydrated);
  const ready = settingsHydrated && connectionsHydrated && recentsHydrated;

  const navTheme: Theme = {
    dark: isDark,
    colors: {
      primary: t.primary,
      background: t.bg,
      card: t.tabBar,
      text: t.text,
      border: t.border,
      notification: t.danger,
    },
    fonts: (isDark ? DarkTheme : DefaultTheme).fonts,
  };

  if (!ready) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: t.bg,
          alignItems: 'center',
          justifyContent: 'center',
        }}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <ActivityIndicator color={t.primary} />
        <Text style={{color: t.textSecondary, marginTop: 10, fontSize: 12}}>
          正在加载…
        </Text>
      </View>
    );
  }

  return (
    <NavigationContainer theme={navTheme}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          contentStyle: {backgroundColor: t.bg},
          animation: 'slide_from_right',
        }}>
        <Stack.Screen name="Main" component={MainTabs} />
        <Stack.Screen name="Browser" component={BrowserScreen} />
        <Stack.Screen name="SmbForm" component={SmbFormScreen} />
        <Stack.Screen
          name="Player"
          component={PlayerScreen}
          options={{animation: 'fade'}}
        />
        <Stack.Screen
          name="ComicReader"
          component={ComicReaderScreen}
          options={{animation: 'fade'}}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
