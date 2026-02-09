import request from 'supertest';
import {app} from '../src/server';
import {analyzeImage} from '../src/inference';
import {connectDB, uploadToGridFs} from '../src/db';
import {cropImage} from '../src/imageProcessor';

jest.mock('../src/inference', () => ({
  analyzeImage: jest.fn()
}));

jest.mock('../src/db', () => ({
  connectDB: jest.fn(),
  uploadToGridFs: jest.fn(),
  downloadFromGridFs: jest.fn()
}));

jest.mock('../src/imageProcessor', () => ({
  cropImage: jest.fn()
}));

describe('/api/capture', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns 400 for invalid payload', async () => {
    const response = await request(app)
      .post('/api/capture')
      .send({url: 'https://example.com'});

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Invalid request');
    expect(Array.isArray(response.body.details)).toBe(true);
  });

  it('returns field-level details for invalid userCrop', async () => {
    const response = await request(app)
      .post('/api/capture')
      .send({
        dataUrl: 'data:image/png;base64,AAAA',
        url: 'https://example.com',
        userCrop: {x1: 900, y1: 100, x2: 100, y2: 800}
      });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Invalid request');
    expect(Array.isArray(response.body.details)).toBe(true);
    expect(response.body.details.length).toBeGreaterThan(0);
  });

  it('stores raw comment and trims for LLM prompt', async () => {
    const insertOne = jest.fn().mockResolvedValue({insertedId: {toString: () => 'id'}});
    const find = jest.fn().mockReturnValue({
      limit: () => ({
        toArray: async () => []
      })
    });
    const collection = jest.fn().mockReturnValue({
      find,
      insertOne
    });

    (connectDB as jest.Mock).mockResolvedValue({collection});
    (uploadToGridFs as jest.Mock).mockResolvedValue('gridId');
    (cropImage as jest.Mock).mockResolvedValue(Buffer.from('image'));
    (analyzeImage as jest.Mock).mockResolvedValue({
      isNoteworthy: true,
      cropCoords: {x1: 0, y1: 0, x2: 1000, y2: 1000},
      aiSummary: 'summary'
    });

    const response = await request(app)
      .post('/api/capture')
      .send({
        dataUrl: 'data:image/png;base64,AAAA',
        url: 'https://example.com',
        comment: '  hello  '
      });

    expect(response.status).toBe(201);
    expect(analyzeImage).toHaveBeenCalledWith(
      expect.any(Buffer),
      expect.objectContaining({userComment: 'hello'})
    );
    expect(insertOne).toHaveBeenCalledWith(expect.objectContaining({
      userComment: '  hello  '
    }));
  });
});
