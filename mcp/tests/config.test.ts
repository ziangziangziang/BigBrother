import {loadConfig} from '../src/config';

describe('loadConfig', () => {
  test('applies defaults', () => {
    const config = loadConfig({});
    expect(config.MCP_TRANSPORT).toBe('stdio');
    expect(config.MCP_HTTP_HOST).toBe('127.0.0.1');
    expect(config.MCP_HTTP_PORT).toBe(8787);
    expect(config.BIGBROTHER_BASE_URL).toBe('http://localhost:9999');
    expect(config.MCP_REALTIME_POLL_MS).toBe(2000);
    expect(config.MCP_REALTIME_TIMEOUT_MS).toBe(30000);
  });

  test('throws on invalid values', () => {
    expect(() =>
      loadConfig({
        MCP_TRANSPORT: 'http',
        BIGBROTHER_BASE_URL: 'http://localhost:9999',
        MCP_HTTP_PORT: '0'
      })
    ).toThrow('Invalid MCP configuration');
  });
});
