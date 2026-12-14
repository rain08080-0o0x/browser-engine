import { createCppCompiler } from './cpp-compiler';
import header from './browser_engine.hpp?raw';

let compiler: Awaited<ReturnType<typeof createCppCompiler>> | undefined;
self.onmessage = async ({ data }: MessageEvent<{ source: string; baseUrl: string }>) => {
  try {
    compiler ??= await createCppCompiler(header, data.baseUrl);
    self.postMessage({ bytes: await compiler(data.source) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
