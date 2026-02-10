import {BackendClient} from './backendClient.js';
import {NextScrapResult, Scrap, WaitForNextScrapParams} from './types.js';

function getScrapId(scrap: Scrap | null | undefined): string | null {
  if (!scrap || !scrap._id) {
    return null;
  }
  if (typeof scrap._id === 'string') {
    return scrap._id;
  }
  if (typeof scrap._id === 'object' && typeof scrap._id.$oid === 'string') {
    return scrap._id.$oid;
  }
  return null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getLatestScrap(client: BackendClient): Promise<Scrap | null> {
  const scraps = await client.listScraps({limit: 1, skip: 0});
  return scraps.length > 0 ? scraps[0] : null;
}

export async function waitForNextScrap(
  client: BackendClient,
  params: WaitForNextScrapParams,
  defaults: {timeoutMs: number; pollMs: number}
): Promise<NextScrapResult> {
  const startedAt = Date.now();
  const timeoutMs = params.timeoutMs ?? defaults.timeoutMs;
  const pollMs = params.pollMs ?? defaults.pollMs;

  let cursor = params.sinceId ?? null;
  if (!cursor) {
    const latest = await getLatestScrap(client);
    cursor = getScrapId(latest);
  }

  while (Date.now() - startedAt <= timeoutMs) {
    const latest = await getLatestScrap(client);
    const latestId = getScrapId(latest);

    if (latest && latestId && latestId !== cursor) {
      return {
        found: true,
        timeout: false,
        waitedMs: Date.now() - startedAt,
        scrap: latest
      };
    }

    await sleep(pollMs);
  }

  return {
    found: false,
    timeout: true,
    waitedMs: Date.now() - startedAt,
    scrap: null
  };
}

export {getScrapId};
