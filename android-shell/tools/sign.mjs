// Signs an APK with v1 + v2 + v3 (apk_sign_ts, which also zip-aligns): node sign.mjs <in.apk> <out.apk> <key.pem> <cert.pem>
import { readFileSync, writeFileSync } from 'node:fs';
import { ApkSigner, SigningKey } from 'apk_sign_ts';
const [inp, out, key, cert] = process.argv.slice(2);
const signer = new ApkSigner({ signingKey: SigningKey.fromPEM(readFileSync(key, 'utf8'), readFileSync(cert, 'utf8')), digestAlgorithm: 'SHA-256' });
const { signedApk } = await signer.sign(new Uint8Array(readFileSync(inp)));
writeFileSync(out, signedApk);
console.log('signed', out, signedApk.length);
