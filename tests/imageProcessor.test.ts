import sharp from 'sharp';
import {cropImage, expandCrop, normalizeCoordinates} from '../src/imageProcessor';

async function createFixture(width: number = 200, height: number = 100): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: {r: 200, g: 100, b: 50}
    }
  })
    .png()
    .toBuffer();
}

describe('cropImage', () => {
  it('expands a valid in-bounds crop with balanced padding', async () => {
    const buffer = await createFixture();
    const output = await cropImage(buffer, {x1: 200, y1: 250, x2: 800, y2: 850});
    const meta = await sharp(output).metadata();

    expect(meta.width).toBe(144);
    expect(meta.height).toBe(72);
  });

  it('falls back to center crop when coords are invalid', async () => {
    const buffer = await createFixture();

    const output = await cropImage(buffer, {x1: -500, y1: -500, x2: -400, y2: -400});
    const meta = await sharp(output).metadata();

    expect(meta.width).toBe(160);
    expect(meta.height).toBe(80);
  });

  it('falls back to center crop when expanded crop area is too small', async () => {
    const buffer = await createFixture();
    const output = await cropImage(buffer, {x1: 450, y1: 450, x2: 550, y2: 550});
    const meta = await sharp(output).metadata();

    expect(meta.width).toBe(160);
    expect(meta.height).toBe(80);
  });

  it('clamps expanded crop near image edges', () => {
    const expanded = expandCrop({x1: 20, y1: 20, x2: 150, y2: 140});
    expect(expanded).toEqual({x1: 0, y1: 0, x2: 210, y2: 200});

    const normalized = normalizeCoordinates(expanded, 200, 100);
    expect(normalized.left).toBe(0);
    expect(normalized.top).toBe(0);
    expect(normalized.width).toBe(42);
    expect(normalized.height).toBe(20);
  });

  it('uses stricter minimum area for zhihu domains', async () => {
    const buffer = await createFixture();
    const output = await cropImage(
      buffer,
      {x1: 230, y1: 230, x2: 670, y2: 670},
      {domain: 'www.zhihu.com'}
    );
    const meta = await sharp(output).metadata();

    expect(meta.width).toBe(160);
    expect(meta.height).toBe(80);
  });

  it('keeps the same crop for non-zhihu domains when area passes default threshold', async () => {
    const buffer = await createFixture();
    const output = await cropImage(
      buffer,
      {x1: 230, y1: 230, x2: 670, y2: 670},
      {domain: 'example.com'}
    );
    const meta = await sharp(output).metadata();

    expect(meta.width).toBe(112);
    expect(meta.height).toBe(56);
  });
});
