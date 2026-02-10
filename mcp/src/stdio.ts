import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {McpConfig} from './config.js';
import {createMcpServer} from './server.js';

export async function runStdio(config: McpConfig): Promise<void> {
  const {server} = createMcpServer(config);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('BigBrother MCP server running via stdio');
}
