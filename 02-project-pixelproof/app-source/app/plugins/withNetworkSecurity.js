// Config plugin: Android network security config for the PixelProof VM.
// * base-config: no cleartext (except the dev client, which needs Metro over
//   HTTP), system trust anchors for every other host.
// * domain-config for the VM host/IP: trusts ONLY the bundled project CA
//   (res/raw/pixelproof_ca, copied from certs/pixelproof_ca.crt).
const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod, AndroidConfig } = require('expo/config-plugins');

function buildXml({ vmHost, allowCleartext }) {
  const isIp = /^[0-9.]+$/.test(vmHost) || vmHost.includes(':');
  return `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="${allowCleartext ? 'true' : 'false'}">
        <trust-anchors>
            <certificates src="system" />
        </trust-anchors>
    </base-config>
    <domain-config cleartextTrafficPermitted="false">
        <domain includeSubdomains="${isIp ? 'false' : 'true'}">${vmHost}</domain>
        <trust-anchors>
            <certificates src="@raw/pixelproof_ca" />
        </trust-anchors>
    </domain-config>
</network-security-config>
`;
}

function withNetworkSecurityFiles(config, props) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const projectRoot = cfg.modRequest.projectRoot;
      const resDir = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res');
      const caSrc = path.resolve(projectRoot, props.caFile);
      if (!fs.existsSync(caSrc)) {
        throw new Error(`withNetworkSecurity: CA certificate not found at ${caSrc}`);
      }
      fs.mkdirSync(path.join(resDir, 'raw'), { recursive: true });
      fs.mkdirSync(path.join(resDir, 'xml'), { recursive: true });
      fs.copyFileSync(caSrc, path.join(resDir, 'raw/pixelproof_ca.crt'));
      fs.writeFileSync(path.join(resDir, 'xml/network_security_config.xml'), buildXml(props));
      return cfg;
    },
  ]);
}

function withNetworkSecurityManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    app.$['android:networkSecurityConfig'] = '@xml/network_security_config';
    return cfg;
  });
}

module.exports = function withNetworkSecurity(config, props = {}) {
  const opts = {
    vmHost: props.vmHost || '192.168.43.10',
    caFile: props.caFile || './certs/pixelproof_ca.crt',
    allowCleartext: Boolean(props.allowCleartext),
  };
  if (!/^[A-Za-z0-9.:-]+$/.test(opts.vmHost)) {
    throw new Error(`withNetworkSecurity: invalid vmHost "${opts.vmHost}"`);
  }
  config = withNetworkSecurityFiles(config, opts);
  return withNetworkSecurityManifest(config);
};
module.exports.buildXml = buildXml;
