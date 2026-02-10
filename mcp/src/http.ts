import express from 'express';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {McpConfig} from './config.js';
import {createMcpServer} from './server.js';
import type {Server} from 'http';

export function isAuthorized(authHeader: string | undefined, token: string): boolean {
  if (!authHeader) {
    return false;
  }
  const expected = `Bearer ${token}`;
  return authHeader.trim() === expected;
}

export function createHttpApp(config: McpConfig): express.Express {
  const app = express();
  app.use(express.json({limit: '4mb'}));

  app.get('/healthz', (_req, res) => {
    res.status(200).json({status: 'ok'});
  });

  app.post('/mcp', async (req, res) => {
    if (config.MCP_AUTH_TOKEN && !isAuthorized(req.header('authorization'), config.MCP_AUTH_TOKEN)) {
      return res.status(401).json({error: 'Unauthorized'});
    }

    try {
      const {server} = createMcpServer(config);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true
      });
      res.on('close', () => {
        void transport.close();
      });

      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
      return;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return res.status(500).json({error: `MCP request failed: ${message}`});
    }
  });

  return app;
}

export async function runHttp(config: McpConfig): Promise<Server> {
  const app = createHttpApp(config);
  return new Promise<Server>((resolve) => {
    const server = app.listen(config.MCP_HTTP_PORT, config.MCP_HTTP_HOST, () => {
      console.error(
        `BigBrother MCP server running via HTTP on http://${config.MCP_HTTP_HOST}:${config.MCP_HTTP_PORT}/mcp`
      );
      resolve(server);
    });
  });
}
