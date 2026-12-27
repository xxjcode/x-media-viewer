import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

import {toAppError} from '../../domain/errors';
import {stemName} from '../../domain/location';
import type {ComicMode} from '../../domain/models';
import {openComic, type ComicBook, type ComicPage} from '../../domain/services';
import {gateway} from '../../native/gateway';
import type {RootStackParamList} from '../../navigation/types';
import {useRecentsStore} from '../../stores/recentsStore';
import {useSettingsStore} from '../../stores/settingsStore';
import {SeekSlider, showToast} from '../../ui/components';
import {Icon} from '../../ui/icons';
import {immersive} from '../../ui/theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type Fit = 'contain' | 'width';

export default function ComicReaderScreen() {
  const nav = useNavigation<Nav>();
  const route = useRoute<RouteProp<RootStackParamList, 'ComicReader'>>();
  const {providerRef, fileName, sourceLabel, uri} = route.params;
  const insets = useSafeAreaInsets();
  const {width, height} = useWindowDimensions();
  const defaultMode = useSettingsStore(state => state.comicMode);
  const defaultFit = useSettingsStore(state => state.comicFit);

  const [book, setBook] = useState<ComicBook | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [mode, setMode] = useState<ComicMode>(defaultMode);
  const [fit, setFit] = useState<Fit>(defaultFit);
  const [currentPage, setCurrentPage] = useState(0);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [heights, setHeights] = useState<Record<number, number>>({});

  const listRef = useRef<FlatList<ComicPage>>(null);
  const bookRef = useRef<ComicBook | null>(null);
  const currentPageRef = useRef(0);
  const startPageRef = useRef(0);
  const savedPageRef = useRef(
    useRecentsStore.getState().items.find(item => item.uri === uri)?.progress ??
      0,
  );

  // Load archive stream, resolve pages and release streams on exit/retry.
  useEffect(() => {
    let cancelled = false;
    let owned: string[] = [];
    setLoading(true);
    setError(null);
    setBook(null);
    bookRef.current = null;
    setChromeVisible(true);
    setHeights({});

    openComic(providerRef, fileName)
      .then(result => {
        if (cancelled) {
          gateway.releaseStreams(result.streamIds);
          return;
        }
        owned = result.streamIds;
        bookRef.current = result;
        const start = Math.max(
          0,
          Math.min(
            result.pages.length - 1,
            Math.round(savedPageRef.current),
          ),
        );
        startPageRef.current = start;
        currentPageRef.current = start;
        setCurrentPage(start);
        setBook(result);
        setLoading(false);
        if (start > 0) {
          showToast(`已回到第 ${start + 1} 页`);
        }
      })
      .catch(caught => {
        if (!cancelled) {
          setError(toAppError(caught).message);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      if (owned.length > 0) {
        gateway.releaseStreams(owned.splice(0));
      }
    };
  }, [providerRef, fileName, retryTick]);

  const saveProgress = useCallback(
    (page?: number) => {
      const currentBook = bookRef.current;
      if (!currentBook) {
        return;
      }
      const target = page ?? currentPageRef.current;
      useRecentsStore.getState().upsert({
        uri,
        kind: 'comic',
        title: fileName,
        sourceLabel,
        progress: target,
        total: currentBook.pages.length,
      });
    },
    [fileName, sourceLabel, uri],
  );

  // Save page changes (debounced) and latest page on unmount.
  useEffect(() => {
    if (!book) {
      return;
    }
    const timer = setTimeout(() => saveProgress(currentPage), 300);
    return () => clearTimeout(timer);
  }, [book, currentPage, saveProgress]);

  useEffect(() => {
    return () => {
      saveProgress();
    };
  }, [saveProgress]);

  const pageCount = book?.pages.length ?? 0;

  const setPage = useCallback((next: number) => {
    const clamped = Math.max(0, next);
    currentPageRef.current = clamped;
    setCurrentPage(clamped);
  }, []);

  const pageHeight = useCallback(
    (index: number): number => {
      if (fit !== 'width') {
        return height;
      }
      if (mode === 'vertical') {
        return heights[index] ?? Math.round(width * 1.4);
      }
      return height;
    },
    [fit, heights, height, mode, width],
  );

  const goToPage = useCallback(
    (rawIndex: number, animated = true) => {
      if (!book || book.pages.length === 0) {
        return;
      }
      const index = Math.max(0, Math.min(book.pages.length - 1, rawIndex));
      setPage(index);
      listRef.current?.scrollToIndex({index, animated});
      setChromeVisible(true);
    },
    [book, setPage],
  );

  // When switching reading mode keep the current page in view.
  useEffect(() => {
    if (!book) {
      return;
    }
    const timer = setTimeout(() => {
      listRef.current?.scrollToIndex({
        index: currentPageRef.current,
        animated: false,
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [book, fit, mode]);

  const handleTap = (pageIndex: number, locationX: number) => {
    if (!book) {
      return;
    }
    if (locationX < width * 0.32) {
      if (pageIndex > 0) {
        goToPage(Math.min(currentPageRef.current, pageIndex) - 1);
      } else {
        goToPage(currentPageRef.current - 1);
      }
      return;
    }
    if (locationX > width * 0.68) {
      goToPage(Math.max(currentPageRef.current, pageIndex) + 1);
      return;
    }
    setChromeVisible(visible => !visible);
  };

  const onMomentumEnd = (event: {
    nativeEvent: {contentOffset: {x: number; y: number}};
  }) => {
    if (!book || book.pages.length === 0) {
      return;
    }
    if (mode === 'horizontal') {
      const index = Math.round(event.nativeEvent.contentOffset.x / width);
      setPage(Math.max(0, Math.min(book.pages.length - 1, index)));
      return;
    }
    const y = event.nativeEvent.contentOffset.y + height / 2;
    let acc = 0;
    let found = currentPageRef.current;
    for (let i = 0; i < book.pages.length; i++) {
      const h = pageHeight(i);
      if (y >= acc && y < acc + h) {
        found = i;
        break;
      }
      acc += h;
    }
    setPage(found);
  };

  const measured = useCallback((index: number, h: number) => {
    setHeights(prev => (prev[index] === h ? prev : {...prev, [index]: h}));
  }, []);

  const renderPage = ({item, index}: {item: ComicPage; index: number}) => {
    const imgHeight =
      fit === 'width'
        ? heights[index] ?? Math.round(width * 1.4)
        : height;
    const image = (
      <Pressable
        accessibilityLabel={`第 ${index + 1} 页`}
        onPress={event => handleTap(index, event.nativeEvent.locationX)}
        style={{width, height: fit === 'width' ? imgHeight : height}}>
        <Image
          source={{uri: item.url}}
          style={{width, height: imgHeight}}
          resizeMode="contain"
          onLoad={() => {
            Image.getSize(
              item.url,
              (w, h) => {
                if (w > 0 && h > 0) {
                  measured(index, Math.round((width * h) / w));
                }
              },
              () => undefined,
            );
          }}
        />
      </Pressable>
    );
    if (fit === 'width' && mode === 'horizontal') {
      return (
        <View style={{width, height}}>
          <ScrollView
            style={{width, height}}
            contentContainerStyle={{width, height: imgHeight}}
            showsVerticalScrollIndicator={false}>
            {image}
          </ScrollView>
        </View>
      );
    }
    return image;
  };

  const getItemLayout = (
    _data: ArrayLike<ComicPage> | null | undefined,
    index: number,
  ) => {
    if (mode === 'horizontal') {
      return {length: width, offset: width * index, index};
    }
    let offset = 0;
    for (let i = 0; i < index; i++) {
      offset += pageHeight(i);
    }
    return {length: pageHeight(index), offset, index};
  };

  const topPad = insets.top + 4;
  const bottomPad = insets.bottom + 10;
  const title = book?.title ?? stemName(fileName);
  const modeLabel = mode === 'horizontal' ? '左右翻页' : '上下滚动';
  const fitLabel = fit === 'contain' ? '适应屏幕' : '适应宽度';

  const chrome = chromeVisible && book !== null;

  return (
    <View style={{flex: 1, backgroundColor: immersive.bg}}>
      <StatusBar barStyle="light-content" hidden={!chrome && book !== null} />

      {loading ? (
        <>
          <View style={{paddingTop: topPad, paddingHorizontal: 10}}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="返回"
              onPress={() => nav.goBack()}
              style={styles.circleBtn}>
              <Icon name="arrowLeft" size={22} color={immersive.text} />
            </Pressable>
          </View>
          <View style={styles.centerBox}>
            <ActivityIndicator color={immersive.violet} />
            <Text style={{color: immersive.textDim, fontSize: 12.5}}>
              正在解析漫画…
            </Text>
          </View>
        </>
      ) : error ? (
        <>
          <View style={{paddingTop: topPad, paddingHorizontal: 10}}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="返回"
              onPress={() => nav.goBack()}
              style={styles.circleBtn}>
              <Icon name="arrowLeft" size={22} color={immersive.text} />
            </Pressable>
          </View>
          <View style={styles.centerBox}>
            <View style={styles.errorHalo}>
              <Icon name="alert" size={30} color="#FCA5A5" />
            </View>
            <Text
              style={{
                color: immersive.text,
                fontSize: 15.5,
                fontWeight: '700',
                textAlign: 'center',
              }}>
              {error}
            </Text>
            <Text
              style={{
                color: immersive.textDim,
                fontSize: 11.5,
                textAlign: 'center',
                lineHeight: 18,
                maxWidth: 240,
              }}>
              {stemName(fileName)}
            </Text>
            <View style={{flexDirection: 'row', gap: 10, marginTop: 6}}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="重试"
                onPress={() => {
                  setRetryTick(tick => tick + 1);
                }}
                style={[styles.errBtn, {backgroundColor: immersive.accent, borderColor: immersive.accent}]}>
                <Text style={{color: '#fff', fontSize: 12.5, fontWeight: '700'}}>
                  重试
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="返回"
                onPress={() => nav.goBack()}
                style={styles.errBtn}>
                <Text style={{color: '#fff', fontSize: 12.5, fontWeight: '700'}}>
                  返回
                </Text>
              </Pressable>
            </View>
          </View>
        </>
      ) : book ? (
        <>
          <FlatList
            key={mode}
            ref={listRef}
            data={book.pages}
            keyExtractor={(item, index) => `${index}-${item.streamId}`}
            renderItem={renderPage}
            horizontal={mode === 'horizontal'}
            pagingEnabled={mode === 'horizontal'}
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
            initialScrollIndex={startPageRef.current > 0 ? startPageRef.current : undefined}
            getItemLayout={getItemLayout}
            onScrollToIndexFailed={info => {
              const layout = getItemLayout(book.pages, info.index);
              listRef.current?.scrollToOffset({
                offset: layout.offset,
                animated: false,
              });
            }}
            onMomentumScrollEnd={onMomentumEnd}
            extraData={{fit, heights, width, height}}
            style={{flex: 1}}
          />

          {chrome ? (
            <>
              <View
                pointerEvents="box-none"
                style={[styles.topOverlay, {paddingTop: topPad}]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="返回"
                  onPress={() => {
                    saveProgress();
                    nav.goBack();
                  }}
                  style={styles.circleBtn}>
                  <Icon name="arrowLeft" size={22} color={immersive.text} />
                </Pressable>
                <View style={{flex: 1, marginHorizontal: 8}}>
                  <Text
                    numberOfLines={1}
                    style={{color: immersive.text, fontSize: 13.5, fontWeight: '700'}}>
                    {title}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{color: immersive.textDim, fontSize: 10.5, marginTop: 2}}>
                    {`第 ${currentPage + 1} / ${pageCount} 页 · ${sourceLabel}`}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="切换翻页模式"
                  onPress={() => {
                    setMode(prev =>
                      prev === 'horizontal' ? 'vertical' : 'horizontal',
                    );
                    setChromeVisible(true);
                  }}
                  style={styles.circleBtn}>
                  <Icon
                    name={mode === 'horizontal' ? 'pages' : 'scroll'}
                    size={20}
                    color={immersive.text}
                  />
                </Pressable>
              </View>

              <View
                pointerEvents="box-none"
                style={[styles.bottomOverlay, {paddingBottom: bottomPad}]}>
                <View style={styles.pillRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="切换翻页模式"
                    onPress={() => {
                      setMode(prev =>
                        prev === 'horizontal' ? 'vertical' : 'horizontal',
                      );
                      setChromeVisible(true);
                    }}
                    style={styles.pill}>
                    <Icon
                      name={mode === 'horizontal' ? 'pages' : 'scroll'}
                      size={15}
                      color={immersive.text}
                    />
                    <Text style={styles.pillText}>{modeLabel}</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="切换页面适配"
                    onPress={() => {
                      setFit(prev => (prev === 'contain' ? 'width' : 'contain'));
                      setChromeVisible(true);
                    }}
                    style={[styles.pill, styles.pillActive]}>
                    <Icon
                      name={fit === 'contain' ? 'fit' : 'width'}
                      size={15}
                      color="#E4D9FF"
                    />
                    <Text style={[styles.pillText, {color: '#E4D9FF'}]}>
                      {fitLabel}
                    </Text>
                  </Pressable>
                  <View style={{flex: 1}} />
                  <View style={styles.pagePill}>
                    <Text style={{color: immersive.text, fontSize: 10.5, fontWeight: '600'}}>
                      {`第 ${currentPage + 1} / ${pageCount} 页`}
                    </Text>
                  </View>
                </View>
                <View style={styles.sliderRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="上一页"
                    onPress={() => goToPage(currentPageRef.current - 1)}
                    style={styles.tinyBtn}>
                    <View style={{transform: [{rotate: '180deg'}]}}>
                      <Icon name="chevronRight" size={18} color={immersive.text} />
                    </View>
                  </Pressable>
                  <SeekSlider
                    value={pageCount > 1 ? currentPage / (pageCount - 1) : 0}
                    fill={immersive.violet}
                    track={immersive.track}
                    buffered={0}
                    bufferedColor="transparent"
                    style={{flex: 1, marginHorizontal: 6}}
                    onSlidingComplete={value => {
                      if (pageCount > 1) {
                        goToPage(Math.round(value * (pageCount - 1)));
                      }
                    }}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="下一页"
                    onPress={() => goToPage(currentPageRef.current + 1)}
                    style={styles.tinyBtn}>
                    <Icon name="chevronRight" size={18} color={immersive.text} />
                  </Pressable>
                </View>
              </View>
            </>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  topOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingBottom: 24,
    backgroundColor: 'rgba(4,6,10,0.55)',
  },
  bottomOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 12,
    paddingTop: 28,
    backgroundColor: 'rgba(4,6,10,0.6)',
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
  tinyBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(8,10,15,0.6)',
    borderWidth: 1,
    borderColor: immersive.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 16,
    backgroundColor: 'rgba(8,10,15,0.68)',
    borderWidth: 1,
    borderColor: immersive.border,
  },
  pillActive: {
    backgroundColor: 'rgba(155,123,255,0.24)',
    borderColor: 'rgba(155,123,255,0.55)',
  },
  pillText: {
    color: immersive.text,
    fontSize: 11,
    fontWeight: '600',
  },
  pagePill: {
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(8,10,15,0.68)',
    borderWidth: 1,
    borderColor: immersive.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 5,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 24,
  },
  errorHalo: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(248,113,113,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(248,113,113,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  errBtn: {
    minHeight: 38,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: immersive.border,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
