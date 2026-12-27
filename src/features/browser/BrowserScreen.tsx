import {
  useFocusEffect,
  useNavigation,
  useRoute,
  type RouteProp,
} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AppState,
  BackHandler,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

import {AppError, toAppError} from '../../domain/errors';
import {
  baseName,
  buildLocalUri,
  buildSmbUri,
  normalizeLocalPath,
  normalizeRelativePath,
  parentLocalPath,
  parentRelativePath,
} from '../../domain/location';
import {
  formatBytes,
  formatDate,
} from '../../domain/mediaTypes';
import {listDirectory, type BrowseEntry} from '../../domain/services';
import {gateway} from '../../native/gateway';
import type {ProviderRef} from '../../native/types';
import type {RootStackParamList} from '../../navigation/types';
import {useConnectionsStore} from '../../stores/connectionsStore';
import {
  Banner,
  EmptyState,
  ErrorView,
  IconButton,
  Segmented,
  showToast,
} from '../../ui/components';
import {Icon, type IconName} from '../../ui/icons';
import {ThemeTokens, useAppTheme} from '../../ui/theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type Filter = 'all' | 'video' | 'comic';

function kindStyle(
  kind: BrowseEntry['kind'],
  t: ThemeTokens,
): {icon: IconName; color: string; soft: string} {
  if (kind === 'video') {
    return {icon: 'film', color: t.primary, soft: t.primarySoft};
  }
  if (kind === 'comic') {
    return {icon: 'book', color: t.violet, soft: t.violetSoft};
  }
  if (kind === 'subtitle') {
    return {icon: 'file', color: t.teal, soft: t.tealSoft};
  }
  if (kind === 'folder') {
    return {icon: 'folder', color: t.primary, soft: t.primarySoft};
  }
  return {icon: 'file', color: t.textSecondary, soft: t.surfaceAlt};
}

function subtitleOf(entry: BrowseEntry): string {
  if (entry.isDirectory) {
    return '文件夹';
  }
  const label =
    entry.kind === 'video'
      ? '视频'
      : entry.kind === 'comic'
        ? '漫画'
        : entry.kind === 'subtitle'
          ? '字幕'
          : '其他';
  const parts = [label];
  if (entry.size > 0) {
    parts.push(formatBytes(entry.size));
  }
  const date = formatDate(entry.mtime);
  if (date) {
    parts.push(date);
  }
  return parts.join(' · ');
}

function FileRow({
  entry,
  tokens,
  onPress,
}: {
  entry: BrowseEntry;
  tokens: ThemeTokens;
  onPress: () => void;
}) {
  const palette = kindStyle(entry.kind, tokens);
  const openable =
    entry.isDirectory || entry.kind === 'video' || entry.kind === 'comic';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={entry.name}
      onPress={onPress}
      style={({pressed}) => [
        styles.row,
        {
          backgroundColor: pressed ? tokens.surfaceAlt : tokens.surface,
          borderColor: tokens.border,
        },
      ]}>
      <View style={[styles.rowIcon, {backgroundColor: palette.soft}]}>
        <Icon name={palette.icon} size={20} color={palette.color} />
      </View>
      <View style={{flex: 1}}>
        <Text
          numberOfLines={1}
          style={{
            color: openable ? tokens.text : tokens.textSecondary,
            fontSize: 13,
            fontWeight: '600',
          }}>
          {entry.name}
        </Text>
        <Text
          numberOfLines={1}
          style={{color: tokens.textSecondary, fontSize: 10.5, marginTop: 2}}>
          {subtitleOf(entry)}
        </Text>
      </View>
      {openable ? (
        <Icon name="chevronRight" size={18} color={tokens.textMuted} />
      ) : null}
    </Pressable>
  );
}

