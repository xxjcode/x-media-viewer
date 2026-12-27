import {useFocusEffect} from '@react-navigation/native';
import React, {useCallback, useEffect, useState} from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

import type {
  ComicFit,
  ComicMode,
  DecoderMode,
  ThemeMode,
} from '../../domain/models';
import {gateway} from '../../native/gateway';
import {useRecentsStore} from '../../stores/recentsStore';
import {useSettingsStore} from '../../stores/settingsStore';
import {
  Badge,
  FormBlock,
  Segmented,
  showToast,
} from '../../ui/components';
import {Icon, IconName} from '../../ui/icons';
import {useAppTheme} from '../../ui/theme';

function GroupLabel({text}: {text: string}) {
  const {tokens: t} = useAppTheme();
  return (
    <Text style={[styles.groupLabel, {color: t.textMuted}]}>{text}</Text>
  );
}

function SettingsRow({
  icon,
  iconColor,
  iconSoft,
  title,
  subtitle,
  danger = false,
  right,
  onPress,
  accessibilityLabel,
}: {
  icon: IconName;
  iconColor: string;
  iconSoft: string;
  title: string;
  subtitle: string;
  danger?: boolean;
  right?: React.ReactNode;
  onPress?: () => void;
  accessibilityLabel: string;
}) {
  const {tokens: t} = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      disabled={!onPress}
      style={({pressed}) => [
        styles.row,
        {borderBottomColor: t.border},
        pressed ? {backgroundColor: t.surfaceAlt} : null,
      ]}>
      <View style={[styles.rowIcon, {backgroundColor: iconSoft}]}>
        <Icon name={icon} size={20} color={iconColor} />
      </View>
      <View style={{flex: 1}}>
        <Text
          style={{
            color: danger ? t.danger : t.text,
            fontSize: 13,
            fontWeight: '600',
          }}>
          {title}
        </Text>
        <Text style={{color: t.textSecondary, fontSize: 10.5, marginTop: 2}}>
          {subtitle}
        </Text>
      </View>
      {right}
    </Pressable>
  );
}

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const {tokens: t} = useAppTheme();
  const themeMode = useSettingsStore(state => state.themeMode);
  const decoderMode = useSettingsStore(state => state.decoderMode);
  const comicMode = useSettingsStore(state => state.comicMode);
  const comicFit = useSettingsStore(state => state.comicFit);
  const setThemeMode = useSettingsStore(state => state.setThemeMode);
  const setDecoderMode = useSettingsStore(state => state.setDecoderMode);
  const setComicMode = useSettingsStore(state => state.setComicMode);
  const setComicFit = useSettingsStore(state => state.setComicFit);
  const clearRecents = useRecentsStore(state => state.clear);

  const [access, setAccess] = useState<'granted' | 'denied' | null>(null);
  const [version, setVersion] = useState('1.0');

  useFocusEffect(
    useCallback(() => {
      gateway
        .getStorageAccess()
        .then(setAccess)
        .catch(() => undefined);
      return undefined;
    }, []),
  );

  useEffect(() => {
    gateway
      .getAppVersion()
      .then(info => setVersion(info.versionName))
      .catch(() => undefined);
  }, []);

  const confirmClear = () => {
    Alert.alert('清除最近记录', '确定清除全部最近记录吗？此操作不可撤销', [
      {text: '取消', style: 'cancel'},
      {
        text: '清除',
        style: 'destructive',
        onPress: () => {
          void clearRecents().then(() => showToast('已清除最近记录'));
        },
      },
    ]);
  };

  return (
    <View style={[{flex: 1, backgroundColor: t.bg, paddingTop: insets.top}]}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <Text style={{color: t.text, fontSize: 24, fontWeight: '800'}}>设置</Text>
          <Text style={{color: t.textSecondary, fontSize: 12, marginTop: 2}}>
            外观、播放、权限与数据
          </Text>
        </View>

        <GroupLabel text="外观" />
        <View
          style={[styles.card, {backgroundColor: t.surface, borderColor: t.border}]}>
          <FormBlock label="主题" right="立即生效并记忆">
            <Segmented<ThemeMode>
              value={themeMode}
              onChange={setThemeMode}
              options={[
                {label: '深色', value: 'dark'},
                {label: '浅色', value: 'light'},
                {label: '跟随系统', value: 'system'},
              ]}
            />
            <Text style={[styles.help, {color: t.textMuted}]}>
              跟随系统时随设备深浅色自动切换；播放器/阅读器保持黑色沉浸。
            </Text>
          </FormBlock>
        </View>

        <GroupLabel text="播放" />
        <View
          style={[styles.card, {backgroundColor: t.surface, borderColor: t.border}]}>
          <FormBlock label="解码方式" right="默认自动">
            <Segmented<DecoderMode>
              value={decoderMode}
              onChange={setDecoderMode}
              options={[
                {label: '自动', value: 'auto'},
                {label: '优先硬解', value: 'hardware'},
                {label: '优先软解', value: 'software'},
              ]}
            />
            <Text style={[styles.help, {color: t.textMuted}]}>
              自动：硬解优先，失败回退设备软解；不含第三方软解库，能力取决于设备。
            </Text>
          </FormBlock>
        </View>

        <GroupLabel text="存储与权限" />
        <View
          style={[styles.card, {backgroundColor: t.surface, borderColor: t.border}]}>
          <SettingsRow
            icon="lock"
            iconColor={t.primary}
            iconSoft={t.primarySoft}
            title="文件访问权限"
            subtitle={
              access === 'granted'
                ? '已授权 · 可浏览设备存储中的视频与漫画'
                : access === 'denied'
                  ? '未授权 · 点击去系统设置授权'
                  : '正在检查权限…'
            }
            accessibilityLabel="文件访问权限设置"
            onPress={() => {
              void gateway.openStorageAccessSettings().catch(error =>
                showToast(String(error?.message ?? '无法打开系统设置')),
              );
            }}
            right={
              access === 'denied' ? (
                <Badge label="去授权" tone="warning" />
              ) : access === 'granted' ? (
                <Badge label="已授权" tone="success" />
              ) : null
            }
          />
        </View>

        <GroupLabel text="阅读" />
        <View
          style={[styles.card, {backgroundColor: t.surface, borderColor: t.border}]}>
          <FormBlock label="默认翻页方式">
            <Segmented<ComicMode>
              value={comicMode}
              onChange={setComicMode}
              options={[
                {label: '左右翻页', value: 'horizontal'},
                {label: '上下滚动', value: 'vertical'},
              ]}
            />
          </FormBlock>
          <View style={{height: 1, backgroundColor: t.border}} />
          <FormBlock label="默认页面适配">
            <Segmented<ComicFit>
              value={comicFit}
              onChange={setComicFit}
              options={[
                {label: '适应屏幕', value: 'contain'},
                {label: '适应宽度', value: 'width'},
              ]}
            />
          </FormBlock>
        </View>

        <GroupLabel text="数据" />
        <View
          style={[styles.card, {backgroundColor: t.surface, borderColor: t.border}]}>
          <SettingsRow
            icon="trash"
            iconColor={t.danger}
            iconSoft={t.dangerSoft}
            title="清除最近记录"
            subtitle="清空首页的观看与阅读进度"
            danger
            accessibilityLabel="清除最近记录"
            onPress={confirmClear}
            right={<Icon name="chevronRight" size={18} color={t.textMuted} />}
          />
        </View>

        <GroupLabel text="关于" />
        <View
          style={[styles.card, {backgroundColor: t.surface, borderColor: t.border}]}>
          <View style={[styles.row, {borderBottomWidth: 0}]}>
            <View style={[styles.rowIcon, {backgroundColor: t.primary}]}>
              <Text style={{color: t.onPrimary, fontWeight: '900', fontSize: 17}}>
                X
              </Text>
            </View>
            <View style={{flex: 1}}>
              <Text style={{color: t.text, fontSize: 13, fontWeight: '600'}}>
                XMediaViewer
              </Text>
              <Text style={{color: t.textSecondary, fontSize: 10.5, marginTop: 2}}>
                {`版本 ${version} · 本地与 NAS 媒体查看器`}
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 28,
  },
  hero: {
    paddingTop: 8,
    paddingBottom: 8,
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
  help: {
    fontSize: 10.5,
    lineHeight: 16,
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
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
