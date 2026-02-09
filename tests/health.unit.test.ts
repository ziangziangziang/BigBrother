import axios from 'axios';
import {checkHealth} from '../src/health';
import {connectDB} from '../src/db';

jest.mock('axios');
jest.mock('../src/db', () => ({
  connectDB: jest.fn()
}));

describe('checkHealth (unit)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns ok when both services are healthy', async () => {
    (connectDB as jest.Mock).mockResolvedValue({
      command: jest.fn().mockResolvedValue({ok: 1})
    });
    (axios.get as jest.Mock).mockResolvedValue({
      data: {data: [{id: 'model-id'}]}
    });

    const report = await checkHealth({inferUrl: 'http://localhost:8000/v1'});

    expect(report.status).toBe('ok');
    expect(report.mongodb.ok).toBe(true);
    expect(report.model.ok).toBe(true);
    expect(report.model.modelId).toBe('model-id');
  });

  it('returns degraded when mongo fails', async () => {
    (connectDB as jest.Mock).mockRejectedValue(new Error('mongo down'));
    (axios.get as jest.Mock).mockResolvedValue({
      data: {data: [{id: 'model-id'}]}
    });

    const report = await checkHealth({inferUrl: 'http://localhost:8000/v1'});

    expect(report.status).toBe('degraded');
    expect(report.mongodb.ok).toBe(false);
    expect(report.mongodb.error).toContain('mongo down');
  });

  it('returns degraded when model fails', async () => {
    (connectDB as jest.Mock).mockResolvedValue({
      command: jest.fn().mockResolvedValue({ok: 1})
    });
    (axios.get as jest.Mock).mockRejectedValue(new Error('model down'));

    const report = await checkHealth({inferUrl: 'http://localhost:8000/v1'});

    expect(report.status).toBe('degraded');
    expect(report.model.ok).toBe(false);
    expect(report.model.error).toContain('model down');
  });
});
