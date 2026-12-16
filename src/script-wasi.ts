import { ConsoleStdout, File, OpenFile, WASI } from '@bjorn3/browser_wasi_shim';

export const scriptWasiModule = 'wasi_snapshot_preview1';

export function createScriptWasi(memory: WebAssembly.Memory, log: (text: string) => void) {
  const decoder = new TextDecoder();
  const output = () => new ConsoleStdout(bytes => {
    const text = decoder.decode(bytes.subarray(0, 512)).trimEnd();
    if (text) log(text);
  });
  // Empty input and no preopened directories give standard streams without host file access.
  const wasi = new WASI([], [], [new OpenFile(new File([], { readonly: true })), output(), output()]);
  wasi.initialize({ exports: { memory } });
  return wasi.wasiImport;
}
