import sharp from 'sharp';

export interface NormalizedCoords {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CropImageOptions {
  domain?: string;
  padXNorm?: number;
  padYNorm?: number;
  minAreaRatio?: number;
}

const DEFAULT_PAD_X_NORM = 60;
const DEFAULT_PAD_Y_NORM = 60;
const DEFAULT_MIN_AREA_RATIO = 0.28;
const ZHIHU_MIN_AREA_RATIO = 0.35;

export function getCenterCrop(
  imageWidth: number,
  imageHeight: number
): {x1: number; y1: number; x2: number; y2: number} {
  const cropWidth = Math.round(imageWidth * 0.8);
  const cropHeight = Math.round(imageHeight * 0.8);
  const left = Math.round((imageWidth - cropWidth) / 2);
  const top = Math.round(Math.max(0, (imageHeight - cropHeight) / 2 - imageHeight * 0.1));

  const toNorm = (value: number, max: number) => Math.round((value / max) * 1000);

  return {
    x1: toNorm(left, imageWidth),
    y1: toNorm(top, imageHeight),
    x2: toNorm(left + cropWidth, imageWidth),
    y2: toNorm(top + cropHeight, imageHeight)
  };
}

function clampNorm(value: number): number {
  return Math.max(0, Math.min(1000, Math.round(value)));
}

export function expandCrop(
  coords: {x1: number; y1: number; x2: number; y2: number},
  padXNorm: number = DEFAULT_PAD_X_NORM,
  padYNorm: number = DEFAULT_PAD_Y_NORM
): {x1: number; y1: number; x2: number; y2: number} {
  const xMin = Math.min(coords.x1, coords.x2);
  const yMin = Math.min(coords.y1, coords.y2);
  const xMax = Math.max(coords.x1, coords.x2);
  const yMax = Math.max(coords.y1, coords.y2);

  return {
    x1: clampNorm(xMin - padXNorm),
    y1: clampNorm(yMin - padYNorm),
    x2: clampNorm(xMax + padXNorm),
    y2: clampNorm(yMax + padYNorm)
  };
}

export function normalizeCoordinates(
  coords: {x1: number; y1: number; x2: number; y2: number},
  width: number,
  height: number
): NormalizedCoords {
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

function getMinAreaRatio(domain?: string): number {
  if (!domain) {
    return DEFAULT_MIN_AREA_RATIO;
  }
  const normalized = domain.toLowerCase();
  if (normalized === 'zhihu.com' || normalized.endsWith('.zhihu.com')) {
    return ZHIHU_MIN_AREA_RATIO;
  }
  return DEFAULT_MIN_AREA_RATIO;
}

function isTooAggressiveCrop(
  normalized: NormalizedCoords,
  imageWidth: number,
  imageHeight: number,
  minAreaRatio: number
): boolean {
  const imageArea = imageWidth * imageHeight;
  if (imageArea <= 0) {
    return true;
  }
  const cropArea = normalized.width * normalized.height;
  return cropArea / imageArea < minAreaRatio;
}

export async function cropImage(
  buffer: Buffer,
  coords: {x1: number; y1: number; x2: number; y2: number},
  options: CropImageOptions = {}
): Promise<Buffer> {
  const metadata = await sharp(buffer).metadata();
  if (!metadata.width || !metadata.height) {
    throw new Error('Invalid image dimensions');
  }

  const expandedCoords = expandCrop(
    coords,
    options.padXNorm ?? DEFAULT_PAD_X_NORM,
    options.padYNorm ?? DEFAULT_PAD_Y_NORM
  );
  const minAreaRatio = options.minAreaRatio ?? getMinAreaRatio(options.domain);

  let normalized = normalizeCoordinates(expandedCoords, metadata.width, metadata.height);
  if (
    !isValidCrop(normalized, metadata.width, metadata.height) ||
    isTooAggressiveCrop(normalized, metadata.width, metadata.height, minAreaRatio)
  ) {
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
    .webp({quality: 80})
    .toBuffer();
}
