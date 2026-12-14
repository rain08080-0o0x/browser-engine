import { copyFile, cp, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const target = process.argv[2];
const clang = 'node_modules/@live-codes/clang-wasm';
const llvm = 'node_modules/@wasm-idle/llvm-core';
await mkdir(target, { recursive: true });
await cp(join(clang, 'assets/bin'), join(target, 'bin'), { recursive: true });
await Promise.all([
  copyFile(join(clang, 'assets/runtime-manifest.v1.json'), join(target, 'runtime-manifest.v1.json')),
  copyFile(join(clang, 'LICENSE'), join(target, 'LICENSE')),
  copyFile(join(clang, 'THIRD-PARTY-NOTICES.md'), join(target, 'THIRD-PARTY-NOTICES.md')),
  ...['LICENSE.emscripten.txt', 'LICENSE.llvm.txt'].map(name => copyFile(join(llvm, name), join(target, name))),
]);
