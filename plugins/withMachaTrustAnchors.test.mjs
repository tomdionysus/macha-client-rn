import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const plugin = createRequire(import.meta.url)('./withMachaTrustAnchors.js');

describe('the Android trust-anchor plugin', () => {
  const config = plugin.NETWORK_SECURITY_CONFIG;

  // Nodes serve a chain ending at ISRG Root X2, absent from Android 12's store.
  it('trusts the system roots and the bundled X2 root', () => {
    expect(config).toContain('<certificates src="system" />');
    expect(config).toContain('<certificates src="@raw/isrg_root_x2" />');
  });

  // A network security config overrides usesCleartextTraffic: without this,
  // a plain HTTP node on a home network stops working.
  it('still permits cleartext', () => {
    expect(config).toMatch(/<base-config cleartextTrafficPermitted="true">/);
  });

  it('bundles ISRG Root X2 itself, with an ECDSA key', () => {
    const certificate = new X509Certificate(readFileSync(plugin.CERTIFICATE));
    expect(certificate.subject).toContain('CN=ISRG Root X2');
    expect(certificate.fingerprint256).toBe(
      '69:72:9B:8E:15:A8:6E:FC:17:7A:57:AF:B7:17:1D:FC:64:AD:D2:8C:2F:CA:8C:F1:50:7E:34:45:3C:CB:14:70',
    );
    expect(certificate.publicKey.asymmetricKeyType).toBe('ec');
  });
});
