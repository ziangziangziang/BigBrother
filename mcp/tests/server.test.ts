import {createMcpServer} from '../src/server';
import type {McpConfig} from '../src/config';

describe('createMcpServer', () => {
  test('creates server and backend client', () => {
    const config: McpConfig = {
      MCP_TRANSPORT: 'stdio',
      MCP_HTTP_HOST: '127.0.0.1',
      MCP_HTTP_PORT: 8787,
      BIGBROTHER_BASE_URL: 'http://localhost:9999',
      MCP_REALTIME_POLL_MS: 2000,
      MCP_REALTIME_TIMEOUT_MS: 30000,
      MCP_AUTH_TOKEN: undefined
    };

    const created = createMcpServer(config);
    expect(created.server).toBeDefined();
    expect(created.client).toBeDefined();
  });
});
