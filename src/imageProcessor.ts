import sharp from 'sharp';

export interface NormalizedCoords {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function getCenterCrop(imageWidth: number, imageHeight: number): { x1: number; y1: number; x2: number; y2: number } {
  const cropWidth = Math.round(imageWidth * 0.8);
  const cropHeight = Math.round(imageHeight * 0.8);
  const left = Math.round((imageWidth - cropWidth) / 2);
  const top = Math.round(Math.max(0, (imageHeight - cropHeight) / 2 - (imageHeight * 0.1)));

  const toNorm = (value: number, max: number) => Math.round((value / max) * 1000);

  return {
    x1: toNorm(left, imageWidth),
    y1: toNorm(top, imageHeight),
    x2: toNorm(left + cropWidth, imageWidth),
    y2: toNorm(top + cropHeight, imageHeight)
  };
}

export function normalizeCoordinates(
  coords: { x1: number; y1: number; x2: number; y2: number },
  width: number,
  height: number): NormalizedCoords {
  return {
    left: Math.round((coords.x1 / 1000) * width),
    top: Math.round((coords.y1 / 1000) * height),
    width: Math.round(((coords.x2 - coords.x1) / 1000) * width),
    height: Math.round(((coords.y2 - coords.y1) / 1000) * height)
  };
}

function isValidCrop(normalized: NormalizedCoords, imageWidth: number, imageHeight: number): boolean {
  if (normalized.width <= 0 || normalized.height <= 0) {
    return false;
  }
  if (normalized.left < 0 || normalized.top < 0) {
    return false;
  }
  if (normalized.left + normalized.width > imageWidth) {
    return false;
  }
  if (normalized.top + normalized.height > imageHeight) {
    return false;
  }
  return true;
}

export async function cropImage(
  buffer: Buffer,
  coords: { x1: number; y1: number; x2: number; y2: number }): Promise<Buffer> {
  const metadata = await sharp(buffer).metadata();
  if (!metadata.width || !metadata.height) {
    throw new Error('Invalid image dimensions');
  }

  let normalized = normalizeCoordinates(coords, metadata.width, metadata.height);
  if (!isValidCrop(normalized, metadata.width, metadata.height)) {
    const fallbackCoords = getCenterCrop(metadata.width, metadata.height);
    normalized = normalizeCoordinates(fallbackCoords, metadata.width, metadata.height);
  }
  
  return sharp(buffer)
    .extract({
      left: normalized.left,
      top: normalized.top,
      width: normalized.width,
      height: normalized.height
    })
    .webp({ quality: 80 })
    .toBuffer();
}
