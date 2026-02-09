import sharp from 'sharp';
import {cropImage} from '../src/imageProcessor';

describe('cropImage', () => {
  it('falls back to center crop when coords are invalid', async () => {
    const buffer = await sharp({
      create: {
        width: 200,
        height: 100,
        channels: 3,
        background: {r: 200, g: 100, b: 50}
      }
    }).png().toBuffer();

    const output = await cropImage(buffer, {x1: 900, y1: 900, x2: 100, y2: 100});
    const meta = await sharp(output).metadata();

    expect(meta.width).toBe(160);
    expect(meta.height).toBe(80);
  });
});
