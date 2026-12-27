import {create} from 'zustand';

import {loadJson, saveJson, STORAGE_KEYS} from '../data/repositories';
import {
  DEFAULT_SETTINGS,
  sanitizeSettings,
  type ComicFit,
  type ComicMode,
  type DecoderMode,
  type Settings,
  type ThemeMode,
} from '../domain/models';

function persistSettings(settings: Settings): void {
  const {themeMode, decoderMode, comicMode, comicFit} = settings;
  saveJson(STORAGE_KEYS.settings, {
    themeMode,
    decoderMode,
    comicMode,
    comicFit,
  });
}

interface SettingsState extends Settings {
  hydrated: boolean;
  load: () => Promise<void>;
  setThemeMode: (mode: ThemeMode) => void;
  setDecoderMode: (mode: DecoderMode) => void;
  setComicMode: (mode: ComicMode) => void;
  setComicFit: (fit: ComicFit) => void;
}

export const useSettingsStore = create<SettingsState>((set, get) => {
  const readSettings = (): Settings => {
    const {themeMode, decoderMode, comicMode, comicFit} = get();
    return {themeMode, decoderMode, comicMode, comicFit};
  };
  const update = (patch: Partial<Settings>): void => {
    set(patch);
    persistSettings({...readSettings(), ...patch});
  };
  return {
    ...DEFAULT_SETTINGS,
    hydrated: false,
    load: async () => {
      const settings = sanitizeSettings(await loadJson(STORAGE_KEYS.settings));
      set({...settings, hydrated: true});
    },
    setThemeMode: mode => update({themeMode: mode}),
    setDecoderMode: mode => update({decoderMode: mode}),
    setComicMode: mode => update({comicMode: mode}),
    setComicFit: fit => update({comicFit: fit}),
  };
});
