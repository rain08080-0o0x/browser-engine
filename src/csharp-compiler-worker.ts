import { createCSharpCompiler } from './csharp-compiler';

let compiler: Awaited<ReturnType<typeof createCSharpCompiler>> | undefined;
self.onmessage = async ({ data }: MessageEvent<{ source: string; baseUrl: string }>) => {
  try {
    compiler ??= await createCSharpCompiler(new URL('csharp/tree-sitter-c_sharp.wasm', data.baseUrl).href,
      new URL('csharp/web-tree-sitter.wasm', data.baseUrl).href);
    self.postMessage({ result: compiler(data.source) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
