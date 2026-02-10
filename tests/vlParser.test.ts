import {parseVLResponse} from '../src/vlParser';

describe('parseVLResponse', () => {
  it('parses JSON fenced response', () => {
    const text = '```json\n{"cropCoords":[10,20,900,800],"summary":"Hello world"}\n```';
    const parsed = parseVLResponse(text);

    expect(parsed.cropCoords).toEqual({x1: 10, y1: 20, x2: 900, y2: 800});
    expect(parsed.summary).toBe('Hello world');
  });

  it('parses bracket coordinates', () => {
    const text = 'Crop: [12, 34, 900, 800]\nSummary: Useful content';
    const parsed = parseVLResponse(text);

    expect(parsed.cropCoords).toEqual({x1: 12, y1: 34, x2: 900, y2: 800});
    expect(parsed.summary).toBe('Useful content');
  });

  it('repairs swapped and out-of-range coords', () => {
    const text = '```json\n{"cropCoords":[-10,1100,900,100]}\n```';
    const parsed = parseVLResponse(text);

    expect(parsed.cropCoords).toEqual({x1: 0, y1: 100, x2: 900, y2: 1000});
  });

  it('drops too-small crops', () => {
    const text = 'Crop: [10, 10, 15, 15]';
    const parsed = parseVLResponse(text);

    expect(parsed.cropCoords).toBeUndefined();
  });

  it('includes insights from JSON payload in summary', () => {
    const text = '```json\n{"cropCoords":[5,20,980,920],"summary":"Weekly planning board","insights":["Deadlines are clustered on Tuesday","Two tasks are blocked by pending reviews"]}\n```';
    const parsed = parseVLResponse(text);

    expect(parsed.cropCoords).toEqual({x1: 5, y1: 20, x2: 980, y2: 920});
    expect(parsed.summary).toBe('Weekly planning board');
    expect(parsed.summary).not.toContain('Insights:');
  });

  it('strips reasoning-style text from summary output', () => {
    const text = "Got it, let's analyze the problem. First, identify the best section.\nSummary: Reddit post about a free 20oz Pepsi Zero coupon.";
    const parsed = parseVLResponse(text);

    expect(parsed.summary).toBe('Reddit post about a free 20oz Pepsi Zero coupon.');
    expect(parsed.summary?.toLowerCase()).not.toContain("let's analyze");
    expect(parsed.summary?.toLowerCase()).not.toContain('first,');
  });

  it('ignores content before a stray closing think tag', () => {
    const text =
      "Let's analyze this thoroughly and step by step...</think>\nSummary: Reddit thread about a side-project launch timeline.";
    const parsed = parseVLResponse(text);

    expect(parsed.summary).toBe('Reddit thread about a side-project launch timeline.');
    expect(parsed.summary?.toLowerCase()).not.toContain("let's analyze");
  });

  it('drops trailing content from an unclosed think tag', () => {
    const text = 'Summary: Useful final answer.\n<think>I should not be persisted';
    const parsed = parseVLResponse(text);

    expect(parsed.summary).toBe('Useful final answer.');
    expect(parsed.summary?.toLowerCase()).not.toContain('persisted');
  });

  it('keeps full summary text without forced clipping', () => {
    const longText = 'A'.repeat(320);
    const text = `Summary: ${longText}`;
    const parsed = parseVLResponse(text);

    expect(parsed.summary).toBe(longText);
    expect(parsed.summary?.length).toBe(320);
  });

  it('normalizes bullet and label-heavy summaries into one paragraph', () => {
    const text = `Summary:
- Insights: First signal
* Analysis: Second signal
1. Reasoning: Third signal`;
    const parsed = parseVLResponse(text);

    expect(parsed.summary).toBe('First signal Second signal Third signal');
    expect(parsed.summary?.toLowerCase()).not.toContain('insights:');
    expect(parsed.summary?.toLowerCase()).not.toContain('analysis:');
    expect(parsed.summary?.toLowerCase()).not.toContain('reasoning:');
  });

  it('does not use fallback summary extraction when JSON exists without summary', () => {
    const text = '```json\n{"cropCoords":[0,0,1000,1000]}\n```\nInsights: should not leak';
    const parsed = parseVLResponse(text);

    expect(parsed.cropCoords).toEqual({x1: 0, y1: 0, x2: 1000, y2: 1000});
    expect(parsed.summary).toBeUndefined();
  });

  it('recovers summary from truncated json-like output without leaking raw JSON', () => {
    const text =
      '{"cropCoords":[29,1,969,997],"summary":"Bloomberg reported U.S. consumer delinquencies hit the highest level in almost a decade';
    const parsed = parseVLResponse(text);

    expect(parsed.cropCoords).toEqual({x1: 29, y1: 1, x2: 969, y2: 997});
    expect(parsed.summary).toBe(
      'Bloomberg reported U.S. consumer delinquencies hit the highest level in almost a decade'
    );
    expect(parsed.summary).not.toContain('cropCoords');
    expect(parsed.summary).not.toContain('{');
  });

  it('does not return raw json blob as summary when summary field is missing', () => {
    const text = '{"cropCoords":[29,1,969,997],"insights":["A","B"],"notableText":"x"}';
    const parsed = parseVLResponse(text);

    expect(parsed.cropCoords).toEqual({x1: 29, y1: 1, x2: 969, y2: 997});
    expect(parsed.summary).toBe('A B x');
    expect(parsed.summary).not.toContain('{');
    expect(parsed.summary).not.toContain('cropCoords');
  });
});
