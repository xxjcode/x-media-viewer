import AsyncStorage from '@react-native-async-storage/async-storage';

import {flushWrites, STORAGE_KEYS} from '../src/data/repositories';
import {
  DEFAULT_SETTINGS,
  sanitizeSettings,
  type SmbConnectionInput,
} from '../src/domain/models';
import {findConnection, useConnectionsStore} from '../src/stores/connectionsStore';
import {useRecentsStore} from '../src/stores/recentsStore';
import {useSettingsStore} from '../src/stores/settingsStore';

const connectionInput = (
  patch: Partial<SmbConnectionInput> = {},
): SmbConnectionInput => ({
  name: '家里的 NAS',
  host: '192.168.1.10',
  port: 445,
  share: 'media',
  rootPath: 'Anime/2026',
  username: 'admin',
  password: 'secret',
  anonymous: false,
  ...patch,
});

beforeEach(async () => {
  await flushWrites();
  await AsyncStorage.clear();
  useSettingsStore.setState({...DEFAULT_SETTINGS, hydrated: false});
  useSettingsStore.setState({hydrated: false});
  useConnectionsStore.setState({items: [], hydrated: false});
  useRecentsStore.setState({items: [], hydrated: false});
});

describe('settings store', () => {
  it('persists theme, decoder and reading preferences and reloads them', async () => {
    const state = useSettingsStore.getState();
    state.setThemeMode('light');
    state.setDecoderMode('software');
    state.setComicMode('vertical');
    state.setComicFit('contain');
    await flushWrites();

    const saved = JSON.parse(
      (await AsyncStorage.getItem(STORAGE_KEYS.settings)) ?? '{}',
    );
    expect(saved).toEqual({
      themeMode: 'light',
      decoderMode: 'software',
      comicMode: 'vertical',
      comicFit: 'contain',
    });

    useSettingsStore.setState({...DEFAULT_SETTINGS, hydrated: false});
    await useSettingsStore.getState().load();
    const reloaded = useSettingsStore.getState();
    expect(reloaded.hydrated).toBe(true);
    expect(reloaded.themeMode).toBe('light');
    expect(reloaded.decoderMode).toBe('software');
    expect(reloaded.comicMode).toBe('vertical');
    expect(reloaded.comicFit).toBe('contain');
  });

  it('falls back to defaults on corrupt or invalid settings', async () => {
    await AsyncStorage.setItem(STORAGE_KEYS.settings, '{bad json');
    await useSettingsStore.getState().load();
    expect(useSettingsStore.getState().themeMode).toBe('system');
    expect(useSettingsStore.getState().decoderMode).toBe('auto');

    expect(
      sanitizeSettings({
        themeMode: 'neon',
        decoderMode: 'hardware',
        comicMode: 'vertical',
        comicFit: 42,
      }),
    ).toEqual({
      themeMode: 'system',
      decoderMode: 'hardware',
      comicMode: 'vertical',
      comicFit: 'width',
    });
  });
});

describe('connections store', () => {
  it('adds, updates, removes and persists connections', async () => {
    const created = await useConnectionsStore
      .getState()
      .add(connectionInput({rootPath: '/Anime//2026/', name: '  家里的 NAS  '}));
    expect(created.name).toBe('家里的 NAS');
    expect(created.rootPath).toBe('Anime/2026');
    expect(findConnection(created.id)?.host).toBe('192.168.1.10');

    const second = await useConnectionsStore.getState().add(
      connectionInput({
        name: '书房共享',
        host: '192.168.1.20',
        share: 'comics',
        rootPath: '',
        anonymous: true,
        username: 'ignored',
        password: 'ignored',
      }),
    );
    expect(second.anonymous).toBe(true);
    expect(second.username).toBe('');
    expect(second.password).toBe('');
    expect(useConnectionsStore.getState().items).toHaveLength(2);

    await useConnectionsStore.getState().update(created.id, {
      ...connectionInput(),
      name: '改名后的 NAS',
      rootPath: 'Anime/2025',
      port: 4450,
    });
    const updated = findConnection(created.id);
    expect(updated?.name).toBe('改名后的 NAS');
    expect(updated?.rootPath).toBe('Anime/2025');
    expect(updated?.port).toBe(4450);

    await useConnectionsStore.getState().remove(second.id);
    await flushWrites();
    const saved = JSON.parse(
      (await AsyncStorage.getItem(STORAGE_KEYS.connections)) ?? '[]',
    );
    expect(saved).toHaveLength(1);
    expect(saved[0].id).toBe(created.id);
    expect(saved[0].rootPath).toBe('Anime/2025');

    useConnectionsStore.setState({items: [], hydrated: false});
    await useConnectionsStore.getState().load();
    expect(useConnectionsStore.getState().items).toHaveLength(1);
    expect(useConnectionsStore.getState().items[0].name).toBe('改名后的 NAS');
  });

  it('validates inputs and sanitizes corrupt storage', async () => {
    await expect(
      useConnectionsStore
        .getState()
        .add(connectionInput({rootPath: 'Anime/../etc'})),
    ).rejects.toMatchObject({code: 'INVALID_ARGUMENT'});
    await expect(
      useConnectionsStore.getState().add(connectionInput({name: '   '})),
    ).rejects.toMatchObject({code: 'INVALID_ARGUMENT'});
    await expect(
      useConnectionsStore
        .getState()
        .add(connectionInput({anonymous: false, username: '  '})),
    ).rejects.toMatchObject({code: 'INVALID_ARGUMENT'});
    await expect(
      useConnectionsStore.getState().add(connectionInput({port: 70000})),
    ).rejects.toMatchObject({code: 'INVALID_ARGUMENT'});
    expect(useConnectionsStore.getState().items).toHaveLength(0);

    await AsyncStorage.setItem(
      STORAGE_KEYS.connections,
      JSON.stringify([
        {id: 'ok', name: 'NAS', host: 'h', port: 445, share: 's', rootPath: 'x'},
        {id: 'bad'},
        'nonsense',
      ]),
    );
    await useConnectionsStore.getState().load();
    expect(useConnectionsStore.getState().items).toHaveLength(1);
    expect(useConnectionsStore.getState().items[0].rootPath).toBe('x');

    await AsyncStorage.setItem(STORAGE_KEYS.connections, 'not-json');
    await useConnectionsStore.getState().load();
    expect(useConnectionsStore.getState().items).toEqual([]);
  });
});

