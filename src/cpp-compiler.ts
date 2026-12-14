import { compilerDiagnostics, createToolchain } from '@live-codes/clang-wasm/toolchain';

const events = new Set(['onStart', 'onSpawn', 'onUpdate', 'onTriggerEnter', 'onAction', 'onDestroy']);

export async function createCppCompiler(header: string, baseUrl?: string) {
  const toolchain = await createToolchain({ baseUrl });
  toolchain.addFile('browser_engine.hpp', header);
  let buildNumber = 0;

  return async function compileCpp(code: string) {
    const { runtime, addFile, captureCompilerOutput } = toolchain;
    const dir = `build-${++buildNumber}`;
    const source = `${dir}/Script.cpp`;
    const object = `${dir}/Script.o`;
    const output = `${dir}/Script.wasm`;
    addFile(source, code);
    const { raw, error } = await captureCompilerOutput(async () => {
      await runtime.run(await runtime.getModule(runtime.assetUrls.clang), true,
        'clang', '-cc1', '-triple', 'wasm32-unknown-unknown', '-emit-obj', '-std=c++20',
        '-ffreestanding', '-fno-rtti', '-ferror-limit', '8', '-Oz', '-I', '.',
        '-internal-isystem', runtime.compilerConfig.resourceDir + '/include',
        '-include', 'browser_engine.hpp', '-o', object, source);
      await runtime.run(await runtime.getModule(runtime.assetUrls.lld), true,
        'wasm-ld', '--no-entry', '--import-memory', '--initial-memory=131072',
        '--max-memory=4194304', '--strip-all', '-o', output, object);
    });
    if (error) {
      const lines = compilerDiagnostics(raw).join('\n').replaceAll(dir + '/', '').trim();
      throw new Error(lines || String(error));
    }
    const bytes = Uint8Array.from(runtime.memfs.getFileContents(output));
    const module = await WebAssembly.compile(bytes);
    if (!WebAssembly.Module.exports(module).some(item => item.kind === 'function' && events.has(item.name))) {
      throw new Error('onStart() や onUpdate(double seconds) などの関数を定義してください。');
    }
    return bytes;
  };
}
