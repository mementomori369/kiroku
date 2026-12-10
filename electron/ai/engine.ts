import { nativeImage } from 'electron';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn, ChildProcess } from 'child_process';
import { getEngineStatus } from './downloader';

export interface RestoreRequest {
  imageDataBase64: string;
  scale: 2 | 4;
  model?: 'realesrgan-x4plus' | 'realesrgan-x4plus-anime';
}

export interface RestoreProgress {
  percent: number;
  stage: string;
}

let activeProcess: ChildProcess | null = null;
let wasCancelled = false;

export function cancelCurrentRestore(): boolean {
  if (activeProcess) {
    wasCancelled = true;
    activeProcess.kill('SIGTERM');
    activeProcess = null;
    return true;
  }
  return false;
}

export async function runRealEsrgan(
  req: RestoreRequest,
  onProgress: (progress: RestoreProgress) => void
): Promise<{ outputPath: string }> {
  const status = getEngineStatus();
  if (!status.installed || !status.binaryPath || !status.modelsDir) {
    throw new Error('AIエンジンが未インストールです。初期セットアップを実行してください。');
  }

  const workDir = path.join(os.tmpdir(), 'kiroku-work');
  fs.mkdirSync(workDir, { recursive: true });

  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const inputPath = path.join(workDir, `in_${stamp}.png`);
  const rawOutputPath = path.join(workDir, `out4x_${stamp}.png`);
  const finalOutputPath = path.join(workDir, `out_${stamp}.png`);

  const base64Clean = req.imageDataBase64.replace(/^data:image\/\w+;base64,/, '');
  fs.writeFileSync(inputPath, Buffer.from(base64Clean, 'base64'));

  const modelName = req.model ?? 'realesrgan-x4plus';
  wasCancelled = false;

  onProgress({ percent: 5, stage: 'AIモデルを起動中...' });

  await new Promise<void>((resolve, reject) => {
    const args = [
      '-i',
      inputPath,
      '-o',
      rawOutputPath,
      '-n',
      modelName,
      '-s',
      '4',
      '-m',
      status.modelsDir!,
      '-f',
      'png',
    ];

    const child = spawn(status.binaryPath!, args, {
      cwd: path.dirname(status.binaryPath!),
    });
    activeProcess = child;

    let stderrLog = '';

    const parseOutput = (chunk: Buffer) => {
      const text = chunk.toString();
      stderrLog += text;
      const matches = text.match(/(\d+(?:\.\d+)?)%/g);
      if (matches && matches.length > 0) {
        const latest = parseFloat(matches[matches.length - 1]);
        if (!Number.isNaN(latest)) {
          const mapped = Math.min(92, Math.max(5, Math.round(5 + latest * 0.87)));
          onProgress({ percent: mapped, stage: 'AI高画質化を処理中...' });
        }
      }
    };

    child.stderr.on('data', parseOutput);
    child.stdout.on('data', parseOutput);

    child.on('error', (err) => {
      activeProcess = null;
      reject(err);
    });

    child.on('close', (code) => {
      activeProcess = null;
      if (wasCancelled) {
        reject(new Error('CANCELLED'));
        return;
      }
      if (code !== 0 || !fs.existsSync(rawOutputPath)) {
        reject(new Error(`AI処理に失敗しました (code: ${code})\n${stderrLog.slice(-300)}`));
        return;
      }
      resolve();
    });
  });

  if (fs.existsSync(inputPath)) {
    fs.unlinkSync(inputPath);
  }

  if (req.scale === 2) {
    onProgress({ percent: 95, stage: '2倍サイズへ最適化中...' });
    const img = nativeImage.createFromPath(rawOutputPath);
    const { width, height } = img.getSize();
    const resized = img.resize({
      width: Math.max(1, Math.round(width / 2)),
      height: Math.max(1, Math.round(height / 2)),
      quality: 'best',
    });
    fs.writeFileSync(finalOutputPath, resized.toPNG());
    if (fs.existsSync(rawOutputPath)) {
      fs.unlinkSync(rawOutputPath);
    }
  } else {
    fs.renameSync(rawOutputPath, finalOutputPath);
  }

  onProgress({ percent: 100, stage: '完了' });
  return { outputPath: finalOutputPath };
}
