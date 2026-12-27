import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import React from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

import {toAppError} from '../../domain/errors';
import {
  parentLocalPath,
  parseLocationUri,
  stemName,
} from '../../domain/location';
import {formatTime} from '../../domain/mediaTypes';
import type {RecentItem} from '../../domain/models';
import {gateway} from '../../native/gateway';
import type {ProviderRef} from '../../native/types';
import type {RootStackParamList} from '../../navigation/types';
import {useConnectionsStore} from '../../stores/connectionsStore';
import {useRecentsStore} from '../../stores/recentsStore';
import {
  Button,
  EmptyState,
  ProgressBar,
  showToast,
} from '../../ui/components';
import {Icon} from '../../ui/icons';
import {useAppTheme} from '../../ui/theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;

function VideoCard({
  item,
  onPress,
}: {
  item: RecentItem;
  onPress: () => void;
}) {
  const {tokens: t} = useAppTheme();
  const ratio = item.total > 0 ? item.progress / item.total : 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`继续观看 ${item.title}`}
      onPress={onPress}
      style={({pressed}) => [
        styles.mediaCard,
        {
          backgroundColor: pressed ? t.surfaceAlt : t.surface,
          borderColor: t.border,
        },
      ]}>
      <View style={[styles.videoThumb, {backgroundColor: t.primarySoft}]}>
        <Icon name="play" size={20} color={t.primary} />
      </View>
      <View style={{flex: 1}}>
        <Text
          numberOfLines={1}
          style={{color: t.text, fontSize: 13.5, fontWeight: '700'}}>
          {item.title}
        </Text>
        <Text
          numberOfLines={1}
          style={{color: t.textSecondary, fontSize: 11, marginTop: 2, marginBottom: 6}}>
          {item.total > 0
            ? `${item.sourceLabel} · 已观看 ${formatTime(item.progress)} / ${formatTime(item.total)}`
            : `${item.sourceLabel} · 已观看 ${formatTime(item.progress)}`}
        </Text>
        <ProgressBar ratio={ratio} color={t.primary} />
      </View>
    </Pressable>
  );
}

function ComicCard({
  item,
  onPress,
}: {
  item: RecentItem;
  onPress: () => void;
}) {
  const {tokens: t} = useAppTheme();
  const ratio = item.total > 0 ? (item.progress + 1) / item.total : 0;
  const page = item.total > 0 ? Math.min(item.total, item.progress + 1) : 1;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`继续阅读 ${stemName(item.title)}`}
      onPress={onPress}
      style={({pressed}) => [
        styles.mediaCard,
        {
          backgroundColor: pressed ? t.surfaceAlt : t.surface,
          borderColor: t.border,
        },
      ]}>
      <View style={[styles.comicCover, {backgroundColor: t.violetSoft}]}>
        <Icon name="book" size={20} color={t.violet} />
      </View>
      <View style={{flex: 1}}>
        <Text
          numberOfLines={1}
          style={{color: t.text, fontSize: 13.5, fontWeight: '700'}}>
          {stemName(item.title)}
        </Text>
        <Text
          numberOfLines={1}
          style={{color: t.textSecondary, fontSize: 11, marginTop: 2, marginBottom: 6}}>
          {item.total > 0
            ? `${item.sourceLabel} · 第 ${page} / ${item.total} 页`
            : item.sourceLabel}
        </Text>
        <ProgressBar ratio={ratio} color={t.violet} />
      </View>
    </Pressable>
  );
}

