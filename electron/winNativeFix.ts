import fs from 'fs';
import path from 'path';
import Module from 'module';

function collectWinNativeDirs(): string[] {
  const dirs: string[] = [];
  const addIfExists = (p: string) => {
    try {
      if (p && fs.existsSync(p) && !dirs.includes(p)) {
        dirs.push(p);
      }
    } catch {
      // ignore
    }
  };

  // 1. Kiroku.exe のあるルートフォルダ（同梱した vcruntime140*.dll / msvcp140.dll 等）
  addIfExists(path.dirname(process.execPath));

  // 2. resources / app.asar.unpacked 配下のネイティブフォルダ
  const resourcesPath = (process as any).resourcesPath || path.join(path.dirname(process.execPath), 'resources');
  const candidateBases = [
    path.join(resourcesPath, 'app.asar.unpacked', 'node_modules'),
    path.join(process.cwd(), 'node_modules'),
  ];

  for (const nm of candidateBases) {
    const ortBin = path.join(nm, 'onnxruntime-node', 'bin');
    if (fs.existsSync(ortBin)) {
      try {
        for (const napiDir of fs.readdirSync(ortBin)) {
          const winX64 = path.join(ortBin, napiDir, 'win32', 'x64');
          addIfExists(winX64);
        }
      } catch {
        // ignore
      }
    }
    addIfExists(path.join(nm, '@img', 'sharp-win32-x64', 'lib'));
    addIfExists(path.join(nm, '@img', 'sharp-libvips-win32-x64', 'lib'));
  }

  return dirs;
}

if (process.platform === 'win32') {
  const nativeDirs = collectWinNativeDirs();
  if (nativeDirs.length > 0) {
    const currentPath = process.env.PATH || process.env.Path || '';
    const merged = [...nativeDirs, currentPath].filter(Boolean).join(';');
    process.env.PATH = merged;
    process.env.Path = merged;
  }

  // 万が一特殊なWindows環境で onnxruntime-node のネイティブロードに失敗しても
  // アプリ起動自体が Uncaught Exception でクラッシュしないように保護する
  const modAny = Module as any;
  if (!modAny.__kirokuOrtGuardInstalled && typeof modAny._load === 'function') {
    modAny.__kirokuOrtGuardInstalled = true;
    const origLoad = modAny._load;
    modAny._load = function (request: string, parent: unknown, isMain: boolean) {
      if (request === 'onnxruntime-node') {
        try {
          return origLoad.apply(this, arguments);
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          console.error('[Kiroku] onnxruntime-node load fallback activated:', errMsg);
          return {
            __kirokuFallback: true,
            __loadError: errMsg,
            Tensor: class FallbackTensor {
              constructor() {
                throw new Error(
                  `AI推論エンジン(ONNX Runtime)を初期化できませんでした（${errMsg}）。Visual C++ ランタイムを更新するかアプリを再インストールしてください。`
                );
              }
            },
            InferenceSession: {
              create: async () => {
                throw new Error(
                  `AI推論エンジン(ONNX Runtime)を初期化できませんでした（${errMsg}）。Visual C++ ランタイムを更新するかアプリを再インストールしてください。`
                );
              },
            },
          };
        }
      }
      return origLoad.apply(this, arguments);
    };
  }
}
