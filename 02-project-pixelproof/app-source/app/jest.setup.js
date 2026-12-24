// expo-crypto is native; in Jest back it with Node's crypto (same algorithms).
jest.mock('expo-crypto', () => {
  const nodeCrypto = require('crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    getRandomValues: (a) => {
      nodeCrypto.randomFillSync(a);
      return a;
    },
    // Real getRandomBytes uses Math.random in __DEV__ on bridgeless RN; the app must not call it.
    getRandomBytes: () => {
      throw new Error('use getRandomValues (getRandomBytes is Math.random in dev builds)');
    },
    digest: async (_alg, data) => {
      const buf = nodeCrypto.createHash('sha256').update(Buffer.from(data.buffer, data.byteOffset, data.byteLength)).digest();
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    },
  };
});
