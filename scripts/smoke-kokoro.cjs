// Verificação manual: o Kokoro (kokoro-js + onnxruntime-node) roda no processo main do Electron?
// Uso: ELECTRON_DISABLE_SECURITY_WARNINGS=1 npx electron scripts/smoke-kokoro.cjs [pasta-de-cache]
const { app } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

app.whenReady().then(async () => {
  const cache = process.argv[2] || path.join(app.getPath('temp'), 'ingles-kokoro-cache');
  const t0 = Date.now();
  const t = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
  try {
    const { env } = await import('@huggingface/transformers');
    env.cacheDir = cache;
    const { KokoroTTS } = await import('kokoro-js');
    let ultimo = -1;
    const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
      dtype: 'q8',
      device: 'cpu',
      progress_callback: (p) => {
        if (p.status === 'progress' && Math.floor(p.progress / 20) !== ultimo) {
          ultimo = Math.floor(p.progress / 20);
          console.log(`[${t()}] baixando ${p.file}: ${Math.round(p.progress)}%`);
        }
      },
    });
    console.log(`[${t()}] modelo carregado`);
    const audio = await tts.generate('Hello there, nice to meet you!', { voice: 'af_heart', speed: 1 });
    console.log(`[${t()}] gerou ${audio.audio.length} amostras a ${audio.sampling_rate} Hz`);
    const wav = Buffer.from(audio.toWav());
    const saida = path.join(cache, 'smoke.wav');
    fs.writeFileSync(saida, wav);
    console.log(`[${t()}] OK: ${wav.length} bytes em ${saida}`);
    app.exit(0);
  } catch (e) {
    console.error('FALHOU:', e && e.stack ? e.stack : e);
    app.exit(1);
  }
});
