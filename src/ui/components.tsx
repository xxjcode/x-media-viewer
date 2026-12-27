import React, {useCallback, useRef, useState} from 'react';
import {
  ActivityIndicator,
  PanResponder,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  ToastAndroid,
  View,
  ViewStyle,
} from 'react-native';

import {Icon, IconName} from './icons';
import {ThemeTokens, useAppTheme} from './theme';

export function showToast(message: string): void {
  if (Platform.OS === 'android') {
    ToastAndroid.show(message, ToastAndroid.SHORT);
  }
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  small = false,
  style,
}: ButtonProps) {
  const {tokens: t} = useAppTheme();
  const background =
    variant === 'primary'
      ? t.primary
      : variant === 'secondary'
        ? t.surfaceAlt
        : variant === 'danger'
          ? t.dangerSoft
          : 'transparent';
  const foreground =
    variant === 'primary'
      ? t.onPrimary
      : variant === 'danger'
        ? t.danger
        : variant === 'ghost'
          ? t.textSecondary
          : t.text;
  const borderColor =
    variant === 'primary' ? 'transparent' : t.border;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      disabled={disabled || loading}
      style={({pressed}) => [
        styles.button,
        small ? styles.buttonSmall : null,
        {
          backgroundColor:
            pressed && variant === 'primary' ? t.primaryPressed : background,
          borderColor,
          opacity: disabled || loading ? 0.6 : 1,
        },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator size="small" color={foreground} />
      ) : (
        <Text
          style={{color: foreground, fontSize: small ? 12.5 : 14, fontWeight: '700'}}
          numberOfLines={1}>
          {title}
        </Text>
      )}
    </Pressable>
  );
}

interface IconButtonProps {
  name: IconName;
  onPress: () => void;
  accessibilityLabel: string;
  size?: number;
  color?: string;
  solid?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function IconButton({
  name,
  onPress,
  accessibilityLabel,
  size = 22,
  color,
  solid = false,
  disabled = false,
  style,
}: IconButtonProps) {
  const {tokens: t} = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      style={({pressed}) => [
        styles.iconButton,
        solid ? {backgroundColor: t.surface, borderColor: t.border} : null,
        {opacity: pressed ? 0.65 : disabled ? 0.4 : 1},
        style,
      ]}>
      <Icon name={name} size={size} color={color ?? t.text} />
    </Pressable>
  );
}

type BadgeTone =
  | 'blue'
  | 'violet'
  | 'teal'
  | 'success'
  | 'warning'
  | 'danger'
  | 'muted';

export function Badge({label, tone = 'muted'}: {label: string; tone?: BadgeTone}) {
  const {tokens: t} = useAppTheme();
  const palette: Record<BadgeTone, {bg: string; fg: string}> = {
    blue: {bg: t.primarySoft, fg: t.primary},
    violet: {bg: t.violetSoft, fg: t.violet},
    teal: {bg: t.tealSoft, fg: t.teal},
    success: {bg: t.successSoft, fg: t.success},
    warning: {bg: t.warningSoft, fg: t.warning},
    danger: {bg: t.dangerSoft, fg: t.danger},
    muted: {bg: t.surfaceAlt, fg: t.textSecondary},
  };
  const paletteEntry = palette[tone];
  return (
    <View
      style={{
        backgroundColor: paletteEntry.bg,
        borderRadius: 99,
        paddingHorizontal: 8,
        paddingVertical: 3,
      }}>
      <Text style={{color: paletteEntry.fg, fontSize: 10.5, fontWeight: '700'}}>
        {label}
      </Text>
    </View>
  );
}

type BannerTone = 'success' | 'danger' | 'warning' | 'info';

