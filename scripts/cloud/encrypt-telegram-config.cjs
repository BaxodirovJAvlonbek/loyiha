// Receives credentials only on stdin; emits only encrypted local artifacts.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const directory = path.resolve(__dirname, '../../.hotelos-demo/cloud-telegram');
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; if (input.length > 8192) process.exit(1); });
process.stdin.on('end', () => {
  try {
    const data = JSON.parse(input.replace(/^\uFEFF/, '')); input = '';
    if (!/^[1-9]\d{4,15}$/.test(data.botId) || !data.token?.startsWith(data.botId + ':') ||
        !/^[A-Za-z0-9_-]{32,256}$/.test(data.webhookSecret)) throw Error('Invalid private configuration');
    const aad = 'HotelOS-cloud-telegram:06fb16f3-46d8-4c87-9131-527b59253cb6:' + data.botId;
    const key = crypto.randomBytes(32), iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(aad));
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
    const publicKey = fs.readFileSync(path.join(directory, 'cloud-transfer-public.pem'));
    const wrapped = crypto.publicEncrypt({ key: publicKey, oaepHash: 'sha256' }, key);
    const envelope = { v: 1, alg: 'RSA-OAEP-SHA256+A256GCM', aad,
      wrappedKey: wrapped.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') };
    fs.writeFileSync(path.join(directory, 'cloud-secrets-envelope.json'), JSON.stringify(envelope), { mode: 0o600 });
    key.fill(0); data.token = data.webhookSecret = '';
    console.log('Encrypted DEMO configuration prepared. No cleartext credential file or output.');
  } catch {
    console.error('Private DEMO configuration encryption failed; sensitive details suppressed.'); process.exitCode = 1;
  }
});
