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
import {
  normalizeLocalPath,
  normalizeRelativePath,
  parentLocalPath,
  parentRelativePath,
} from '../../domain/location';
import {formatBytes, formatTime, subtitleInfo} from '../../domain/mediaTypes';
import {
  createSubtitleTrack,
  createVideoStream,
  discoverSubtitles,
  listSubtitleDirectory,
  type BrowseEntry,
  type SubtitleTrack,
} from '../../domain/services';
import {gateway} from '../../native/gateway';
import type {ProviderRef, StreamInfo} from '../../native/types';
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

type SubtitleChoice =
  | {kind: 'auto'}
  | {kind: 'off'}
  | {kind: 'track'; key: string};

function normalizeProviderPath(ref: ProviderRef, path: string): string {
  return ref.scheme === 'local'
    ? normalizeLocalPath(path)
    : normalizeRelativePath(path);
}

function refAtPath(ref: ProviderRef, path: string): ProviderRef {
  return ref.scheme === 'local'
    ? {scheme: 'local', path}
    : {...ref, path};
}

function isWithinRoot(ref: ProviderRef, path: string, root: string): boolean {
  if (ref.scheme === 'local') {
    return root === '/' || path === root || path.startsWith(`${root}/`);
  }
  return root === '' || path === root || path.startsWith(`${root}/`);
}

function resolvePickerRoot(
  ref: ProviderRef,
  rawRoot: string,
  fallbackDirectory: string,
): string {
  try {
    const root = normalizeProviderPath(ref, rawRoot);
    return isWithinRoot(ref, fallbackDirectory, root)
      ? root
      : fallbackDirectory;
  } catch {
    return fallbackDirectory;
  }
}

function parentProviderPath(ref: ProviderRef, path: string): string {
  return ref.scheme === 'local'
    ? parentLocalPath(path)
    : parentRelativePath(path);
}

function displayProviderPath(ref: ProviderRef, path: string): string {
  if (ref.scheme === 'local') {
    return path || '/';
  }
  return path ? `${ref.share}/${path}` : ref.share;
}