interface BannerProps {
  tone: BannerTone;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function Banner({tone, title, message, actionLabel, onAction}: BannerProps) {
  const {tokens: t} = useAppTheme();
  const palette: Record<BannerTone, {bg: string; fg: string}> = {
    success: {bg: t.successSoft, fg: t.success},
    danger: {bg: t.dangerSoft, fg: t.danger},
    warning: {bg: t.warningSoft, fg: t.warning},
    info: {bg: t.primarySoft, fg: t.primary},
  };
  const colors = palette[tone];
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 9,
        padding: 10,
        borderRadius: 12,
        backgroundColor: colors.bg,
        borderWidth: 1,
        borderColor: colors.fg,
      }}>
      <View style={{marginTop: 1}}>
        <Icon
          name={tone === 'success' ? 'check' : 'alert'}
          size={18}
          color={colors.fg}
        />
      </View>
      <View style={{flex: 1}}>
        <Text style={{color: colors.fg, fontSize: 12.5, fontWeight: '700'}}>
          {title}
        </Text>
        {message ? (
          <Text style={{color: colors.fg, fontSize: 11, marginTop: 2, lineHeight: 16}}>
            {message}
          </Text>
        ) : null}
        {actionLabel && onAction ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            onPress={onAction}
            style={{marginTop: 7, alignSelf: 'flex-start'}}>
            <Text style={{color: colors.fg, fontWeight: '700', fontSize: 12}}>
              {actionLabel} →
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

type InputProps = {
  label?: string;
  optional?: boolean;
  error?: string | null;
  hint?: string;
  right?: React.ReactNode;
} & Omit<TextInputProps, 'style'>;

export function Input({
  label,
  optional = false,
  error,
  hint,
  right,
  ...rest
}: InputProps) {
  const {tokens: t} = useAppTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View>
      {label ? (
        <View style={styles.inputLabelRow}>
          <Text style={{color: t.textSecondary, fontSize: 12, fontWeight: '600'}}>
            {label}
          </Text>
          {optional ? (
            <Text style={{color: t.textMuted, fontSize: 10.5}}>可选</Text>
          ) : null}
        </View>
      ) : null}
      <View
        style={[
          styles.inputBox,
          {
            backgroundColor: t.surface,
            borderColor: error ? t.danger : focused ? t.primary : t.border,
          },
        ]}>
        <TextInput
          {...rest}
          placeholderTextColor={t.textMuted}
          onFocus={event => {
            setFocused(true);
            rest.onFocus?.(event);
          }}
          onBlur={event => {
            setFocused(false);
            rest.onBlur?.(event);
          }}
          style={{
            flex: 1,
            color: t.text,
            fontSize: 13.5,
            paddingVertical: 0,
            minHeight: 40,
          }}
        />
        {right}
      </View>
      {error ? (
        <Text style={{color: t.danger, fontSize: 11, marginTop: 4}}>{error}</Text>
      ) : hint ? (
        <Text style={{color: t.textMuted, fontSize: 11, marginTop: 4}}>{hint}</Text>
      ) : null}
    </View>
  );
}

interface SegmentedOption<T extends string> {
  label: string;
  value: T;
}

