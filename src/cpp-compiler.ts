import { CLANG_DRIVER_DEFAULT_ARGS, compilerDiagnostics, createToolchain } from '@live-codes/clang-wasm/toolchain';

const events = new Set(['onStart', 'onSpawn', 'onUpdate', 'onTriggerEnter', 'onAction', 'onDestroy', 'onAnimationEnd', 'onQueryResult', 'onSaveResult']);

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
      const { resourceDir, compilerRuntimeLibDir } = runtime.compilerConfig;
      await runtime.run(await runtime.getModule(runtime.assetUrls.clang), true,
        'clang', '-cc1', '-triple', 'wasm32-wasi', '-emit-obj', '-std=c++20',
        ...CLANG_DRIVER_DEFAULT_ARGS, '-fno-rtti', '-ferror-limit', '8', '-Oz', '-I', '.',
        '-internal-isystem', '/include/c++/v1', '-internal-isystem', resourceDir + '/include',
        '-internal-isystem', '/include/wasm32-wasi', '-internal-isystem', '/include',
        '-include', 'browser_engine.hpp', '-o', object, source);
      await runtime.run(await runtime.getModule(runtime.assetUrls.lld), true,
        'wasm-ld', '--no-entry', '--import-memory', '--initial-memory=131072',
        '--max-memory=4194304', '--export=__wasm_call_ctors', '--strip-all', '-o', output, object,
        '-Llib/wasm32-wasi', `-L${compilerRuntimeLibDir}`, '-lc++', '-lc++abi', '-lc', '-lm', '-lclang_rt.builtins-wasm32');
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
