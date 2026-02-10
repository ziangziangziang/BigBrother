import {waitForNextScrap} from '../src/realtime';
import type {BackendClient} from '../src/backendClient';
import type {Scrap} from '../src/types';
import {jest} from '@jest/globals';

function makeScrap(id: string): Scrap {
  return {
    _id: id,
    timestamp: new Date().toISOString(),
    url: 'https://example.com',
    domain: 'example.com',
    userComment: '',
    aiSummary: 'summary',
    isNoteworthy: true,
    gridFsId: `grid-${id}`
  };
}

describe('waitForNextScrap', () => {
  test('returns next scrap when id changes', async () => {
    const sequence = [
      [makeScrap('a')],
      [makeScrap('a')],
      [makeScrap('b')]
    ];

    const client = {
      listScraps: jest.fn(async () => sequence.shift() ?? [makeScrap('b')])
    } as unknown as BackendClient;

    const result = await waitForNextScrap(client, {sinceId: 'a', pollMs: 1, timeoutMs: 100}, {pollMs: 1, timeoutMs: 100});

    expect(result.found).toBe(true);
    expect(result.scrap?._id).toBe('b');
  });

  test('times out when no new scrap appears', async () => {
    const client = {
      listScraps: jest.fn(async () => [makeScrap('a')])
    } as unknown as BackendClient;

    const result = await waitForNextScrap(client, {sinceId: 'a', pollMs: 5, timeoutMs: 20}, {pollMs: 5, timeoutMs: 20});

    expect(result.found).toBe(false);
    expect(result.timeout).toBe(true);
    expect(result.scrap).toBeNull();
  });
});