interface SegmentedProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  style?: StyleProp<ViewStyle>;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  style,
}: SegmentedProps<T>) {
  const {tokens: t} = useAppTheme();
  return (
    <View
      style={[
        styles.segmented,
        {backgroundColor: t.segBg, borderColor: t.border},
        style,
      ]}>
      {options.map(option => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{selected: active}}
            onPress={() => onChange(option.value)}
            style={[
              styles.segmentedItem,
              active ? {backgroundColor: t.surface} : null,
            ]}>
            <Text
              numberOfLines={1}
              style={{
                fontSize: 12,
                fontWeight: '600',
                color: active ? t.text : t.textSecondary,
              }}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function EmptyState({
  icon,
  title,
  message,
  children,
}: {
  icon: IconName;
  title: string;
  message?: string;
  children?: React.ReactNode;
}) {
  const {tokens: t} = useAppTheme();
  return (
    <View style={styles.centerState}>
      <View
        style={[
          styles.stateHalo,
          {backgroundColor: t.primarySoft, borderColor: t.primary},
        ]}>
        <Icon name={icon} size={30} color={t.primary} />
      </View>
      <Text style={{color: t.text, fontSize: 15.5, fontWeight: '700'}}>{title}</Text>
      {message ? (
        <Text
          style={{
            color: t.textSecondary,
            fontSize: 12,
            lineHeight: 18,
            textAlign: 'center',
            maxWidth: 240,
          }}>
          {message}
        </Text>
      ) : null}
      {children ? <View style={{marginTop: 6, width: '100%'}}>{children}</View> : null}
    </View>
  );
}

export function ErrorView({
  message,
  onRetry,
  onBack,
  backLabel = '返回',
}: {
  message: string;
  onRetry?: () => void;
  onBack?: () => void;
  backLabel?: string;
}) {
  const {tokens: t} = useAppTheme();
  return (
    <View style={styles.centerState}>
      <View
        style={[
          styles.stateHalo,
          {backgroundColor: t.dangerSoft, borderColor: t.danger},
        ]}>
        <Icon name="alert" size={30} color={t.danger} />
      </View>
      <Text style={{color: t.text, fontSize: 15.5, fontWeight: '700'}}>{message}</Text>
      <View style={{flexDirection: 'row', gap: 10, marginTop: 6}}>
        {onRetry ? <Button title="重试" onPress={onRetry} /> : null}
        {onBack ? (
          <Button title={backLabel} variant="ghost" onPress={onBack} />
        ) : null}
      </View>
    </View>
  );
}

export function LoadingView({text}: {text?: string}) {
  const {tokens: t} = useAppTheme();
  return (
    <View style={styles.centerState}>
      <ActivityIndicator color={t.primary} />
      {text ? (
        <Text style={{color: t.textSecondary, fontSize: 12}}>{text}</Text>
      ) : null}
    </View>
  );
}

export function ProgressBar({
  ratio,
  color,
  track,
}: {
  ratio: number;
  color?: string;
  track?: string;
}) {
  const {tokens: t} = useAppTheme();
  const safe = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  return (
    <View
      style={{
        height: 4,
        borderRadius: 2,
        backgroundColor: track ?? t.surfaceAlt,
        overflow: 'hidden',
      }}>
      <View
        style={{
          width: `${safe * 100}%`,
          height: '100%',
          backgroundColor: color ?? t.primary,
        }}
      />
    </View>
  );
}

interface SeekSliderProps {
  value: number;
  buffered?: number;
  onSlidingComplete: (ratio: number) => void;
  fill?: string;
  track?: string;
  bufferedColor?: string;
  style?: StyleProp<ViewStyle>;
}

/** Touch-friendly progress slider built on PanResponder (no native dependency). */
export function SeekSlider({
  value,
  buffered = 0,
  onSlidingComplete,
  fill = '#4F8DFF',
  track = 'rgba(255,255,255,0.2)',
  bufferedColor = 'rgba(255,255,255,0.28)',
  style,
}: SeekSliderProps) {
  const [drag, setDrag] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const containerRef = useRef<React.ComponentRef<typeof View>>(null);
  const leftRef = useRef(0);
  const widthRef = useRef(0);
  const completeRef = useRef(onSlidingComplete);
  completeRef.current = onSlidingComplete;

  const measure = useCallback(() => {
    containerRef.current?.measureInWindow((x, _y, w) => {
      leftRef.current = x;
      widthRef.current = w;
      if (w > 0) {
        setWidth(w);
      }
    });
  }, []);

  const ratioAt = (pageX: number): number => {
    const w = widthRef.current;
    if (w <= 0) {
      return 0;
    }
    return Math.max(0, Math.min(1, (pageX - leftRef.current) / w));
  };

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: event => {
        measure();
        setDrag(ratioAt(event.nativeEvent.pageX));
      },
      onPanResponderMove: event => {
        setDrag(ratioAt(event.nativeEvent.pageX));
      },
      onPanResponderRelease: event => {
        const ratio = ratioAt(event.nativeEvent.pageX);
        setDrag(null);
        completeRef.current(ratio);
      },
      onPanResponderTerminate: () => setDrag(null),
      onPanResponderTerminationRequest: () => false,
    }),
  ).current;

  const clampedBuffer = Math.max(0, Math.min(1, buffered));
  const shown = drag ?? Math.max(0, Math.min(1, value));
  return (
    <View
      ref={containerRef}
      onLayout={measure}
      style={[styles.slider, style]}
      {...responder.panHandlers}>
      <View style={[styles.sliderTrack, {backgroundColor: track}]}>
        <View
          style={[
            styles.sliderFill,
            {width: `${clampedBuffer * 100}%`, backgroundColor: bufferedColor},
          ]}
        />
        <View
          style={[
            styles.sliderFill,
            {width: `${shown * 100}%`, backgroundColor: fill},
          ]}
        />
      </View>
      {width > 0 ? (
        <View
          pointerEvents="none"
          style={[
            styles.sliderThumb,
            {left: `${shown * 100}%`, backgroundColor: fill === '#FFF' ? fill : '#FFFFFF'},
          ]}
        />
      ) : null}
    </View>
  );
}

export function FormBlock({
  label,
  right,
  children,
}: {
  label: string;
  right?: string;
  children: React.ReactNode;
}) {
  const {tokens: t} = useAppTheme();
  return (
    <View style={{gap: 7, paddingHorizontal: 12, paddingVertical: 10}}>
      <View style={styles.inputLabelRow}>
        <Text style={{color: t.text, fontSize: 12.5, fontWeight: '600'}}>
          {label}
        </Text>
        {right ? (
          <Text style={{color: t.textMuted, fontSize: 10.5}}>{right}</Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

export function useCardStyle(): ViewStyle {
  const {tokens: t} = useAppTheme();
  return {
    backgroundColor: t.surface,
    borderColor: t.border,
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  };
}

export function useTokens(): ThemeTokens {
  return useAppTheme().tokens;
}

const styles = StyleSheet.create({
  button: {
    minHeight: 46,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonSmall: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  inputLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 5,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  segmented: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    padding: 3,
    gap: 2,
  },
  segmentedItem: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 9,
    alignItems: 'center',
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    paddingHorizontal: 24,
    paddingVertical: 20,
  },
  stateHalo: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  slider: {
    height: 40,
    justifyContent: 'center',
  },
  sliderTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  sliderFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 2,
  },
  sliderThumb: {
    position: 'absolute',
    width: 12,
    height: 12,
    borderRadius: 6,
    marginLeft: -6,
    top: 14,
    elevation: 2,
  },
});
