import { copyFile, cp, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const [target, playerAssets] = process.argv.slice(2);
const clang = 'node_modules/@live-codes/clang-wasm';
const llvm = 'node_modules/@wasm-idle/llvm-core';
const csharp = join(target, 'csharp');
await mkdir(csharp, { recursive: true });
await cp(join(clang, 'assets/bin'), join(target, 'bin'), { recursive: true });
await Promise.all([
  copyFile(join(clang, 'assets/runtime-manifest.v1.json'), join(target, 'runtime-manifest.v1.json')),
  copyFile(join(clang, 'LICENSE'), join(target, 'LICENSE')),
  copyFile(join(clang, 'THIRD-PARTY-NOTICES.md'), join(target, 'THIRD-PARTY-NOTICES.md')),
  copyFile('node_modules/web-tree-sitter/web-tree-sitter.wasm', join(csharp, 'web-tree-sitter.wasm')),
  copyFile('node_modules/web-tree-sitter/LICENSE', join(csharp, 'LICENSE.tree-sitter.txt')),
  copyFile('scripts/LICENSE.tree-sitter-c-sharp.txt', join(csharp, 'LICENSE.tree-sitter-c-sharp.txt')),
  copyFile('node_modules/@repomix/tree-sitter-wasms/out/tree-sitter-c_sharp.wasm', join(csharp, 'tree-sitter-c_sharp.wasm')),
  ...['LICENSE.emscripten.txt', 'LICENSE.llvm.txt'].map(name => copyFile(join(llvm, name), join(target, name))),
]);
if (playerAssets) {
  await Promise.all([
    copyFile('node_modules/@bjorn3/browser_wasi_shim/LICENSE-MIT', join(playerAssets, 'LICENSE.browser-wasi-shim.txt')),
    ...['LICENSE.emscripten.txt', 'LICENSE.llvm.txt'].map(name => copyFile(join(llvm, name), join(playerAssets, name))),
  ]);
}
