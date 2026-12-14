import 'reflect-metadata';
import { X509CertificateGenerator } from '@peculiar/x509';
import { directoryOf } from './windows-zip.ts';

type Bytes = Uint8Array<ArrayBuffer>;
const rsa = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const algorithm = 0x0103;
const storageKey = 'browser-engine-android-signing-key-v1';

function join(...parts: Bytes[]): Bytes {
  const bytes = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

function u32(value: number): Bytes {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, true);
  return bytes;
}

function u64(value: number): Bytes {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, BigInt(value), true);
  return bytes;
}

function sized(value: Bytes): Bytes { return join(u32(value.length), value); }
async function sha(bytes: Bytes): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

async function loadSigningKey() {
  const stored = localStorage.getItem(storageKey);
  if (stored) {
    const data = JSON.parse(stored) as { privateKey: JsonWebKey; certificate: number[]; publicKey: number[] };
    const privateKey = await crypto.subtle.importKey('jwk', data.privateKey, rsa, false, ['sign']);
    return { privateKey, certificate: Uint8Array.from(data.certificate), publicKey: Uint8Array.from(data.publicKey) };
  }
  const keys = await crypto.subtle.generateKey(
    { ...rsa, modulusLength: 2048, publicExponent: Uint8Array.of(1, 0, 1) }, true, ['sign', 'verify'],
  );
  const certificate = await X509CertificateGenerator.createSelfSigned({
    serialNumber: '01' + crypto.randomUUID().replaceAll('-', ''),
    name: 'CN=Browser Engine Local Build',
    notBefore: new Date(Date.now() - 86_400_000),
    notAfter: new Date(Date.now() + 30 * 365 * 86_400_000),
    signingAlgorithm: rsa, keys,
  }, crypto);
  const publicKey = new Uint8Array(await crypto.subtle.exportKey('spki', keys.publicKey));
  const certificateBytes = new Uint8Array(certificate.rawData);
  localStorage.setItem(storageKey, JSON.stringify({
    privateKey: await crypto.subtle.exportKey('jwk', keys.privateKey),
    certificate: [...certificateBytes], publicKey: [...publicKey],
  }));
  return { privateKey: keys.privateKey, certificate: certificateBytes, publicKey };
}

// APK Signature Scheme v2 hashes separately chunked file data, directory and EOCD.
export async function signAndroidPackage(apk: Blob, signal: AbortSignal, progress?: (fraction: number) => void) {
  const directory = await directoryOf(apk);
  const contents = apk.slice(0, directory.start);
  const central = apk.slice(directory.start, directory.start + directory.size);
  const ending = new Uint8Array(await apk.slice(directory.start + directory.size).arrayBuffer());
  const hashes: Bytes[] = [];
  let processed = 0;
  const chunkSize = 1024 * 1024;
  for (const section of [contents, central, new Blob([ending])]) {
    for (let offset = 0; offset < section.size; offset += chunkSize) {
      signal.throwIfAborted();
      const bytes = new Uint8Array(await section.slice(offset, offset + chunkSize).arrayBuffer());
      hashes.push(await sha(join(Uint8Array.of(0xa5), u32(bytes.length), bytes)));
      processed += bytes.length;
      progress?.(processed / apk.size);
    }
  }
  const digest = await sha(join(Uint8Array.of(0x5a), u32(hashes.length), ...hashes));
  const { privateKey, publicKey, certificate } = await loadSigningKey();
  const signedData = join(
    sized(sized(join(u32(algorithm), sized(digest)))),
    sized(sized(certificate)),
    sized(new Uint8Array()),
  );
  const signature = new Uint8Array(await crypto.subtle.sign(rsa.name, privateKey, signedData));
  const signer = join(
    sized(signedData),
    sized(sized(join(u32(algorithm), sized(signature)))),
    sized(publicKey),
  );
  const value = sized(sized(signer));
  const entry = join(u64(value.length + 4), u32(0x7109871a), value);
  const size = u64(entry.length + 24);
  const block = join(size, entry, size, new TextEncoder().encode('APK Sig Block 42'));
  new DataView(ending.buffer).setUint32(16, directory.start + block.length, true);
  signal.throwIfAborted();
  return new Blob([contents, block, central, ending], { type: 'application/vnd.android.package-archive' });
}
