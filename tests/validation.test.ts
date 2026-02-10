import {captureRequestSchema} from '../src/validation';

describe('captureRequestSchema', () => {
  it('accepts a valid payload', () => {
    const result = captureRequestSchema.safeParse({
      dataUrl: 'data:image/png;base64,AAAA',
      url: 'https://example.com',
      title: 'Example',
      comment: 'note',
      userCrop: {x1: 0, y1: 0, x2: 1000, y2: 1000},
      scrollY: 1280
    });

    expect(result.success).toBe(true);
  });

  it('rejects missing dataUrl', () => {
    const result = captureRequestSchema.safeParse({
      url: 'https://example.com'
    });

    expect(result.success).toBe(false);
  });

  it('rejects invalid userCrop values', () => {
    const result = captureRequestSchema.safeParse({
      dataUrl: 'data:image/png;base64,AAAA',
      url: 'https://example.com',
      userCrop: {x1: -1, y1: 0, x2: 1000, y2: 1000}
    });

    expect(result.success).toBe(false);
  });

  it('rejects inverted userCrop', () => {
    const result = captureRequestSchema.safeParse({
      dataUrl: 'data:image/png;base64,AAAA',
      url: 'https://example.com',
      userCrop: {x1: 800, y1: 200, x2: 100, y2: 50}
    });

    expect(result.success).toBe(false);
  });

  it('rejects negative scrollY', () => {
    const result = captureRequestSchema.safeParse({
      dataUrl: 'data:image/png;base64,AAAA',
      url: 'https://example.com',
      scrollY: -1
    });

    expect(result.success).toBe(false);
  });
});
