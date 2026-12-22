const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * Trusts ISRG Root X2 as well as the system roots. Cluster nodes serve an
 * all-ECDSA Let's Encrypt chain that ends at X2, which older Android versions
 * (12 among them) lack in their system store, so TLS to a node fails there.
 *
 * A network security config replaces `usesCleartextTraffic`, so it has to
 * permit cleartext itself: a node on a home network may be plain HTTP.
 */
const CERTIFICATE = path.join(__dirname, 'isrg_root_x2.crt');

const CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="true">
    <trust-anchors>
      <certificates src="system" />
      <certificates src="@raw/isrg_root_x2" />
    </trust-anchors>
  </base-config>
</network-security-config>
`;

module.exports = withMachaTrustAnchors;
module.exports.NETWORK_SECURITY_CONFIG = CONFIG;
module.exports.CERTIFICATE = CERTIFICATE;

function withMachaTrustAnchors(config) {
  const withFiles = withDangerousMod(config, [
    'android',
    (mod) => {
      const res = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/res');
      fs.mkdirSync(path.join(res, 'raw'), { recursive: true });
      fs.mkdirSync(path.join(res, 'xml'), { recursive: true });
      fs.copyFileSync(CERTIFICATE, path.join(res, 'raw/isrg_root_x2.pem'));
      fs.writeFileSync(path.join(res, 'xml/network_security_config.xml'), CONFIG);
      return mod;
    },
  ]);
  return withAndroidManifest(withFiles, (mod) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    application.$['android:networkSecurityConfig'] = '@xml/network_security_config';
    return mod;
  });
}
