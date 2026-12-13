export const MAX_RAW_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Invalid image file.'));
    img.src = src;
  });
}

/**
 * Validates file size (<= 5 MB), preserves small WebP/AVIF files as-is,
 * and converts/resizes other images to compact WebP data URLs.
 */
export async function processImageToDataUrl(
  file: File,
  options?: { maxDim?: number; quality?: number },
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image file.');
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error('Image must be 5 MB or smaller.');
  }

  const isModernFormat = file.type === 'image/webp' || file.type === 'image/avif';
  if (isModernFormat && file.size <= 350 * 1024) {
    return readFileAsDataUrl(file);
  }

  const rawUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawUrl);
  const maxDim = options?.maxDim ?? 900;
  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawUrl;
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const webp = canvas.toDataURL('image/webp', options?.quality ?? 0.82);
  return webp.startsWith('data:image/webp') ? webp : rawUrl;
}

/**
 * Renders a square/circular-cropped avatar to a compact 256x256 WebP data URL.
 */
export async function renderCroppedAvatarWebp(
  imgSrc: string,
  zoom: number,
  offsetX: number,
  offsetY: number,
  size = 256,
): Promise<string> {
  const img = await loadImage(imgSrc);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return imgSrc;

  const baseScale = Math.max(size / img.width, size / img.height);
  const drawW = img.width * baseScale * zoom;
  const drawH = img.height * baseScale * zoom;
  const x = (size - drawW) / 2 + offsetX;
  const y = (size - drawH) / 2 + offsetY;

  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(img, x, y, drawW, drawH);

  return canvas.toDataURL('image/webp', 0.86);
}
