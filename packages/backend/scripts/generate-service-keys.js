import { generateKeyPairSync } from 'node:crypto';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
console.log(`private: ${privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')}`);
console.log(`public:  ${publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}`);