describe('recents store', () => {
  const video = (uri: string, progress = 6, total = 120) => ({
    uri,
    kind: 'video' as const,
    title: 'Video',
    sourceLabel: '本机存储',
    progress,
    total,
  });

  it('dedupes by uri, updates progress, reorders and persists', async () => {
    const store = useRecentsStore.getState();
    store.upsert(video('local:///a.mp4', 6, 130));
    store.upsert({
      uri: 'local:///b.cbz',
      kind: 'comic',
      title: 'Comic',
      sourceLabel: '本机存储',
      progress: 2,
      total: 12,
    });
    expect(useRecentsStore.getState().items.map(item => item.uri)).toEqual([
      'local:///b.cbz',
      'local:///a.mp4',
    ]);

    store.updateProgress('local:///a.mp4', 42, 130);
    const items = useRecentsStore.getState().items;
    expect(items[0].uri).toBe('local:///a.mp4');
    expect(items[0].progress).toBe(42);
    expect(items).toHaveLength(2);

    store.upsert(video('local:///a.mp4', 50, 130));
    expect(useRecentsStore.getState().items).toHaveLength(2);
    await flushWrites();

    const saved = JSON.parse(
      (await AsyncStorage.getItem(STORAGE_KEYS.recents)) ?? '[]',
    );
    expect(saved).toHaveLength(2);
    expect(saved[0].progress).toBe(50);

    useRecentsStore.setState({items: [], hydrated: false});
    await useRecentsStore.getState().load();
    expect(useRecentsStore.getState().items[0].progress).toBe(50);

    await useRecentsStore.getState().clear();
    await flushWrites();
    expect(useRecentsStore.getState().items).toEqual([]);
    expect(await AsyncStorage.getItem(STORAGE_KEYS.recents)).toBe('[]');
  });

  it('caps recents at 50 and removes single entries', () => {
    const store = useRecentsStore.getState();
    for (let i = 0; i < 55; i++) {
      store.upsert(video(`local:///video${i}.mp4`, i, 100));
    }
    const items = useRecentsStore.getState().items;
    expect(items).toHaveLength(50);
    expect(items[0].uri).toBe('local:///video54.mp4');

    store.remove('local:///video54.mp4');
    expect(useRecentsStore.getState().items).toHaveLength(49);
    expect(
      useRecentsStore.getState().items.some(i => i.uri === 'local:///video54.mp4'),
    ).toBe(false);
  });

  it('ignores invalid persisted entries and updateProgress for unknown uris', async () => {
    await AsyncStorage.setItem(
      STORAGE_KEYS.recents,
      JSON.stringify([
        {
          uri: 'local:///ok.mp4',
          kind: 'video',
          title: 'Ok',
          sourceLabel: 'x',
          progress: 3,
          total: 10,
          updatedAt: 100,
        },
        {uri: 'local:///bad', kind: 'music'},
        null,
      ]),
    );
    await useRecentsStore.getState().load();
    expect(useRecentsStore.getState().items).toHaveLength(1);

    useRecentsStore.getState().updateProgress('local:///missing', 10);
    expect(useRecentsStore.getState().items[0].uri).toBe('local:///ok.mp4');
  });
});
