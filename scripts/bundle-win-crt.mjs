import fs from 'fs';
import path from 'path';

const targetDlls = [
  'vcruntime140.dll',
  'vcruntime140_1.dll',
  'msvcp140.dll',
  'msvcp140_1.dll',
  'msvcp140_2.dll',
  'concrt140.dll',
];

const outDir = path.resolve('build/win-crt');
fs.mkdirSync(outDir, { recursive: true });

if (process.platform !== 'win32') {
  console.log('ℹ️ Non-Windows host: skipping Windows VC++ CRT DLL bundling.');
  process.exit(0);
}

console.log('🔧 Windows用 VC++ ランタイム DLL を収集・同梱しています...');

function collectCandidateDirs() {
  const dirs = [];
  const vsRoots = [
    'C:\\Program Files\\Microsoft Visual Studio',
    'C:\\Program Files (x86)\\Microsoft Visual Studio',
  ];
  for (const root of vsRoots) {
    if (!fs.existsSync(root)) continue;
    for (const year of fs.readdirSync(root)) {
      const yearDir = path.join(root, year);
      if (!fs.statSync(yearDir).isDirectory()) continue;
      for (const edition of fs.readdirSync(yearDir)) {
        const redistBase = path.join(yearDir, edition, 'VC', 'Redist', 'MSVC');
        if (!fs.existsSync(redistBase)) continue;
        const vers = fs.readdirSync(redistBase).sort().reverse();
        for (const v of vers) {
          const x64Base = path.join(redistBase, v, 'x64');
          if (!fs.existsSync(x64Base)) continue;
          for (const sub of fs.readdirSync(x64Base)) {
            if (/^Microsoft\.VC14\d\.CRT$/i.test(sub)) {
              dirs.push(path.join(x64Base, sub));
            }
          }
        }
      }
    }
  }
  const sys32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  dirs.push(sys32);
  return dirs;
}

const candidateDirs = collectCandidateDirs();
const bundledFiles = [];

for (const dll of targetDlls) {
  let foundSrc = null;
  for (const dir of candidateDirs) {
    const p = path.join(dir, dll);
    if (fs.existsSync(p)) {
      foundSrc = p;
      break;
    }
  }
  if (foundSrc) {
    const dst = path.join(outDir, dll);
    fs.copyFileSync(foundSrc, dst);
    bundledFiles.push({ dll, src: foundSrc, dst });
    console.log(`  ✅ 同梱: ${dll} <- ${foundSrc}`);
  } else {
    console.log(`  ⚠️ 未検出（スキップ）: ${dll}`);
  }
}

// 必須DLLのチェック
const bundledNames = new Set(bundledFiles.map((f) => f.dll.toLowerCase()));
for (const reqDll of ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll']) {
  if (!bundledNames.has(reqDll)) {
    console.error(`❌ 必須DLLが見つかりません: ${reqDll}`);
    process.exit(1);
  }
}

// onnxruntime-node の win32/x64 フォルダにも直接コピー（.node の真横へ配置して LoadLibrary を100%解決）
function findWin32X64Dirs(baseDir, results = []) {
  if (!fs.existsSync(baseDir)) return results;
  for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    const full = path.join(baseDir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.toLowerCase() === 'x64' && path.basename(baseDir).toLowerCase() === 'win32') {
        results.push(full);
      } else {
        findWin32X64Dirs(full, results);
      }
    }
  }
  return results;
}

const ortBinBase = path.resolve('node_modules/onnxruntime-node/bin');
const ortTargets = findWin32X64Dirs(ortBinBase);
for (const ortDir of ortTargets) {
  for (const f of bundledFiles) {
    const dst = path.join(ortDir, f.dll);
    fs.copyFileSync(f.dst, dst);
  }
  console.log(`  ✅ onnxruntime-node フォルダへも配置: ${ortDir}`);
}

console.log(`🎉 Windows VC++ ランタイム DLL 同梱完了（${bundledFiles.length}ファイル）`);
