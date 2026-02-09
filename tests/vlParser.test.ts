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
    expect(parsed.summary).toContain('Weekly planning board');
    expect(parsed.summary).toContain('Insights:');
  });
});
