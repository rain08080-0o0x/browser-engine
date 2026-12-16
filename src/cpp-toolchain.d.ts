declare module '@live-codes/clang-wasm/toolchain' {
  export const CLANG_DRIVER_DEFAULT_ARGS: readonly string[];
  export function compilerDiagnostics(raw: string): string[];
  export function createToolchain(options: { baseUrl?: string }): Promise<{
    runtime: {
      assetUrls: { clang: string; lld: string };
      compilerConfig: { resourceDir: string; compilerRuntimeLibDir: string };
      getModule(url: string): Promise<WebAssembly.Module>;
      run(module: WebAssembly.Module, output: boolean, ...args: string[]): Promise<unknown>;
      memfs: { getFileContents(path: string): Uint8Array };
    };
    addFile(path: string, source: string): void;
    captureCompilerOutput(work: () => Promise<void>): Promise<{ raw: string; error: Error | null }>;
  }>;
}
