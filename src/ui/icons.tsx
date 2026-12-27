import React from 'react';
import Svg, {
  Circle,
  Path,
  Polygon,
  Rect,
  Text as SvgText,
} from 'react-native-svg';

export type IconName =
  | 'home'
  | 'folder'
  | 'server'
  | 'settings'
  | 'play'
  | 'pause'
  | 'back10'
  | 'fwd10'
  | 'arrowLeft'
  | 'chevronRight'
  | 'plus'
  | 'edit'
  | 'trash'
  | 'film'
  | 'book'
  | 'image'
  | 'file'
  | 'refresh'
  | 'alert'
  | 'check'
  | 'lock'
  | 'rotate'
  | 'pages'
  | 'scroll'
  | 'fit'
  | 'width'
  | 'eye'
  | 'x'
  | 'info';

interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
}

export function Icon({name, size = 24, color = '#FFFFFF'}: IconProps) {
  const sw = 1.8;
  const strokeProps = {
    stroke: color,
    strokeWidth: sw,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {name === 'home' ? (
        <>
          <Path
            {...strokeProps}
            d="M3 11.2 12 3.5l9 7.7M5.5 9.8V20h13V9.8M10 20v-5h4v5"
          />
        </>
      ) : null}
      {name === 'folder' ? (
        <Path
          {...strokeProps}
          d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6l2 2.2h7.4A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"
        />
      ) : null}
      {name === 'server' ? (
        <>
          <Rect {...strokeProps} x="3" y="4" width="18" height="7" rx="2" />
          <Rect {...strokeProps} x="3" y="13" width="18" height="7" rx="2" />
          <Path {...strokeProps} d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6" />
        </>
      ) : null}
      {name === 'settings' ? (
        <>
          <Path
            {...strokeProps}
            d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h7M15 18h5"
          />
          <Circle {...strokeProps} cx="15" cy="6" r="2" />
          <Circle {...strokeProps} cx="9" cy="12" r="2" />
          <Circle {...strokeProps} cx="13" cy="18" r="2" />
        </>
      ) : null}
      {name === 'play' ? (
        <Polygon points="8,5.2 8,18.8 19,12" fill={color} stroke="none" />
      ) : null}
      {name === 'pause' ? (
        <>
          <Rect x="6.5" y="5" width="4" height="14" rx="1.2" fill={color} />
          <Rect x="13.5" y="5" width="4" height="14" rx="1.2" fill={color} />
        </>
      ) : null}
      {name === 'back10' ? (
        <>
          <Path {...strokeProps} d="M11.5 5a7.5 7.5 0 1 1-7.2 5.5" />
          <Path {...strokeProps} d="M3.5 4.5v5h5" />
          <SvgText
            x="12"
            y="15"
            fontSize="6.5"
            fontWeight="700"
            fill={color}
            textAnchor="middle">
            10
          </SvgText>
        </>
      ) : null}
      {name === 'fwd10' ? (
        <>
          <Path {...strokeProps} d="M12.5 5a7.5 7.5 0 1 0 7.2 5.5" />
          <Path {...strokeProps} d="M20.5 4.5v5h-5" />
          <SvgText
            x="12"
            y="15"
            fontSize="6.5"
            fontWeight="700"
            fill={color}
            textAnchor="middle">
            10
          </SvgText>
        </>
      ) : null}
      {name === 'arrowLeft' ? (
        <Path {...strokeProps} d="M19 12H5M12 19l-7-7 7-7" />
      ) : null}
      {name === 'chevronRight' ? (
        <Path {...strokeProps} d="M9 6l6 6-6 6" />
      ) : null}
      {name === 'plus' ? (
        <Path {...strokeProps} d="M12 5v14M5 12h14" />
      ) : null}
      {name === 'edit' ? (
        <Path
          {...strokeProps}
          d="M4 20h4l10.5-10.5-4-4L4 16v4zM13 6.5l4 4"
        />
      ) : null}
      {name === 'trash' ? (
        <Path
          {...strokeProps}
          d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"
        />
      ) : null}
      {name === 'film' ? (
        <>
          <Rect {...strokeProps} x="3" y="5" width="18" height="14" rx="2" />
          <Path
            {...strokeProps}
            d="M7 5v14M17 5v14M3 10h4M3 15h4M17 10h4M17 15h4"
          />
        </>
      ) : null}
      {name === 'book' ? (
        <Path
          {...strokeProps}
          d="M12 6c-2-1.5-5-2-8-1v13c3-1 6-.5 8 1 2-1.5 5-2 8-1V5c-3-1-6-.5-8 1zM12 6v13"
        />
      ) : null}
      {name === 'image' ? (
        <>
          <Rect {...strokeProps} x="3" y="4" width="18" height="16" rx="2" />
          <Circle {...strokeProps} cx="8.5" cy="9" r="1.5" />
          <Path {...strokeProps} d="M4 17l5-5 4 4 3-3 4 4" />
        </>
      ) : null}
      {name === 'file' ? (
        <Path
          {...strokeProps}
          d="M6 2.5h8l4 4V21.5H6zM14 2.5v4h4M9.5 12h5M9.5 16h5"
        />
      ) : null}
      {name === 'refresh' ? (
        <Path
          {...strokeProps}
          d="M20 11a8 8 0 0 0-14.9-4M4 4v4h4M4 13a8 8 0 0 0 14.9 4M20 20v-4h-4"
        />
      ) : null}
      {name === 'alert' ? (
        <Path {...strokeProps} d="M12 3.5 22 20.5H2zM12 9.5V14M12 17.2h.01" />
      ) : null}
      {name === 'check' ? (
        <Path {...strokeProps} d="M4.5 12.5l5 5L19.5 7.5" />
      ) : null}
      {name === 'lock' ? (
        <>
          <Rect {...strokeProps} x="5" y="11" width="14" height="9.5" rx="2" />
          <Path {...strokeProps} d="M8 11V8a4 4 0 0 1 8 0v3M12 15v2" />
        </>
      ) : null}
      {name === 'rotate' ? (
        <>
          <Rect {...strokeProps} x="7.5" y="2.5" width="9" height="19" rx="2" />
          <Path
            {...strokeProps}
            d="M2 9a10 10 0 0 1 4-5.5M2 5v4h4M22 15a10 10 0 0 1-4 5.5M22 19v-4h-4"
          />
        </>
      ) : null}
      {name === 'pages' ? (
        <>
          <Rect {...strokeProps} x="3" y="5" width="7.5" height="14" rx="1.2" />
          <Rect
            {...strokeProps}
            x="13.5"
            y="5"
            width="7.5"
            height="14"
            rx="1.2"
          />
        </>
      ) : null}
      {name === 'scroll' ? (
        <>
          <Rect {...strokeProps} x="5" y="3" width="14" height="7.5" rx="1.2" />
          <Rect
            {...strokeProps}
            x="5"
            y="13.5"
            width="14"
            height="7.5"
            rx="1.2"
          />
        </>
      ) : null}
      {name === 'fit' ? (
        <Rect
          {...strokeProps}
          x="3"
          y="4"
          width="18"
          height="16"
          rx="2"
        />
      ) : null}
      {name === 'width' ? (
        <Path
          {...strokeProps}
          d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"
        />
      ) : null}
      {name === 'eye' ? (
        <>
          <Path
            {...strokeProps}
            d="M2.5 12s3.8-6.5 9.5-6.5S21.5 12 21.5 12s-3.8 6.5-9.5 6.5S2.5 12 2.5 12z"
          />
          <Circle {...strokeProps} cx="12" cy="12" r="2.6" />
        </>
      ) : null}
      {name === 'x' ? (
        <Path {...strokeProps} d="M6 6l12 12M18 6L6 18" />
      ) : null}
      {name === 'info' ? (
        <>
          <Circle {...strokeProps} cx="12" cy="12" r="9" />
          <Path {...strokeProps} d="M12 11v5M12 7.7h.01" />
        </>
      ) : null}
    </Svg>
  );
}
