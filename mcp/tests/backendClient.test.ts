import {BackendClient} from '../src/backendClient';
import {jest} from '@jest/globals';

describe('BackendClient', () => {
  const baseUrl = 'http://localhost:9999';

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('listScraps returns parsed JSON', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify([{gridFsId: 'abc'}]), {
        status: 200,
        headers: {'content-type': 'application/json'}
      })
    );

    const client = new BackendClient(baseUrl);
    const scraps = await client.listScraps({limit: 1, skip: 0});

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(scraps).toHaveLength(1);
    expect(scraps[0].gridFsId).toBe('abc');
  });

  test('includes status and endpoint on non-2xx error', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({error: 'bad request'}), {
        status: 400,
        headers: {'content-type': 'application/json'}
      })
    );

    const client = new BackendClient(baseUrl);
    await expect(client.getPolicies()).rejects.toThrow('/api/policies');
    await expect(client.getPolicies()).rejects.toThrow('status 400');
  });
});