export default function PlayerScreen() {
  const nav = useNavigation<Nav>();
  const route = useRoute<RouteProp<RootStackParamList, 'Player'>>();
  const {providerRef, title, sourceLabel, uri, rootPath} = route.params;
  const insets = useSafeAreaInsets();
  const {width, height} = useWindowDimensions();
  const isLandscape = width > height;
  const decoderMode = useSettingsStore(state => state.decoderMode);
  const videoDirectory = parentProviderPath(providerRef, providerRef.path);
  const pickerRoot = resolvePickerRoot(providerRef, rootPath, videoDirectory);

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
  const [subtitlePicker, setSubtitlePicker] = useState(false);
  const [pickerPath, setPickerPath] = useState(videoDirectory);
  const [pickerEntries, setPickerEntries] = useState<BrowseEntry[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [pickerAdding, setPickerAdding] = useState<string | null>(null);
  const [pickerReloadTick, setPickerReloadTick] = useState(0);
  const [restoringSubtitle, setRestoringSubtitle] = useState(false);
  const [subtitleChoice, setSubtitleChoice] = useState<SubtitleChoice>({
    kind: 'auto',
  });
  const [resumeToast, setResumeToast] = useState<string | null>(null);
  const [nativeTracks, setNativeTracks] = useState<NativeTextTrack[]>([]);

  const durationRef = useRef(0);
  const nativeTracksSigRef = useRef('');
  const positionRef = useRef(0);
  const pausedRef = useRef(false);
  const errorRef = useRef<string | null>(null);
  const resumeAppliedRef = useRef(false);
  const streamIdsRef = useRef<string[]>([]);
  const sessionRef = useRef(0);
  const pendingRestoreRef = useRef<number | null>(null);
  const pickerRequestRef = useRef(0);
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
    const session = ++sessionRef.current;
    const ownedIds: string[] = [];
    streamIdsRef.current = ownedIds;
    let cancelled = false;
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
    setSubtitleChoice({kind: 'auto'});
    setSubtitlePanel(false);
    setSubtitlePicker(false);
    setPickerEntries([]);
    setPickerError(null);
    setPickerAdding(null);
    setPickerPath(videoDirectory);
    pendingRestoreRef.current = null;
    setRestoringSubtitle(false);
    setResumeToast(null);
    setNativeTracks([]);
    nativeTracksSigRef.current = '';
    resumeAppliedRef.current = false;
    setControlsVisible(true);

    const run = async () => {
      try {
        const stream = await createVideoStream(providerRef, title);
        if (cancelled || session !== sessionRef.current) {
          void gateway.releaseStreams([stream.id]);
          return;
        }
        ownedIds.push(stream.id);
        const tracks = await discoverSubtitles(providerRef, title);
        if (cancelled || session !== sessionRef.current) {
          if (tracks.length > 0) {
            void gateway.releaseStreams(tracks.map(track => track.streamId));
          }
          return;
        }
        ownedIds.push(...tracks.map(track => track.streamId));
        // Mount <Video> once subtitles are known so side-loaded tracks are part
        // of the initial source and do not trigger a reload.
        setVideo(stream);
        setSubtitles(tracks);
        setLoading(false);
      } catch (caught) {
        if (!cancelled && session === sessionRef.current) {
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
      if (sessionRef.current === session) {
        sessionRef.current += 1;
      }
      const ids = ownedIds.splice(0);
      if (ids.length > 0) {
        void gateway.releaseStreams(ids);
      }
    };
  }, [providerRef, retryTick, title, videoDirectory]);

  // Load the current subtitle picker directory.
  useEffect(() => {
    if (!subtitlePicker) {
      return;
    }
    const requestId = ++pickerRequestRef.current;
    setPickerLoading(true);
    setPickerError(null);
    const dirRef = refAtPath(providerRef, pickerPath);
    void listSubtitleDirectory(dirRef)
      .then(entries => {
        if (requestId !== pickerRequestRef.current) {
          return;
        }
        setPickerEntries(entries);
        setPickerLoading(false);
      })
      .catch(caught => {
        if (requestId !== pickerRequestRef.current) {
          return;
        }
        setPickerEntries([]);
        setPickerError(toAppError(caught).message);
        setPickerLoading(false);
      });
    return () => {
      if (pickerRequestRef.current === requestId) {
        pickerRequestRef.current += 1;
      }
    };
  }, [pickerPath, pickerReloadTick, providerRef, subtitlePicker]);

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
    if (
      !controlsVisible ||
      paused ||
      loading ||
      error ||
      subtitlePanel ||
      subtitlePicker
    ) {
      return;
    }
    const timer = setTimeout(() => setControlsVisible(false), 3000);
    return () => clearTimeout(timer);
  }, [
    controlsVisible,
    paused,
    loading,
    error,
    subtitlePanel,
    subtitlePicker,
    ended,
  ]);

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
        // Use the file identity rather than basename so identical subtitle
        // names picked from different folders stay distinguishable.
        title: track.key,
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
    if (subtitleChoice.kind === 'off') {
      return {type: SelectedTrackType.DISABLED};
    }
    const target =
      subtitleChoice.kind === 'auto'
        ? subtitles.find(track => track.origin === 'auto') ?? null
        : subtitles.find(track => track.key === subtitleChoice.key) ?? null;
    if (!target) {
      return {type: SelectedTrackType.DISABLED};
    }
    // Once Media3 reports its text tracks, select by flat index: the initial
    // title-based selection can race with track preparation.
    const match = nativeTracks.find(track => track.title === target.key);
    if (match) {
      return {type: SelectedTrackType.INDEX, value: match.index};
    }
    return {type: SelectedTrackType.TITLE, value: target.key};
  }, [nativeTracks, subtitleChoice, subtitles]);

  const activeSubtitle =
    subtitleChoice.kind === 'off'
      ? null
      : subtitleChoice.kind === 'auto'
        ? subtitles.find(track => track.origin === 'auto') ?? null
        : subtitles.find(track => track.key === subtitleChoice.key) ?? null;
  const subtitleLabel =
    subtitleChoice.kind === 'off'
      ? '关闭'
      : activeSubtitle
        ? activeSubtitle.languageLabel
          ? `${activeSubtitle.languageLabel} · ${activeSubtitle.format}`
          : activeSubtitle.format
        : '未找到';
  const autoSubtitleCount = subtitles.filter(
    track => track.origin === 'auto',
  ).length;
  const manualSubtitleCount = subtitles.length - autoSubtitleCount;
  const normalizedPickerPath = normalizeProviderPath(providerRef, pickerPath);
  const atPickerRoot = normalizedPickerPath === pickerRoot;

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
    const pendingRestore = pendingRestoreRef.current;
    if (pendingRestore !== null) {
      pendingRestoreRef.current = null;
      const target =
        data.duration > 0
          ? Math.max(0, Math.min(data.duration - 0.2, pendingRestore))
          : 0;
      if (target > 0) {
        videoRef.current?.seek(target);
      }
      positionRef.current = target;
      setCurrentTime(target);
      setRestoringSubtitle(false);
      setLoading(false);
      resumeAppliedRef.current = true;
      return;
    }
    if (resumeAppliedRef.current) {
      setLoading(false);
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
    setRestoringSubtitle(false);
    setBuffering(false);
    setControlsVisible(true);
  };

  const retry = () => {
    setError(null);
    errorRef.current = null;
    setVideo(null);
    setRestoringSubtitle(false);
    setRetryTick(tick => tick + 1);
  };

  const chooseSubtitle = (choice: SubtitleChoice) => {
    setSubtitleChoice(choice);
    setSubtitlePanel(false);
    setSubtitlePicker(false);
    setPickerAdding(null);
    setControlsVisible(true);
  };

  const openSubtitlePicker = () => {
    setSubtitlePanel(false);
    setPickerPath(videoDirectory);
    setPickerEntries([]);
    setPickerError(null);
    setPickerAdding(null);
    setSubtitlePicker(true);
    setControlsVisible(true);
  };

  const closeSubtitlePickerToList = () => {
    setSubtitlePicker(false);
    setPickerAdding(null);
    setPickerError(null);
    setSubtitlePanel(true);
    setControlsVisible(true);
  };

  const pickerGoUp = () => {
    if (atPickerRoot) {
      return;
    }
    const parent = parentProviderPath(providerRef, normalizedPickerPath);
    if (!isWithinRoot(providerRef, parent, pickerRoot)) {
      return;
    }
    setPickerPath(parent);
  };

  const selectManualSubtitle = async (entry: BrowseEntry) => {
    if (pickerAdding !== null) {
      return;
    }
    const existing = subtitles.find(track => track.path === entry.path);
    if (existing) {
      chooseSubtitle({kind: 'track', key: existing.key});
      return;
    }
    const session = sessionRef.current;
    setPickerAdding(entry.path);
    setPickerError(null);
    try {
      const track = await createSubtitleTrack(
        refAtPath(providerRef, entry.path),
        entry.name,
      );
      if (session !== sessionRef.current) {
        void gateway.releaseStreams([track.streamId]);
        return;
      }
      streamIdsRef.current.push(track.streamId);
      pendingRestoreRef.current = positionRef.current;
      setRestoringSubtitle(true);
      setNativeTracks([]);
      nativeTracksSigRef.current = '';
      setSubtitles(previous => [...previous, track]);
      setSubtitleChoice({kind: 'track', key: track.key});
      setSubtitlePanel(false);
      setSubtitlePicker(false);
      setPickerAdding(null);
      setControlsVisible(true);
    } catch (caught) {
      if (session === sessionRef.current) {
        setPickerError(toAppError(caught).message);
        setPickerAdding(null);
      }
    }
  };

  const openPickerEntry = (entry: BrowseEntry) => {
    if (entry.isDirectory) {
      setPickerPath(entry.path);
      return;
    }
    void selectManualSubtitle(entry);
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
                {buffering || restoringSubtitle ? (
                  <View pointerEvents="none" style={styles.bufferingBox}>
                    <ActivityIndicator color={immersive.text} />
                    {restoringSubtitle ? (
                      <Text
                        style={{
                          color: immersive.textDim,
                          fontSize: 11,
                          marginTop: 8,
                        }}>
                        正在切换字幕…
                      </Text>
                    ) : null}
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
                  ? `${subtitles.length} 条外挂字幕${
                      manualSubtitleCount > 0
                        ? ` · 手动 ${manualSubtitleCount}`
                        : ''
                    }`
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
                onPress={() => chooseSubtitle({kind: 'auto'})}
                style={[
                  styles.subtitleOption,
                  subtitleChoice.kind === 'auto'
                    ? styles.subtitleOptionActive
                    : null,
                ]}>
                <View style={{flex: 1}}>
                  <Text style={{color: immersive.text, fontSize: 12.5, fontWeight: '600'}}>
                    自动
                  </Text>
                  <Text style={{color: immersive.textMuted, fontSize: 10, marginTop: 2}}>
                    使用同名或带语言后缀的同目录字幕
                  </Text>
                </View>
                {subtitleChoice.kind === 'auto' ? (
                  <Text style={{color: '#BCD4FF', fontSize: 10.5}}>当前</Text>
                ) : null}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="字幕 关闭"
                onPress={() => chooseSubtitle({kind: 'off'})}
                style={[
                  styles.subtitleOption,
                  subtitleChoice.kind === 'off'
                    ? styles.subtitleOptionActive
                    : null,
                ]}>
                <Text style={{color: immersive.textDim, fontSize: 12.5, flex: 1}}>
                  关闭
                </Text>
                {subtitleChoice.kind === 'off' ? (
                  <Icon name="check" size={16} color="#BCD4FF" />
                ) : null}
              </Pressable>
              {subtitles.length === 0 ? (
                <Text style={{color: immersive.textMuted, fontSize: 11.5, marginTop: 6}}>
                  未找到字幕：同目录没有与视频同名或带语言后缀的文件，可手动选择其他字幕。
                </Text>
              ) : null}
              {subtitles.map(track => {
                const selected =
                  subtitleChoice.kind === 'track' &&
                  subtitleChoice.key === track.key;
                return (
                  <Pressable
                    key={track.key}
                    accessibilityRole="button"
                    accessibilityLabel={`字幕 ${track.name}`}
                    onPress={() =>
                      chooseSubtitle({kind: 'track', key: track.key})
                    }
                    style={[
                      styles.subtitleOption,
                      selected ? styles.subtitleOptionActive : null,
                    ]}>
                    <View style={{flex: 1}}>
                      <Text
                        numberOfLines={1}
                        style={{color: immersive.text, fontSize: 12.5}}>
                        {track.name}
                      </Text>
                      {track.origin === 'manual' ? (
                        <Text
                          style={{
                            color: immersive.accent,
                            fontSize: 9.5,
                            marginTop: 2,
                          }}>
                          手动添加
                        </Text>
                      ) : null}
                    </View>
                    <Text style={{color: immersive.textMuted, fontSize: 10, marginLeft: 8}}>
                      {`${track.languageLabel ? `${track.languageLabel} · ` : ''}${track.format}`}
                    </Text>
                    {selected ? (
                      <Icon name="check" size={16} color="#BCD4FF" />
                    ) : null}
                  </Pressable>
                );
              })}
              <Text style={{color: immersive.textMuted, fontSize: 9.5, lineHeight: 14, paddingTop: 4}}>
                自动匹配同名/语言后缀字幕；手动可浏览目录选择任意字幕。仅本次播放有效。
              </Text>
            </ScrollView>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="选择其他字幕"
              onPress={openSubtitlePicker}
              style={styles.addSubtitleBtn}>
              <Icon name="plus" size={16} color={immersive.accent} />
              <Text
                style={{
                  color: immersive.accent,
                  fontSize: 12,
                  fontWeight: '700',
                  marginLeft: 6,
                }}>
                选择其他字幕…
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal
        visible={subtitlePicker}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={closeSubtitlePickerToList}>
        <View style={styles.modalRoot}>
          <Pressable
            accessibilityLabel="关闭字幕选择"
            style={StyleSheet.absoluteFill}
            onPress={closeSubtitlePickerToList}
          />
          <View
            style={
              isLandscape
                ? [
                    styles.subtitlePanel,
                    {
                      top: 0,
                      bottom: 0,
                      right: 0,
                      width: 280,
                      borderLeftWidth: 1,
                      paddingBottom: Math.max(insets.bottom, 12),
                    },
                  ]
                : [
                    styles.subtitlePanel,
                    {
                      left: 0,
                      right: 0,
                      bottom: 0,
                      maxHeight: '70%',
                      borderTopLeftRadius: 18,
                      borderTopRightRadius: 18,
                      paddingBottom: Math.max(insets.bottom, 12),
                    },
                  ]
            }>
            <View style={styles.panelHeader}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="返回字幕列表"
                onPress={closeSubtitlePickerToList}
                style={styles.panelBackBtn}>
                <Icon name="arrowLeft" size={18} color={immersive.text} />
              </Pressable>
              <View style={{flex: 1, marginLeft: 8}}>
                <Text style={{color: immersive.text, fontSize: 14, fontWeight: '700'}}>
                  选择字幕
                </Text>
                <Text
                  numberOfLines={1}
                  style={{color: immersive.textMuted, fontSize: 10, marginTop: 2}}>
                  {displayProviderPath(providerRef, normalizedPickerPath)}
                </Text>
              </View>
            </View>
            <ScrollView
              style={isLandscape ? {flex: 1} : {flexShrink: 1}}
              contentContainerStyle={{gap: 7}}
              showsVerticalScrollIndicator={false}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="上一级目录"
                disabled={atPickerRoot || pickerAdding !== null}
                onPress={pickerGoUp}
                style={[
                  styles.subtitleOption,
                  {opacity: atPickerRoot ? 0.4 : 1},
                ]}>
                <View style={styles.pickerIcon}>
                  <Icon name="folder" size={18} color={immersive.textDim} />
                </View>
                <Text style={{color: immersive.textDim, fontSize: 12.5, flex: 1}}>
                  上一级
                </Text>
              </Pressable>
              {pickerLoading ? (
                <View style={{alignItems: 'center', paddingVertical: 18, gap: 8}}>
                  <ActivityIndicator color={immersive.accent} />
                  <Text style={{color: immersive.textMuted, fontSize: 11}}>
                    正在读取目录…
                  </Text>
                </View>
              ) : pickerError ? (
                <View style={{alignItems: 'center', paddingVertical: 14, gap: 10}}>
                  <Text
                    style={{
                      color: immersive.textDim,
                      fontSize: 11.5,
                      textAlign: 'center',
                    }}>
                    {pickerError}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="重试读取目录"
                    onPress={() => setPickerReloadTick(tick => tick + 1)}
                    style={styles.errBtn}>
                    <Text style={styles.errBtnText}>重试</Text>
                  </Pressable>
                </View>
              ) : pickerEntries.length === 0 ? (
                <Text
                  style={{
                    color: immersive.textMuted,
                    fontSize: 11.5,
                    paddingVertical: 12,
                    textAlign: 'center',
                  }}>
                  此目录没有字幕文件
                </Text>
              ) : (
                pickerEntries.map(entry => {
                  const isDirectory = entry.isDirectory;
                  const info = subtitleInfo(entry.name);
                  const adding = pickerAdding === entry.path;
                  const disabled = pickerAdding !== null;
                  return (
                    <Pressable
                      key={entry.path}
                      accessibilityRole="button"
                      accessibilityLabel={entry.name}
                      disabled={disabled}
                      onPress={() => openPickerEntry(entry)}
                      style={[
                        styles.subtitleOption,
                        disabled && !adding ? {opacity: 0.55} : null,
                      ]}>
                      <View style={styles.pickerIcon}>
                        <Icon
                          name={isDirectory ? 'folder' : 'file'}
                          size={18}
                          color={isDirectory ? immersive.accent : immersive.textDim}
                        />
                      </View>
                      <View style={{flex: 1}}>
                        <Text
                          numberOfLines={1}
                          style={{color: immersive.text, fontSize: 12.5}}>
                          {entry.name}
                        </Text>
                        {!isDirectory ? (
                          <Text
                            style={{
                              color: immersive.textMuted,
                              fontSize: 10,
                              marginTop: 2,
                            }}>
                            {`${info?.format ?? '字幕'}${
                              entry.size > 0 ? ` · ${formatBytes(entry.size)}` : ''
                            }`}
                          </Text>
                        ) : null}
                      </View>
                      {adding ? (
                        <ActivityIndicator size="small" color={immersive.accent} />
                      ) : (
                        <Icon
                          name="chevronRight"
                          size={18}
                          color={immersive.textMuted}
                        />
                      )}
                    </Pressable>
                  );
                })
              )}
              <Text
                style={{
                  color: immersive.textMuted,
                  fontSize: 9.5,
                  lineHeight: 14,
                  paddingTop: 4,
                }}>
                仅显示文件夹与字幕文件（srt / vtt / ass / ssa / ttml）；选择后在当前播放位置继续播放。
              </Text>
            </ScrollView>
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
    padding: 12,
    gap: 5,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  panelBackBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  addSubtitleBtn: {
    minHeight: 34,
    marginTop: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(139,183,255,0.45)',
    backgroundColor: 'rgba(79,141,255,0.12)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  pickerIcon: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    marginRight: 8,
  },
  subtitleOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  subtitleOptionActive: {
    backgroundColor: 'rgba(79,141,255,0.2)',
    borderColor: 'rgba(79,141,255,0.5)',
  },
});
