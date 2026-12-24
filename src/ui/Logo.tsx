import { Image, View, type StyleProp, type ViewStyle } from 'react-native';

/**
 * The Macha mark, as PNGs rendered from `assets/brand/macha-logo.svg` at 260,
 * 520 and 780 px (`rsvg-convert -w <px>`; re-render them if the SVG changes).
 * Not drawn with react-native-svg: the mark's node cut-outs are an SVG mask,
 * which react-native-svg composites pixel by pixel on the UI thread. On the
 * A85 that made the first frame after launch take 155 ms.
 */
const LOGO = require('../../assets/images/macha-logo.png');

export function MachaLogo({ size = 40, opacity = 1, style }: { size?: number; opacity?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ width: size, height: size, opacity }, style]} pointerEvents="none">
      <Image source={LOGO} style={{ width: size, height: size }} resizeMode="contain" fadeDuration={0} />
    </View>
  );
}

/**
 * The subtle centred mark behind ordinary application screens. It is excluded
 * from playback, where anything drawn over the picture is a defect.
 */
export function Watermark() {
  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', top: '38%', left: 0, right: 0, alignItems: 'center' }}>
      <MachaLogo size={260} opacity={0.035} />
    </View>
  );
}
