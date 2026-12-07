// Keep the pixel algorithm aligned with SEEFIX API image-quality.js and Web Admin.
export const QUALITY_VERSION = 'quality-v1';
export const MAX_IMAGE_PIXELS = 32_000_000;
export interface ImageQuality { version: string; status: 'PASS' | 'REVIEW'; brightness: number; sharpness: number; reasons: string[]; }
export function measureQuality(rgb: Uint8ClampedArray, width: number, height: number, channels = 4): ImageQuality {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 3 || height < 3 || rgb.length !== width * height * channels || ![3, 4].includes(channels)) throw Error('Invalid decoded pixels');
  const gray = new Float64Array(width * height); let brightness = 0;
  for (let i = 0; i < gray.length; i++) {
    const k = i * channels, a = channels === 4 ? rgb[k + 3] / 255 : 1;
    const v = (0.299 * rgb[k] + 0.587 * rgb[k + 1] + 0.114 * rgb[k + 2]) * a; gray[i] = v; brightness += v;
  }
  brightness /= gray.length; let sum = 0, squares = 0, n = 0;
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x, v = gray[i - 1] + gray[i + 1] + gray[i - width] + gray[i + width] - 4 * gray[i]; sum += v; squares += v * v; n++;
  }
  const sharpness = Math.max(0, squares / n - (sum / n) ** 2), reasons: string[] = [];
  if (brightness < 60) reasons.push('TOO_DARK');
  if (sharpness < 60) reasons.push('TOO_BLURRY');
  return { version: QUALITY_VERSION, status: reasons.length ? 'REVIEW' : 'PASS', brightness, sharpness, reasons };
}
/** Decode the original without rewriting it; no network or external detector call. */
export async function inspectImageQuality(blob: Blob, signal?: AbortSignal): Promise<ImageQuality> {
  if (!blob.size || blob.size > 10 * 1024 * 1024 || !['image/jpeg','image/png','image/webp'].includes(blob.type)) throw Error('Unsupported photo');
  signal?.throwIfAborted();
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => { image.onload = null; image.onerror = null; signal?.removeEventListener('abort', abort); };
      const abort = () => { cleanup(); image.src = ''; reject(new DOMException('Cancelled','AbortError')); };
      if (signal?.aborted) { abort(); return; }
      image.onload = () => { cleanup(); resolve(); };
      image.onerror = () => { cleanup(); reject(Error('Image decode failed')); };
      signal?.addEventListener('abort', abort, { once: true });
      image.src = url;
    });
    signal?.throwIfAborted();
    const w = image.naturalWidth, h = image.naturalHeight;
    if (w < 3 || h < 3 || w * h > MAX_IMAGE_PIXELS) throw Error('Image dimensions invalid');
    const scale = Math.min(1, 640 / Math.max(w,h));
    const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(w*scale)); canvas.height = Math.max(1, Math.round(h*scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw Error('Image decoding unavailable');
    try {
      ctx.fillStyle = '#000000'; ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low';
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      return measureQuality(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height);
    } finally { canvas.width = 0; canvas.height = 0; }
  } finally { URL.revokeObjectURL(url); }
}
export function qualityMessage(result: ImageQuality): string {
  return result.reasons.includes('TOO_DARK') && result.reasons.includes('TOO_BLURRY') ? 'Photo is too dark and blurry. Retake it or request human review.' :
    result.reasons.includes('TOO_DARK') ? 'Photo is too dark. Retake it or request human review.' : 'Photo lacks visible detail. Retake it or request human review.';
}
