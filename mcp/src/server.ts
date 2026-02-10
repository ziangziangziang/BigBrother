import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {loadConfig, McpConfig} from './config.js';
import {BackendClient} from './backendClient.js';
import {registerTools} from './tools.js';

export function createMcpServer(config: McpConfig = loadConfig()): {server: McpServer; client: BackendClient} {
  const server = new McpServer({
    name: 'bigbrother-mcp-server',
    version: '0.1.0'
  });

  const client = new BackendClient(config.BIGBROTHER_BASE_URL);
  registerTools(server, client, config);

  return {server, client};
}
