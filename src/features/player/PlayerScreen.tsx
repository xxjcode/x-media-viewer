import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Video, {
  SelectedTrackType,
  TextTrackType,
  type OnTextTracksData,
  type ReactVideoProps,
  type ReactVideoSourceProperties,
  type VideoRef,
} from 'react-native-video';
import {StatusBar} from 'react-native';

import {toAppError} from '../../domain/errors';
import {formatTime} from '../../domain/mediaTypes';
import {
  createVideoStream,
  discoverSubtitles,
  type SubtitleTrack,
} from '../../domain/services';
import {gateway} from '../../native/gateway';
import type {StreamInfo} from '../../native/types';
import type {RootStackParamList} from '../../navigation/types';
import {useRecentsStore} from '../../stores/recentsStore';
import {useSettingsStore} from '../../stores/settingsStore';
import {SeekSlider} from '../../ui/components';
import {Icon} from '../../ui/icons';
import {immersive} from '../../ui/theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type NativeTextTracks = NonNullable<ReactVideoSourceProperties['textTracks']>;
type SelectedTextTrack = ReactVideoProps['selectedTextTrack'];
interface NativeTextTrack {
  index: number;
  title?: string;
  language?: string;
}

export default function PlayerScreen() {
  const nav = useNavigation<Nav>();
  const route = useRoute<RouteProp<RootStackParamList, 'Player'>>();
  const {providerRef, title, sourceLabel, uri} = route.params;
  const insets = useSafeAreaInsets();
  const {width, height} = useWindowDimensions();
  const isLandscape = width > height;
  const decoderMode = useSettingsStore(state => state.decoderMode);

  const videoRef = useRef<VideoRef>(null);
  const [video, setVideo] = useState<StreamInfo | null>(null);
  const [subtitles, setSubtitles] = useState<SubtitleTrack[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [paused, setPaused] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [buffering, setBuffering] = useState(false);
  const [ended, setEnded] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [subtitlePanel, setSubtitlePanel] = useState(false);
  const [subtitleChoice, setSubtitleChoice] = useState<'auto' | 'off' | string>(
    'auto',
  );
  const [resumeToast, setResumeToast] = useState<string | null>(null);
  const [nativeTracks, setNativeTracks] = useState<NativeTextTrack[]>([]);

  const durationRef = useRef(0);
  const nativeTracksSigRef = useRef('');
  const positionRef = useRef(0);
  const pausedRef = useRef(false);
  const errorRef = useRef<string | null>(null);
  const resumeAppliedRef = useRef(false);
  const resumePositionRef = useRef(
    useRecentsStore.getState().items.find(item => item.uri === uri)?.progress ??
      0,
  );

  const saveProgress = useCallback(
    (position?: number, total?: number) => {
      const dur = total ?? durationRef.current;
      const pos = position ?? positionRef.current;
      if (errorRef.current || dur <= 0) {
        return;
      }
      if (pos <= 0.5) {
        return;
      }
      useRecentsStore.getState().upsert({
        uri,
        kind: 'video',
        title,
        sourceLabel,
        progress: Math.min(pos, dur),
        total: dur,
      });
    },
    [sourceLabel, title, uri],
  );

  // Create streams (video + sidecar subtitles) and release them on exit / retry.
  useEffect(() => {
    let cancelled = false;
    const owned: string[] = [];
    setLoading(true);
    setError(null);
    errorRef.current = null;
    setEnded(false);
    setPaused(false);
    pausedRef.current = false;
    setDuration(0);
    durationRef.current = 0;
    setCurrentTime(0);
    positionRef.current = 0;
    setBuffered(0);
    setBuffering(false);
    setSubtitles([]);
    setSubtitleChoice('auto');
    setSubtitlePanel(false);
    setResumeToast(null);
    setNativeTracks([]);
    nativeTracksSigRef.current = '';
    resumeAppliedRef.current = false;
    setControlsVisible(true);

    const run = async () => {
      try {
        const stream = await createVideoStream(providerRef, title);
        owned.push(stream.id);
        if (cancelled) {
          return;
        }
        const tracks = await discoverSubtitles(providerRef, title);
        owned.push(...tracks.map(track => track.streamId));
        if (cancelled) {
          return;
        }
        // Mount <Video> once subtitles are known so side-loaded tracks are part
        // of the initial source and do not trigger a reload.
        setVideo(stream);
        setSubtitles(tracks);
        setLoading(false);
      } catch (caught) {
        if (!cancelled) {
          const appError = toAppError(caught);
          errorRef.current = appError.message;
          setError(appError.message);
          setLoading(false);
          setControlsVisible(true);
        }
      }
    };
    void run();

    return () => {
      cancelled = true;
      if (owned.length > 0) {
        gateway.releaseStreams(owned.splice(0));
      }
    };
  }, [providerRef, retryTick, title]);

  // Landscape while playing; restore portrait on exit.
  useEffect(() => {
    gateway.setOrientation('landscape');
    return () => {
      gateway.setOrientation('portrait');
    };
  }, []);

  // Periodic progress persistence.
  useEffect(() => {
    const timer = setInterval(() => {
      if (!pausedRef.current && durationRef.current > 0 && !errorRef.current) {
        saveProgress();
      }
    }, 5000);
    return () => {
      clearInterval(timer);
      saveProgress();
    };
  }, [saveProgress]);

  // Auto-hide controls after 3s of playback with no interaction.
  useEffect(() => {
    if (!controlsVisible || paused || loading || error || subtitlePanel) {
      return;
    }
    const timer = setTimeout(() => setControlsVisible(false), 3000);
    return () => clearTimeout(timer);
  }, [controlsVisible, paused, loading, error, subtitlePanel, ended]);

  useEffect(() => {
    if (!resumeToast) {
      return;
    }
    const timer = setTimeout(() => setResumeToast(null), 3000);
    return () => clearTimeout(timer);
  }, [resumeToast]);

  const textTracks = useMemo<NativeTextTracks>(
    () =>
      subtitles.map(track => ({
        title: track.name,
        language: (track.languageTag ?? 'und') as NativeTextTracks[number]['language'],
        // ASS/SSA mime is not in RNV's enum but is forwarded verbatim to Media3.
        type: track.textTrackType as TextTrackType,
        uri: track.url,
      })),
    [subtitles],
  );

  const handleTextTracks = useCallback((data: OnTextTracksData) => {
    const list = data.textTracks ?? [];
    const sig = list
      .map(track => `${track.index}:${track.title ?? ''}:${track.language ?? ''}`)
      .join('|');
    if (sig === nativeTracksSigRef.current) {
      return;
    }
    nativeTracksSigRef.current = sig;
    setNativeTracks(
      list.map(({index, title, language}) => ({index, title, language})),
    );
  }, []);

  const selectedTextTrack = useMemo<SelectedTextTrack>(() => {
    if (subtitleChoice === 'off' || subtitles.length === 0) {
      return {type: SelectedTrackType.DISABLED};
    }
    const name =
      subtitleChoice === 'auto' ? subtitles[0].name : subtitleChoice;
    // Once Media3 reports its text tracks, select by flat index: the initial
    // title-based selection can race with track preparation.
    const match = nativeTracks.find(track => track.title === name);
    if (match) {
      return {type: SelectedTrackType.INDEX, value: match.index};
    }
    return {type: SelectedTrackType.TITLE, value: name};
  }, [nativeTracks, subtitleChoice, subtitles]);

  const activeSubtitle =
    subtitleChoice === 'off' || subtitles.length === 0
      ? null
      : subtitleChoice === 'auto'
        ? subtitles[0]
        : subtitles.find(track => track.name === subtitleChoice) ?? null;
  const subtitleLabel =
    subtitleChoice === 'off'
      ? '关闭'
      : activeSubtitle
        ? activeSubtitle.languageLabel
          ? `${activeSubtitle.languageLabel} · ${activeSubtitle.format}`
          : activeSubtitle.format
        : '未找到';

  const togglePlay = () => {
    if (ended) {
      videoRef.current?.seek(0);
      positionRef.current = 0;
      setCurrentTime(0);
      setEnded(false);
      setPaused(false);
      pausedRef.current = false;
      return;
    }
    const next = !pausedRef.current;
    pausedRef.current = next;
    setPaused(next);
    setControlsVisible(true);
  };

  const seekTo = (seconds: number) => {
    const dur = durationRef.current;
    if (dur <= 0) {
      return;
    }
    const target = Math.max(0, Math.min(dur - 0.2, seconds));
    videoRef.current?.seek(target);
    positionRef.current = target;
    setCurrentTime(target);
    if (ended && target < dur - 0.5) {
      setEnded(false);
      setPaused(false);
      pausedRef.current = false;
    }
    setControlsVisible(true);
  };

  const onLoad = (data: {duration: number}) => {
    durationRef.current = data.duration;
    setDuration(data.duration);
    if (resumeAppliedRef.current) {
      return;
    }
    resumeAppliedRef.current = true;
    const saved = resumePositionRef.current;
    if (saved > 5 && saved < data.duration - 10) {
      videoRef.current?.seek(saved);
      positionRef.current = saved;
      setCurrentTime(saved);
      setResumeToast(`已从 ${formatTime(saved)} 继续播放`);
    }
    setLoading(false);
  };

  const onProgress = (data: {currentTime: number; playableDuration: number}) => {
    positionRef.current = data.currentTime;
    setCurrentTime(data.currentTime);
    if (durationRef.current > 0) {
      setBuffered(
        Math.max(0, Math.min(1, data.playableDuration / durationRef.current)),
      );
    }
  };

  const onEnd = () => {
    setEnded(true);
    setPaused(true);
    pausedRef.current = true;
    setControlsVisible(true);
    positionRef.current = durationRef.current;
    setCurrentTime(durationRef.current);
    saveProgress(durationRef.current, durationRef.current);
  };

  const onError = (event: unknown) => {
    console.log('xmv: video error', JSON.stringify(event));
    const message = '播放失败，可能是不支持的文件格式';
    errorRef.current = message;
    setError(message);
    setLoading(false);
    setControlsVisible(true);
  };

  const retry = () => {
    setError(null);
    errorRef.current = null;
    setVideo(null);
    setRetryTick(tick => tick + 1);
  };

  const chooseSubtitle = (choice: 'auto' | 'off' | string) => {
    setSubtitleChoice(choice);
    setSubtitlePanel(false);
    setControlsVisible(true);
  };

  const back = () => {
    saveProgress();
    nav.goBack();
  };

  const ratio = duration > 0 ? currentTime / duration : 0;
  const topPad = insets.top + (isLandscape ? 6 : 8);
  const bottomPad = insets.bottom + 12;

  const topBar = (
    <View style={[styles.topBar, {paddingTop: topPad}]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="返回"
        onPress={back}
        style={styles.circleBtn}>
        <Icon name="arrowLeft" size={22} color={immersive.text} />
      </Pressable>
      <View style={{flex: 1, marginHorizontal: 8}}>
        <Text
          numberOfLines={1}
          style={{color: immersive.text, fontSize: isLandscape ? 13.5 : 14, fontWeight: '700'}}>
          {title}
        </Text>
        <Text
          numberOfLines={1}
          style={{color: immersive.textDim, fontSize: 10.5, marginTop: 2}}>
          {`${sourceLabel} · 字幕：${subtitleLabel}`}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="字幕"
        onPress={() => {
          setSubtitlePanel(true);
          setControlsVisible(true);
        }}
        style={styles.textPill}>
        <Text style={{color: immersive.text, fontSize: 12.5, fontWeight: '700'}}>
          字幕
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="切换横竖屏"
        onPress={() => {
          gateway.setOrientation(isLandscape ? 'portrait' : 'landscape');
        }}
        style={[styles.circleBtn, {marginLeft: 8}]}>
        <Icon name="rotate" size={20} color={immersive.text} />
      </Pressable>
    </View>
  );

  const centerControls = (
    <View pointerEvents="box-none" style={styles.centerRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="快退10秒"
        onPress={() => seekTo(positionRef.current - 10)}
        style={styles.circleBtn}>
        <Icon name="back10" size={24} color={immersive.text} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={paused || ended ? '播放' : '暂停'}
        onPress={togglePlay}
        style={styles.bigBtn}>
        <Icon
          name={paused || ended ? 'play' : 'pause'}
          size={28}
          color={immersive.text}
        />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="快进10秒"
        onPress={() => seekTo(positionRef.current + 10)}
        style={styles.circleBtn}>
        <Icon name="fwd10" size={24} color={immersive.text} />
      </Pressable>
    </View>
  );

  const bottomControls = (
    <View style={[styles.bottomBar, {paddingBottom: bottomPad}]}>
      <Text style={styles.timeText}>{formatTime(currentTime)}</Text>
      <SeekSlider
        value={ratio}
        buffered={buffered}
        fill={immersive.accent}
        track={immersive.track}
        bufferedColor={immersive.buffer}
        onSlidingComplete={value => {
          if (durationRef.current > 0) {
            seekTo(value * durationRef.current);
          }
        }}
        style={{flex: 1, marginHorizontal: 8}}
      />
      <Text style={styles.timeText}>{formatTime(duration)}</Text>
    </View>
  );

  return (
    <View style={{flex: 1, backgroundColor: immersive.bg}}>
      <StatusBar barStyle="light-content" />
      {video && !error ? (
        <Video
          ref={videoRef}
          source={{uri: video.url, textTracks}}
          selectedTextTrack={selectedTextTrack}
          decoderMode={decoderMode}
          style={StyleSheet.absoluteFill}
          resizeMode="contain"
          paused={paused || loading || ended}
          onLoad={onLoad}
          onProgress={onProgress}
          onEnd={onEnd}
          onError={onError}
          onBuffer={data => setBuffering(data.isBuffering)}
          onTextTracks={handleTextTracks}
          progressUpdateInterval={500}
        />
      ) : null}

      {error ? (
        <>
          <View style={{paddingTop: topPad, paddingHorizontal: 14}}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="返回"
              onPress={back}
              style={[styles.circleBtn, {alignSelf: 'flex-start'}]}>
              <Icon name="arrowLeft" size={22} color={immersive.text} />
            </Pressable>
          </View>
          <View style={styles.errorPanel}>
            <View style={styles.errorHalo}>
              <Icon name="alert" size={28} color="#FCA5A5" />
            </View>
            <Text style={{color: immersive.text, fontSize: 15, fontWeight: '700', textAlign: 'center'}}>
              {error}
            </Text>
            <Text style={{color: immersive.textDim, fontSize: 11.5}}>
              请重试，或返回选择其他文件
            </Text>
            <View style={{flexDirection: 'row', gap: 9, marginTop: 4}}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="重试"
                onPress={retry}
                style={[styles.errBtn, styles.errBtnPrimary]}>
                <Text style={styles.errBtnText}>重试</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="返回"
                onPress={back}
                style={styles.errBtn}>
                <Text style={styles.errBtnText}>返回</Text>
              </Pressable>
            </View>
          </View>
        </>
      ) : loading ? (
        <>
          <View style={{paddingTop: topPad, paddingHorizontal: 14}}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="返回"
              onPress={back}
              style={[styles.circleBtn, {alignSelf: 'flex-start'}]}>
              <Icon name="arrowLeft" size={22} color={immersive.text} />
            </Pressable>
          </View>
          <View style={styles.errorPanel}>
            <ActivityIndicator color={immersive.accent} />
            <Text style={{color: immersive.textDim, fontSize: 12}}>
              正在打开视频…
            </Text>
          </View>
        </>
      ) : (
        <>
          <Pressable
            accessibilityLabel="切换控制层"
            onPress={() => setControlsVisible(visible => !visible)}
            style={StyleSheet.absoluteFill}
          />
          {controlsVisible ? (
            <>
              <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
                {topBar}
                {centerControls}
                {buffering && !paused ? (
                  <View pointerEvents="none" style={styles.bufferingBox}>
                    <ActivityIndicator color={immersive.text} />
                  </View>
                ) : null}
                {resumeToast ? (
                  <View
                    pointerEvents="none"
                    style={[styles.toast, {bottom: bottomPad + 48}]}>
                    <Text style={{color: immersive.text, fontSize: 10.5}}>
                      {resumeToast}
                    </Text>
                  </View>
                ) : null}
                {bottomControls}
              </View>
            </>
          ) : null}
        </>
      )}

      <Modal
        visible={subtitlePanel}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setSubtitlePanel(false)}>
        <View style={styles.modalRoot}>
          <Pressable
            accessibilityLabel="关闭字幕面板"
            style={StyleSheet.absoluteFill}
            onPress={() => setSubtitlePanel(false)}
          />
          <View
            style={
              isLandscape
                ? [styles.subtitlePanel, {top: 0, bottom: 0, right: 0, width: 270, borderLeftWidth: 1}]
                : [styles.subtitlePanel, {left: 0, right: 0, bottom: 0, maxHeight: '62%', borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingBottom: Math.max(insets.bottom, 12)}]
            }>
            <View style={styles.panelHeader}>
              <Text style={{color: immersive.text, fontSize: 14, fontWeight: '700'}}>
                字幕
              </Text>
              <Text style={{color: immersive.textMuted, fontSize: 10}}>
                {subtitles.length > 0
                  ? `${subtitles.length} 条外挂字幕`
                  : '未找到字幕'}
              </Text>
            </View>
            <ScrollView
              style={isLandscape ? {flex: 1} : {flexShrink: 1}}
              contentContainerStyle={{gap: 7}}
              showsVerticalScrollIndicator={false}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="字幕 自动"
                onPress={() => chooseSubtitle('auto')}
                style={[
                  styles.subtitleOption,
                  subtitleChoice === 'auto' ? styles.subtitleOptionActive : null,
                ]}>
                <View style={{flex: 1}}>
                  <Text style={{color: immersive.text, fontSize: 12.5, fontWeight: '600'}}>
                    自动
                  </Text>
                  <Text style={{color: immersive.textMuted, fontSize: 10, marginTop: 2}}>
                    使用同名或带语言后缀的同目录字幕
                  </Text>
                </View>
                {subtitleChoice === 'auto' ? (
                  <Text style={{color: '#BCD4FF', fontSize: 10.5}}>当前</Text>
                ) : null}
              </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="字幕 关闭"
              onPress={() => chooseSubtitle('off')}
              style={[
                styles.subtitleOption,
                subtitleChoice === 'off' ? styles.subtitleOptionActive : null,
              ]}>
              <Text style={{color: immersive.textDim, fontSize: 12.5, flex: 1}}>
                关闭
              </Text>
              {subtitleChoice === 'off' ? (
                <Icon name="check" size={16} color="#BCD4FF" />
              ) : null}
            </Pressable>
            {subtitles.length === 0 ? (
              <Text style={{color: immersive.textMuted, fontSize: 11.5, marginTop: 6}}>
                未找到字幕：同目录需要与视频同名或带语言后缀的 srt / vtt / ass / ssa / ttml 文件。
              </Text>
            ) : null}
            {subtitles.map(track => {
              const selected = subtitleChoice === track.name;
              return (
                <Pressable
                  key={track.name}
                  accessibilityRole="button"
                  accessibilityLabel={`字幕 ${track.name}`}
                  onPress={() => chooseSubtitle(track.name)}
                  style={[
                    styles.subtitleOption,
                    selected ? styles.subtitleOptionActive : null,
                  ]}>
                  <Text
                    numberOfLines={1}
                    style={{color: immersive.text, fontSize: 12.5, flex: 1}}>
                    {track.name}
                  </Text>
                  <Text style={{color: immersive.textMuted, fontSize: 10, marginLeft: 8}}>
                    {`${track.languageLabel ? `${track.languageLabel} · ` : ''}${track.format}`}
                  </Text>
                  {selected ? (
                    <Icon name="check" size={16} color="#BCD4FF" />
                  ) : null}
                </Pressable>
              );
            })}
            </ScrollView>
            <Text style={{color: immersive.textMuted, fontSize: 10, lineHeight: 15, paddingTop: 8}}>
              自动：使用同名或带语言后缀的同目录字幕；支持 srt / vtt / ass / ssa / ttml，自动识别 UTF-8 / UTF-16 / GBK。选择仅本次播放有效。
            </Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingBottom: 26,
    backgroundColor: 'rgba(4,6,10,0.55)',
  },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 24,
    backgroundColor: 'rgba(4,6,10,0.55)',
  },
  centerRow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 34,
  },
  errBtn: {
    minHeight: 38,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: immersive.border,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  errBtnPrimary: {
    backgroundColor: immersive.accent,
    borderColor: immersive.accent,
  },
  errBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  circleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(8,10,15,0.55)',
    borderWidth: 1,
    borderColor: immersive.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bigBtn: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: 'rgba(79,141,255,0.95)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  textPill: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    backgroundColor: 'rgba(8,10,15,0.55)',
    borderWidth: 1,
    borderColor: immersive.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeText: {
    color: immersive.text,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    minWidth: 42,
    textAlign: 'center',
  },
  bufferingBox: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: 'rgba(8,10,15,0.78)',
    borderWidth: 1,
    borderColor: immersive.border,
    borderRadius: 99,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  errorPanel: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 26,
  },
  errorHalo: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(248,113,113,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(248,113,113,0.32)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalRoot: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  subtitlePanel: {
    position: 'absolute',
    backgroundColor: immersive.panel,
    borderColor: immersive.border,
    borderWidth: 0,
    padding: 16,
    gap: 7,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  subtitleOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  subtitleOptionActive: {
    backgroundColor: 'rgba(79,141,255,0.2)',
    borderColor: 'rgba(79,141,255,0.5)',
  },
});
