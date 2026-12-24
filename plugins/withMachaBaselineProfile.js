const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { withDangerousMod } = require('expo/config-plugins');

/**
 * Ships a baseline profile, so ART compiles the classes and methods the launch
 * and the lists run ahead of time rather than interpreting them.
 *
 * A sideloaded APK installs with no compiled code; React Native's mounting
 * and drawing then run interpreted, which made the first frame on the A85
 * take 260-280 ms against about 97 ms compiled. profileinstaller is already
 * in the build (androidx brings it, with profiles for androidx alone); AGP
 * merges `app/src/main/baseline-prof.txt` into the APK's
 * `assets/dexopt/baseline.prof`, which profileinstaller hands to ART on the
 * first launch and ART compiles at its next background dexopt.
 *
 * `plugins/baseline-prof.txt.gz` is the A85's own JIT profile after a launch
 * and a pass through the lists and music, converted to rules (gzipped: the
 * text is 9 MB, most of it Compose, which Expo's UI module starts at launch).
 * See TODO/ACTIVE.md for how to refresh it.
 */
module.exports = function withMachaBaselineProfile(config) {
  return withDangerousMod(config, [
    'android',
    async (innerConfig) => {
      const source = path.join(innerConfig.modRequest.projectRoot, 'plugins', 'baseline-prof.txt.gz');
      const targetDir = path.join(innerConfig.modRequest.platformProjectRoot, 'app', 'src', 'main');
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(path.join(targetDir, 'baseline-prof.txt'), zlib.gunzipSync(fs.readFileSync(source)));
      return innerConfig;
    },
  ]);
};