export default function HomeScreen() {
  const nav = useNavigation<Nav>();
  const insets = useSafeAreaInsets();
  const {tokens: t} = useAppTheme();
  const items = useRecentsStore(state => state.items);
  const videos = items.filter(item => item.kind === 'video');
  const comics = items.filter(item => item.kind === 'comic');

  const openLocal = async () => {
    try {
      const roots = await gateway.getLocalRoots();
      const root = roots.find(item => item.kind === 'storage') ?? roots[0];
      if (!root) {
        showToast('未找到本地存储');
        return;
      }
      nav.navigate('Browser', {
        source: {kind: 'local', rootPath: root.path},
        initialPath: root.path,
        title: root.kind === 'storage' ? '本机存储' : '应用目录',
        sourceLabel: root.kind === 'storage' ? '本机存储' : '应用目录',
      });
    } catch (error) {
      showToast(toAppError(error).message);
    }
  };

  const openRecent = async (item: RecentItem) => {
    try {
      const location = parseLocationUri(item.uri);
      let providerRef: ProviderRef;
      let sourceLabel = item.sourceLabel;
      let rootPath: string;
      if (location.scheme === 'local') {
        providerRef = {scheme: 'local', path: location.path};
        rootPath = parentLocalPath(location.path);
        try {
          const roots = await gateway.getLocalRoots();
          const matchingRoot = roots.find(root => {
            const rootPathValue =
              root.path.length > 1 ? root.path.replace(/\/+$/, '') : root.path;
            return (
              location.path === rootPathValue ||
              (rootPathValue === '/'
                ? location.path.startsWith('/')
                : location.path.startsWith(`${rootPathValue}/`))
            );
          });
          if (matchingRoot) {
            rootPath = matchingRoot.path;
          }
        } catch {
          // Fall back to the video directory as the picker boundary.
        }
      } else {
        const connection = useConnectionsStore
          .getState()
          .items.find(conn => conn.id === location.connectionId);
        if (!connection) {
          showToast('连接已被删除，可在设置中清除记录');
          return;
        }
        providerRef = {
          scheme: 'smb',
          connectionId: connection.id,
          host: connection.host,
          port: connection.port,
          username: connection.username,
          password: connection.password,
          anonymous: connection.anonymous,
          share: location.share,
          path: location.path,
        };
        sourceLabel = connection.name;
        rootPath = connection.rootPath;
      }
      if (item.kind === 'video') {
        nav.navigate('Player', {
          providerRef,
          title: item.title,
          sourceLabel,
          uri: item.uri,
          rootPath,
        });
      } else {
        nav.navigate('ComicReader', {
          providerRef,
          fileName: item.title,
          sourceLabel,
          uri: item.uri,
        });
      }
    } catch (error) {
      showToast(toAppError(error).message);
    }
  };

  return (
    <View style={[{flex: 1, backgroundColor: t.bg, paddingTop: insets.top}]}>
      <View style={styles.hero}>
        <View>
          <Text style={{color: t.text, fontSize: 24, fontWeight: '800'}}>媒体</Text>
          <Text style={{color: t.textSecondary, fontSize: 12, marginTop: 2}}>
            本地与 NAS，一处观看
          </Text>
        </View>
        <View
          style={{
            width: 38,
            height: 38,
            borderRadius: 12,
            backgroundColor: t.primary,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <Text style={{color: t.onPrimary, fontWeight: '900', fontSize: 18}}>X</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.quickRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="本地文件"
            onPress={() => {
              void openLocal();
            }}
            style={({pressed}) => [
              styles.quickCard,
              {
                backgroundColor: t.primarySoft,
                borderColor: t.primary,
                opacity: pressed ? 0.75 : 1,
              },
            ]}>
            <View style={[styles.quickIcon, {backgroundColor: t.primarySoft}]}>
              <Icon name="folder" size={20} color={t.primary} />
            </View>
            <Text style={{color: t.text, fontSize: 13.5, fontWeight: '700'}}>
              本地文件
            </Text>
            <Text style={{color: t.textSecondary, fontSize: 11}}>设备存储</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="添加 NAS"
            onPress={() => nav.navigate('SmbForm')}
            style={({pressed}) => [
              styles.quickCard,
              {
                backgroundColor: t.tealSoft,
                borderColor: t.teal,
                opacity: pressed ? 0.75 : 1,
              },
            ]}>
            <View style={[styles.quickIcon, {backgroundColor: t.tealSoft}]}>
              <Icon name="server" size={20} color={t.teal} />
            </View>
            <Text style={{color: t.text, fontSize: 13.5, fontWeight: '700'}}>
              添加 NAS
            </Text>
            <Text style={{color: t.textSecondary, fontSize: 11}}>SMB 共享</Text>
          </Pressable>
        </View>

        {items.length === 0 ? (
          <View
            style={[
              styles.emptyCard,
              {backgroundColor: t.surface, borderColor: t.border},
            ]}>
            <EmptyState
              icon="film"
              title="还没有媒体记录"
              message="从本地或 NAS 选择视频与漫画，开始观看后会在这里记住进度。">
              <View style={{gap: 8}}>
                <Button
                  title="浏览本地文件"
                  onPress={() => {
                    void openLocal();
                  }}
                />
                <Button
                  title="添加 NAS 连接"
                  variant="secondary"
                  onPress={() => nav.navigate('SmbForm')}
                />
              </View>
            </EmptyState>
          </View>
        ) : null}

        {videos.length > 0 ? (
          <>
            <Text style={[styles.sectionTitle, {color: t.text}]}>
              继续观看
              <Text style={{color: t.textMuted, fontSize: 11}}>
                {`  ${videos.length} 项`}
              </Text>
            </Text>
            {videos.map(item => (
              <VideoCard
                key={item.uri}
                item={item}
                onPress={() => {
                  void openRecent(item);
                }}
              />
            ))}
          </>
        ) : null}

        {comics.length > 0 ? (
          <>
            <Text style={[styles.sectionTitle, {color: t.text}]}>
              最近漫画
              <Text style={{color: t.textMuted, fontSize: 11}}>
                {`  ${comics.length} 项`}
              </Text>
            </Text>
            {comics.map(item => (
              <ComicCard
                key={item.uri}
                item={item}
                onPress={() => {
                  void openRecent(item);
                }}
              />
            ))}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 20,
    gap: 9,
  },
  quickRow: {
    flexDirection: 'row',
    gap: 10,
  },
  quickCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    gap: 5,
    minHeight: 88,
  },
  quickIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  emptyCard: {
    borderWidth: 1,
    borderRadius: 16,
    marginTop: 12,
    paddingVertical: 18,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 8,
  },
  mediaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 9,
    paddingHorizontal: 11,
  },
  videoThumb: {
    width: 78,
    height: 46,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  comicCover: {
    width: 42,
    height: 56,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
