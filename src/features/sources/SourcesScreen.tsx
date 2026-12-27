import {useFocusEffect, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import React, {useCallback, useState} from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

import {toAppError} from '../../domain/errors';
import {gateway} from '../../native/gateway';
import type {LocalRoot} from '../../native/types';
import type {RootStackParamList} from '../../navigation/types';
import {useConnectionsStore} from '../../stores/connectionsStore';
import {Badge, IconButton, showToast} from '../../ui/components';
import {Icon, IconName} from '../../ui/icons';
import {useAppTheme} from '../../ui/theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;

function RowIcon({
  name,
  color,
  soft,
}: {
  name: IconName;
  color: string;
  soft: string;
}) {
  return (
    <View style={[styles.rowIcon, {backgroundColor: soft}]}>
      <Icon name={name} size={20} color={color} />
    </View>
  );
}

export default function SourcesScreen() {
  const nav = useNavigation<Nav>();
  const insets = useSafeAreaInsets();
  const {tokens: t} = useAppTheme();
  const connections = useConnectionsStore(state => state.items);
  const [roots, setRoots] = useState<LocalRoot[]>([]);
  const [access, setAccess] = useState<'granted' | 'denied' | null>(null);

  const refresh = useCallback(() => {
    Promise.all([gateway.getLocalRoots(), gateway.getStorageAccess()])
      .then(([nextRoots, nextAccess]) => {
        setRoots(nextRoots);
        setAccess(nextAccess);
      })
      .catch(error => showToast(toAppError(error).message));
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
      return undefined;
    }, [refresh]),
  );

  const openLocalRoot = (root: LocalRoot) => {
    nav.navigate('Browser', {
      source: {kind: 'local', rootPath: root.path},
      initialPath: root.path,
      title: root.kind === 'storage' ? '本机存储' : '应用目录',
      sourceLabel: root.kind === 'storage' ? '本机存储' : '应用目录',
    });
  };

  const storageRoot = roots.find(root => root.kind === 'storage');
  const appRoot = roots.find(root => root.kind === 'app');

  return (
    <View style={[{flex: 1, backgroundColor: t.bg, paddingTop: insets.top}]}>
      <View style={styles.hero}>
        <View>
          <Text style={{color: t.text, fontSize: 24, fontWeight: '800'}}>来源</Text>
          <Text style={{color: t.textSecondary, fontSize: 12, marginTop: 2}}>
            本机与 NAS 存储
          </Text>
        </View>
        <IconButton
          name="plus"
          accessibilityLabel="添加 SMB 连接"
          color={t.primary}
          solid
          onPress={() => nav.navigate('SmbForm')}
        />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <Text style={[styles.groupLabel, {color: t.textMuted}]}>本机</Text>
        <View
          style={[
            styles.card,
            {backgroundColor: t.surface, borderColor: t.border},
          ]}>
          {storageRoot ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="本机存储"
              onPress={() => openLocalRoot(storageRoot)}
              style={({pressed}) => [
                styles.row,
                {borderBottomColor: t.border},
                pressed ? {backgroundColor: t.surfaceAlt} : null,
              ]}>
              <RowIcon name="folder" color={t.primary} soft={t.primarySoft} />
              <View style={styles.rowMeta}>
                <Text style={[styles.rowTitle, {color: t.text}]}>本机存储</Text>
                <Text
                  numberOfLines={1}
                  style={[styles.rowSub, {color: t.textSecondary}]}>
                  {storageRoot.path}
                </Text>
              </View>
              <View style={styles.rowTail}>
                {access === null ? null : access === 'granted' ? (
                  <Badge label="已授权" tone="success" />
                ) : (
                  <Badge label="未授权" tone="warning" />
                )}
                <Icon name="chevronRight" size={18} color={t.textMuted} />
              </View>
            </Pressable>
          ) : null}
          {appRoot ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="应用目录"
              onPress={() => openLocalRoot(appRoot)}
              style={({pressed}) => [
                styles.row,
                pressed ? {backgroundColor: t.surfaceAlt} : null,
              ]}>
              <RowIcon
                name="folder"
                color={t.textSecondary}
                soft={t.surfaceAlt}
              />
              <View style={styles.rowMeta}>
                <Text style={[styles.rowTitle, {color: t.text}]}>应用目录</Text>
                <Text
                  numberOfLines={1}
                  style={[styles.rowSub, {color: t.textSecondary}]}>
                  应用专属目录 · 始终可访问
                </Text>
              </View>
              <Icon name="chevronRight" size={18} color={t.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <Text style={[styles.groupLabel, {color: t.textMuted}]}>
          {`NAS / SMB${connections.length > 0 ? ` · ${connections.length}` : ''}`}
        </Text>
        {connections.length > 0 ? (
          <View
            style={[
              styles.card,
              {backgroundColor: t.surface, borderColor: t.border},
            ]}>
            {connections.map((connection, index) => (
              <View
                key={connection.id}
                style={[
                  styles.row,
                  {borderBottomColor: t.border},
                  index === connections.length - 1
                    ? {borderBottomWidth: 0}
                    : null,
                ]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`打开 ${connection.name}`}
                  onPress={() =>
                    nav.navigate('Browser', {
                      source: {
                        kind: 'smb',
                        connectionId: connection.id,
                        rootPath: connection.rootPath,
                      },
                      initialPath: connection.rootPath,
                      title: connection.name,
                      sourceLabel: connection.name,
                    })
                  }
                  style={({pressed}) => [
                    styles.rowMain,
                    pressed ? {opacity: 0.7} : null,
                  ]}>
                  <RowIcon name="server" color={t.teal} soft={t.tealSoft} />
                  <View style={styles.rowMeta}>
                    <Text
                      numberOfLines={1}
                      style={[styles.rowTitle, {color: t.text}]}>
                      {connection.name}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[styles.rowSub, {color: t.textSecondary}]}>
                      {`${connection.anonymous ? '匿名' : connection.username}@${connection.host}:${connection.port} / ${connection.share}`}
                    </Text>
                    {connection.rootPath ? (
                      <Text
                        numberOfLines={1}
                        style={[styles.rowSub, {color: t.teal}]}>
                        {`根路径 · ${connection.rootPath}`}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
                <IconButton
                  name="edit"
                  size={18}
                  color={t.textSecondary}
                  accessibilityLabel={`编辑 ${connection.name}`}
                  onPress={() =>
                    nav.navigate('SmbForm', {connectionId: connection.id})
                  }
                />
              </View>
            ))}
          </View>
        ) : (
          <View
            style={[
              styles.addCard,
              {backgroundColor: t.surface, borderColor: t.border},
            ]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="添加 SMB 连接"
              onPress={() => nav.navigate('SmbForm')}
              style={styles.addCardInner}>
              <RowIcon name="plus" color={t.teal} soft={t.tealSoft} />
              <View style={styles.rowMeta}>
                <Text style={[styles.rowTitle, {color: t.text}]}>
                  添加 SMB 连接
                </Text>
                <Text style={[styles.rowSub, {color: t.textSecondary}]}>
                  还没有 NAS 连接 · 支持 SMB2/3 与根路径
                </Text>
              </View>
            </Pressable>
          </View>
        )}

        <Text style={[styles.note, {color: t.textMuted}]}>
          连接保存在本机。点击连接行从根路径开始浏览，点击右侧铅笔编辑或删除；同一主机的不同共享、不同根路径可分别保存。
        </Text>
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
    paddingBottom: 24,
  },
  groupLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginTop: 12,
    marginBottom: 6,
    marginLeft: 4,
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    minHeight: 58,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowMeta: {
    flex: 1,
  },
  rowTitle: {
    fontSize: 13,
    fontWeight: '600',
  },
  rowSub: {
    fontSize: 10.5,
    marginTop: 2,
  },
  rowTail: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  addCard: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 16,
  },
  addCardInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
  },
  note: {
    fontSize: 10.5,
    lineHeight: 16,
    marginTop: 12,
    marginHorizontal: 4,
  },
});
