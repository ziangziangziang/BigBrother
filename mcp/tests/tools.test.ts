import {z} from 'zod';
import {registerTools} from '../src/tools';
import type {McpConfig} from '../src/config';
import {jest} from '@jest/globals';

function createConfig(): McpConfig {
  return {
    MCP_TRANSPORT: 'stdio',
    MCP_HTTP_HOST: '127.0.0.1',
    MCP_HTTP_PORT: 8787,
    BIGBROTHER_BASE_URL: 'http://localhost:9999',
    MCP_REALTIME_POLL_MS: 1,
    MCP_REALTIME_TIMEOUT_MS: 50,
    MCP_AUTH_TOKEN: undefined
  };
}

describe('registerTools', () => {
  test('registers expected tool names and validates list schema', async () => {
    const tools: Record<string, {config: any; handler: (args: any) => Promise<any>}> = {};
    const fakeServer = {
      registerTool: (name: string, config: any, handler: (args: any) => Promise<any>) => {
        tools[name] = {config, handler};
      }
    };

    const fakeClient = {
      getHealth: jest.fn(async () => ({status: 'ok'})),
      getPolicies: jest.fn(async () => ({rules: [], version: 'v1', generatedAt: new Date().toISOString()})),
      listScraps: jest.fn(async () => []),
      getImage: jest.fn(async () => ({mimeType: 'image/webp', buffer: Buffer.from('abc')})),
      getImageUrl: jest.fn((id: string) => `http://localhost:9999/api/image/${id}`)
    };

    registerTools(fakeServer as any, fakeClient as any, createConfig());

    expect(Object.keys(tools).sort()).toEqual([
      'bigbrother_get_latest_scrap',
      'bigbrother_get_policies',
      'bigbrother_get_scrap_image',
      'bigbrother_health',
      'bigbrother_list_scraps',
      'bigbrother_wait_for_next_scrap'
    ]);

    const listSchema = z.object(tools.bigbrother_list_scraps.config.inputSchema).strict();
    expect(() => listSchema.parse({date: '2026/02/10'})).toThrow();

    const healthResult = await tools.bigbrother_health.handler({});
    expect(healthResult.structuredContent.health).toEqual({status: 'ok'});

    const imageResult = await tools.bigbrother_get_scrap_image.handler({gridFsId: 'g1', asBase64: true});
    expect(imageResult.structuredContent.gridFsId).toBe('g1');
    expect(typeof imageResult.structuredContent.base64).toBe('string');
  });
});
