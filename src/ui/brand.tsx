import React from 'react';
import Svg, {Defs, LinearGradient, Path, Rect, Stop} from 'react-native-svg';

/** Header brand wordmark; matches the 0.1.0 launcher icon (gradient + white XMV). */
export function XmvBadge({compact = false}: {compact?: boolean}) {
  return (
    <Svg
      width={compact ? 50 : 64}
      height={compact ? 28 : 36}
      viewBox="0 0 64 36"
      accessible
      accessibilityRole="image"
      accessibilityLabel="XMV">
      <Defs>
        <LinearGradient
          id="xmvBadgeGradient"
          x1="0"
          y1="0"
          x2="64"
          y2="36"
          gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#4F8DFF" />
          <Stop offset="1" stopColor="#9B7BFF" />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="64" height="36" rx="12" fill="url(#xmvBadgeGradient)" />
      <Path
        d="M10.9 11.68 L20.8 24.32 M20.8 11.68 L10.9 24.32 M25.83 24.32 L25.83 11.68 L31.85 20.44 L37.87 11.68 L37.87 24.32 M42.9 11.68 L48 24.32 L53.1 11.68"
        stroke="#FFFFFF"
        strokeWidth={2.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}
