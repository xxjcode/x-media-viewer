import {
  useNavigation,
  useRoute,
  type RouteProp,
} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import React, {useState} from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

import {toAppError} from '../../domain/errors';
import {normalizeRelativePath} from '../../domain/location';
import type {SmbConnectionInput} from '../../domain/models';
import {gateway} from '../../native/gateway';
import type {RootStackParamList} from '../../navigation/types';
import {useConnectionsStore} from '../../stores/connectionsStore';
import {
  Banner,
  Button,
  IconButton,
  Input,
  showToast,
} from '../../ui/components';
import {useAppTheme} from '../../ui/theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export default function SmbFormScreen() {
  const nav = useNavigation<Nav>();
  const route = useRoute<RouteProp<RootStackParamList, 'SmbForm'>>();
  const editingId = route.params?.connectionId;
  const existing = useConnectionsStore(state =>
    state.items.find(item => item.id === editingId),
  );
  const addConnection = useConnectionsStore(state => state.add);
  const updateConnection = useConnectionsStore(state => state.update);
  const removeConnection = useConnectionsStore(state => state.remove);
  const insets = useSafeAreaInsets();
  const {tokens: t} = useAppTheme();

  const [name, setName] = useState(existing?.name ?? '');
  const [host, setHost] = useState(existing?.host ?? '');
  const [port, setPort] = useState(existing ? `${existing.port}` : '445');
  const [share, setShare] = useState(existing?.share ?? '');
  const [rootPath, setRootPath] = useState(existing?.rootPath ?? '');
  const [anonymous, setAnonymous] = useState(existing?.anonymous ?? false);
  const [username, setUsername] = useState(existing?.username ?? '');
  const [password, setPassword] = useState(existing?.password ?? '');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const validate = (
    requireName: boolean,
  ): {input?: SmbConnectionInput; errors: Record<string, string>} => {
    const next: Record<string, string> = {};
    if (requireName && !name.trim()) {
      next.name = '请填写连接名称';
    }
    if (!host.trim()) {
      next.host = '请填写服务器地址';
    }
    const portNumber = Number(port.trim());
    if (
      !/^\d+$/.test(port.trim()) ||
      !Number.isInteger(portNumber) ||
      portNumber < 1 ||
      portNumber > 65535
    ) {
      next.port = '端口范围 1-65535';
    }
    const shareTrimmed = share.trim();
    if (!shareTrimmed) {
      next.share = '请填写共享名';
    } else if (shareTrimmed.includes('/') || shareTrimmed.includes('\\')) {
      next.share = '共享名不能包含斜杠';
    }
    let normalizedRoot = '';
    try {
      normalizedRoot = normalizeRelativePath(rootPath);
    } catch {
      next.rootPath = '根路径不能包含 ..';
    }
    if (!anonymous && !username.trim()) {
      next.username = '请填写用户名（或开启匿名访问）';
    }
    if (Object.keys(next).length > 0) {
      return {errors: next};
    }
    return {
      errors: {},
      input: {
        name: name.trim(),
        host: host.trim(),
        port: portNumber,
        share: shareTrimmed,
        rootPath: normalizedRoot,
        username: username.trim(),
        password,
        anonymous,
      },
    };
  };

  const handleTest = async () => {
    const result = validate(false);
    setErrors(result.errors);
    setTestResult(null);
    setFormError(null);
    if (!result.input) {
      return;
    }
    setTesting(true);
    try {
      await gateway.testConnection({
        host: result.input.host,
        port: result.input.port,
        share: result.input.share,
        rootPath: result.input.rootPath,
        username: result.input.anonymous ? '' : result.input.username,
        password: result.input.anonymous ? '' : result.input.password,
        anonymous: result.input.anonymous,
      });
      setTestResult({ok: true, message: '连接成功'});
    } catch (error) {
      const appError = toAppError(error);
      setTestResult({ok: false, message: appError.message});
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    const result = validate(true);
    setErrors(result.errors);
    setFormError(null);
    if (!result.input) {
      return;
    }
    setSaving(true);
    try {
      if (editingId) {
        await updateConnection(editingId, result.input);
        nav.goBack();
      } else {
        const saved = await addConnection(result.input);
        nav.replace('Browser', {
          source: {
            kind: 'smb',
            connectionId: saved.id,
            rootPath: saved.rootPath,
          },
          initialPath: saved.rootPath,
          title: saved.name,
          sourceLabel: saved.name,
        });
      }
    } catch (error) {
      setFormError(toAppError(error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    if (!editingId) {
      return;
    }
    Alert.alert('删除连接', '删除后该连接及其浏览入口将不可用，确定删除吗？', [
      {text: '取消', style: 'cancel'},
      {
        text: '删除',
        style: 'destructive',
        onPress: () => {
          void removeConnection(editingId)
            .then(() => {
              showToast('已删除连接');
              nav.goBack();
            })
            .catch(error => showToast(toAppError(error).message));
        },
      },
    ]);
  };

  return (
    <View style={[{flex: 1, backgroundColor: t.bg, paddingTop: insets.top}]}>
      <View style={styles.appbar}>
        <IconButton
          name="arrowLeft"
          accessibilityLabel="返回"
          onPress={() => nav.goBack()}
        />
        <View style={{flex: 1}}>
          <Text style={{color: t.text, fontSize: 16, fontWeight: '700'}}>
            {editingId ? '编辑 SMB 连接' : '添加 SMB 连接'}
          </Text>
          <Text style={{color: t.textSecondary, fontSize: 11, marginTop: 2}}>
            支持 SMB2/3 · 账号或匿名
          </Text>
        </View>
      </View>

      <ScrollView
        style={{flex: 1}}
        contentContainerStyle={styles.form}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <Input
          label="名称"
          value={name}
          onChangeText={setName}
          placeholder="例如：家里的 NAS"
          error={errors.name}
          accessibilityLabel="连接名称"
        />
        <Input
          label="服务器地址"
          value={host}
          onChangeText={setHost}
          placeholder="IP 或主机名，例如 192.168.1.10"
          autoCapitalize="none"
          autoCorrect={false}
          error={errors.host}
          accessibilityLabel="服务器地址"
        />
        <View style={{flexDirection: 'row', gap: 9}}>
          <View style={{width: 96}}>
            <Input
              label="端口"
              value={port}
              onChangeText={setPort}
              keyboardType="number-pad"
              error={errors.port}
              accessibilityLabel="端口"
            />
          </View>
          <View style={{flex: 1}}>
            <Input
              label="共享名"
              value={share}
              onChangeText={setShare}
              placeholder="例如 media"
              autoCapitalize="none"
              autoCorrect={false}
              error={errors.share}
              accessibilityLabel="共享名"
            />
          </View>
        </View>
        <Input
          label="根路径"
          optional
          value={rootPath}
          onChangeText={setRootPath}
          placeholder="留空表示共享根，如 Anime/2026"
          autoCapitalize="none"
          autoCorrect={false}
          error={errors.rootPath}
          hint="留空表示共享根；浏览返回不会越过此目录"
          accessibilityLabel="根路径"
        />

        <View style={styles.toggleRow}>
          <View style={{flex: 1}}>
            <Text style={{color: t.text, fontSize: 13, fontWeight: '600'}}>
              匿名访问
            </Text>
            <Text style={{color: t.textSecondary, fontSize: 10.5, marginTop: 1}}>
              关闭时使用下方账号密码
            </Text>
          </View>
          <Switch
            accessibilityLabel="匿名访问"
            value={anonymous}
            onValueChange={value => {
              setAnonymous(value);
              setErrors(prev => ({...prev, username: ''}));
            }}
            trackColor={{false: t.surfaceAlt, true: t.primary}}
            thumbColor="#FFFFFF"
          />
        </View>

        {!anonymous ? (
          <View style={{flexDirection: 'row', gap: 9}}>
            <View style={{flex: 1}}>
              <Input
                label="用户名"
                value={username}
                onChangeText={setUsername}
                autoCapitalize="none"
                autoCorrect={false}
                error={errors.username}
                accessibilityLabel="用户名"
              />
            </View>
            <View style={{flex: 1}}>
              <Input
                label="密码"
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                accessibilityLabel="密码"
                right={
                  <IconButton
                    name="eye"
                    size={18}
                    color={t.textMuted}
                    accessibilityLabel="显示或隐藏密码"
                    onPress={() => setShowPassword(value => !value)}
                  />
                }
              />
            </View>
          </View>
        ) : null}

        {testResult ? (
          <Banner
            tone={testResult.ok ? 'success' : 'danger'}
            title={testResult.ok ? '连接成功' : '连接失败'}
            message={
              testResult.ok
                ? '已找到共享与根路径，可保存并浏览'
                : testResult.message
            }
          />
        ) : null}
        {formError ? (
          <Banner tone="danger" title="保存失败" message={formError} />
        ) : null}
      </ScrollView>

      <View
        style={[
          styles.footer,
          {borderTopColor: t.border, paddingBottom: Math.max(insets.bottom, 12)},
        ]}>
        <View style={{flexDirection: 'row', gap: 8}}>
          <Button
            title="测试连接"
            variant="secondary"
            loading={testing}
            onPress={() => {
              void handleTest();
            }}
            style={{flex: 1}}
          />
          <Button
            title="保存并浏览"
            loading={saving}
            onPress={() => {
              void handleSave();
            }}
            style={{flex: 1.15}}
          />
        </View>
        {editingId ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="删除连接"
            onPress={handleDelete}
            style={{alignSelf: 'center', paddingVertical: 4}}>
            <Text style={{color: t.danger, fontSize: 12.5, fontWeight: '600'}}>
              删除连接
            </Text>
          </Pressable>
        ) : null}
      </View>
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
  form: {
    paddingHorizontal: 16,
    paddingBottom: 18,
    gap: 10,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 2,
  },
  footer: {
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 10,
    gap: 6,
  },
});