export default function BrowserScreen() {
  const nav = useNavigation<Nav>();
  const route = useRoute<RouteProp<RootStackParamList, 'Browser'>>();
  const {source, initialPath, title, sourceLabel} = route.params;
  const insets = useSafeAreaInsets();
  const {tokens: t} = useAppTheme();
  const connection = useConnectionsStore(state =>
    source.kind === 'smb'
      ? state.items.find(item => item.id === source.connectionId)
      : undefined,
  );

  const [path, setPath] = useState(initialPath);
  const [entries, setEntries] = useState<BrowseEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const requestId = useRef(0);

  const normalizedPath =
    source.kind === 'local' ? normalizeLocalPath(path) : normalizeRelativePath(path);
  const boundary =
    source.kind === 'local'
      ? normalizeLocalPath(source.rootPath)
      : normalizeRelativePath(source.rootPath);
  const atRoot = normalizedPath === boundary;

  const makeRef = useCallback(
    (targetPath: string): ProviderRef | null => {
      if (source.kind === 'local') {
        return {scheme: 'local', path: targetPath};
      }
      if (!connection) {
        return null;
      }
      return {
        scheme: 'smb',
        connectionId: connection.id,
        host: connection.host,
        port: connection.port,
        username: connection.username,
        password: connection.password,
        anonymous: connection.anonymous,
        share: connection.share,
        path: targetPath,
      };
    },
    [connection, source],
  );

  const load = useCallback(
    async (mode: 'initial' | 'refresh' = 'initial') => {
      const ticket = ++requestId.current;
      if (mode === 'refresh') {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setPermissionDenied(false);
      setError(null);
      const ref = makeRef(path);
      if (!ref) {
        setLoading(false);
        setRefreshing(false);
        setError(new AppError('CONNECTION_DELETED'));
        return;
      }
      try {
        const list = await listDirectory(ref);
        if (ticket !== requestId.current) {
          return;
        }
        setEntries(list);
        setLoading(false);
        setRefreshing(false);
      } catch (caught) {
        if (ticket !== requestId.current) {
          return;
        }
        const appError = toAppError(caught);
        setLoading(false);
        setRefreshing(false);
        setEntries([]);
        if (appError.code === 'PERMISSION_DENIED' && source.kind === 'local') {
          setPermissionDenied(true);
        } else {
          setError(appError);
        }
      }
    },
    [makeRef, path, source.kind],
  );

  useEffect(() => {
    void load('initial');
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      if (source.kind === 'local') {
        void load('initial');
      }
      return undefined;
    }, [load, source.kind]),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && source.kind === 'local') {
        void load('initial');
      }
    });
    return () => subscription.remove();
  }, [load, source.kind]);

  const handleBack = useCallback(() => {
    if (atRoot) {
      nav.goBack();
      return;
    }
    setPath(
      source.kind === 'local'
        ? parentLocalPath(path)
        : parentRelativePath(path),
    );
  }, [atRoot, nav, path, source.kind]);

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener(
        'hardwareBackPress',
        () => {
          handleBack();
          return true;
        },
      );
      return () => subscription.remove();
    }, [handleBack]),
  );

  const openEntry = (entry: BrowseEntry) => {
    if (entry.isDirectory) {
      setPath(entry.path);
      return;
    }
    const ref = makeRef(entry.path);
    if (!ref || (source.kind === 'smb' && !connection)) {
      showToast('连接已被删除');
      return;
    }
    const uri =
      source.kind === 'local'
        ? buildLocalUri(entry.path)
        : buildSmbUri(source.connectionId, connection?.share ?? '', entry.path);
    if (entry.kind === 'video') {
      nav.navigate('Player', {
        providerRef: ref,
        title: entry.name,
        sourceLabel,
        uri,
        rootPath: source.rootPath,
      });
      return;
    }
    if (entry.kind === 'comic') {
      nav.navigate('ComicReader', {
        providerRef: ref,
        fileName: entry.name,
        sourceLabel,
        uri,
      });
      return;
    }
    showToast(
      entry.kind === 'subtitle'
        ? '字幕文件会随视频自动加载'
        : '暂不支持打开此类型',
    );
  };

  const filtered = entries.filter(entry => {
    if (entry.isDirectory || filter === 'all') {
      return true;
    }
    return entry.kind === filter;
  });

  const folderName = atRoot
    ? title
    : source.kind === 'local'
      ? baseName(normalizedPath) || '/'
      : baseName(normalizedPath);
  const pathLine =
    source.kind === 'local'
      ? normalizedPath
      : `${connection?.share ?? ''}${normalizedPath ? `/${normalizedPath}` : ''}`;

  const renderEmpty = () => {
    if (loading) {
      return (
        <View style={{padding: 20, gap: 12}}>
          {[0, 1, 2, 3, 4].map(index => (
            <View
              key={index}
              style={[
                styles.skeletonRow,
                {backgroundColor: t.surface, borderColor: t.border},
              ]}>
              <View
                style={[
                  styles.rowIcon,
                  {backgroundColor: t.surfaceAlt},
                ]}
              />
              <View style={{flex: 1, gap: 7}}>
                <View
                  style={{
                    height: 12,
                    width: '48%',
                    borderRadius: 6,
                    backgroundColor: t.surfaceAlt,
                  }}
                />
                <View
                  style={{
                    height: 9,
                    width: '32%',
                    borderRadius: 5,
                    backgroundColor: t.surfaceAlt,
                  }}
                />
              </View>
            </View>
          ))}
          <Text
            style={{
              color: t.textMuted,
              fontSize: 11,
              textAlign: 'center',
            }}>
            正在读取目录…
          </Text>
        </View>
      );
    }
    if (permissionDenied) {
      return (
        <View style={{paddingHorizontal: 16, paddingTop: 8, gap: 12}}>
          <Banner
            tone="warning"
            title="需要“所有文件访问”权限"
            message="授权后才能浏览设备存储中的视频与漫画；授权前仍可使用应用目录。"
            actionLabel="去授权"
            onAction={() => {
              gateway.openStorageAccessSettings().catch(caught =>
                showToast(toAppError(caught).message),
              );
            }}
          />
        </View>
      );
    }
    if (error) {
      return (
        <ErrorView
          message={error.message}
          onRetry={() => {
            void load('initial');
          }}
          onBack={() => nav.goBack()}
        />
      );
    }
    return (
      <EmptyState
        icon="folder"
        title={filter === 'all' ? '这个目录是空的' : '当前筛选下没有文件'}
        message={
          filter === 'all'
            ? '没有找到视频、漫画或其他文件。可以返回上级目录，或刷新后再试。'
            : '可以切换筛选或返回上级目录。'
        }>
        <View style={{flexDirection: 'row', gap: 8, justifyContent: 'center'}}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="返回上级"
            onPress={handleBack}
            style={[
              styles.smallBtn,
              {borderColor: t.border, backgroundColor: t.surfaceAlt},
            ]}>
            <Text style={{color: t.text, fontSize: 12.5, fontWeight: '600'}}>
              返回上级
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="刷新目录"
            onPress={() => {
              void load('refresh');
            }}
            style={[styles.smallBtn, {borderColor: t.border}]}>
            <Text style={{color: t.textSecondary, fontSize: 12.5, fontWeight: '600'}}>
              刷新
            </Text>
          </Pressable>
        </View>
      </EmptyState>
    );
  };

  return (
    <View style={[{flex: 1, backgroundColor: t.bg, paddingTop: insets.top}]}>
      <View style={styles.appbar}>
        <IconButton
          name="arrowLeft"
          accessibilityLabel="返回"
          onPress={handleBack}
        />
        <View style={{flex: 1}}>
          <Text
            numberOfLines={1}
            style={{color: t.text, fontSize: 16, fontWeight: '700'}}>
            {`${title}${atRoot ? '' : ` · ${folderName}`}`}
          </Text>
          <Text
            numberOfLines={1}
            style={{color: t.textSecondary, fontSize: 11, marginTop: 2}}>
            {pathLine}
          </Text>
        </View>
        <IconButton
          name="refresh"
          accessibilityLabel="刷新目录"
          solid
          size={20}
          onPress={() => {
            void load('refresh');
          }}
        />
      </View>

      {!loading && !error && !permissionDenied ? (
        <>
          <View style={{paddingHorizontal: 16, marginBottom: 8}}>
            <Segmented<Filter>
              value={filter}
              onChange={setFilter}
              options={[
                {label: '全部', value: 'all'},
                {label: '视频', value: 'video'},
                {label: '漫画', value: 'comic'},
              ]}
            />
          </View>
          <FlatList
            data={filtered}
            keyExtractor={item => item.path}
            renderItem={({item}) => (
              <FileRow
                entry={item}
                tokens={t}
                onPress={() => openEntry(item)}
              />
            )}
            contentContainerStyle={{
              paddingHorizontal: 16,
              paddingBottom: Math.max(insets.bottom, 16),
              flexGrow: 1,
            }}
            ItemSeparatorComponent={() => (
              <View style={{height: 8}} />
            )}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  void load('refresh');
                }}
                colors={[t.primary]}
                tintColor={t.primary}
              />
            }
            ListEmptyComponent={renderEmpty()}
            ListFooterComponent={
              filtered.length > 0 ? (
                <Text
                  style={{
                    color: t.textMuted,
                    fontSize: 10.5,
                    marginTop: 10,
                    marginLeft: 4,
                  }}>
                  {`共 ${filtered.length} 项 · 目录优先 · 自然排序`}
                </Text>
              ) : undefined
            }
          />
        </>
      ) : (
        <View style={{flex: 1}}>{renderEmpty()}</View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  appbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 4,
    paddingBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 16,
    borderWidth: 1,
    minHeight: 58,
  },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  smallBtn: {
    paddingHorizontal: 14,
    minHeight: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
