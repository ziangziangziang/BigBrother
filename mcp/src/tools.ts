import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {z} from 'zod';
import {BackendClient} from './backendClient.js';
import {McpConfig} from './config.js';
import {getScrapId, waitForNextScrap} from './realtime.js';

type ToolResponse = {
  content: Array<{type: 'text'; text: string}>;
  structuredContent: Record<string, unknown>;
};

function toResponse(payload: Record<string, unknown>): ToolResponse {
  return {
    content: [{type: 'text', text: JSON.stringify(payload, null, 2)}],
    structuredContent: payload
  };
}

export function registerTools(server: McpServer, client: BackendClient, config: McpConfig): void {
  server.registerTool(
    'bigbrother_health',
    {
      title: 'BigBrother Health',
      description: 'Get BigBrother backend health status including MongoDB and model connectivity.',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    async () => {
      const health = await client.getHealth();
      return toResponse({health});
    }
  );

  server.registerTool(
    'bigbrother_list_scraps',
    {
      title: 'List BigBrother Scraps',
      description: 'List scraps with pagination and optional local-date filter.',
      inputSchema: {
        limit: z.number().int().min(1).max(100).optional(),
        skip: z.number().int().min(0).optional(),
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD')
          .optional(),
        tzOffsetMinutes: z.number().int().optional()
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    async ({limit, skip, date, tzOffsetMinutes}) => {
      const scraps = await client.listScraps({limit, skip, date, tzOffsetMinutes});
      return toResponse({count: scraps.length, scraps});
    }
  );

  server.registerTool(
    'bigbrother_get_latest_scrap',
    {
      title: 'Get Latest BigBrother Scrap',
      description: 'Fetch the latest captured scrap (newest by timestamp).',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    async () => {
      const scraps = await client.listScraps({limit: 1, skip: 0});
      const latest = scraps[0] || null;
      return toResponse({found: Boolean(latest), scrap: latest});
    }
  );

  server.registerTool(
    'bigbrother_get_scrap_image',
    {
      title: 'Get BigBrother Scrap Image',
      description: 'Fetch scrap image bytes by GridFS id, as base64 (default) or as image URL.',
      inputSchema: {
        gridFsId: z.string().min(1),
        asBase64: z.boolean().default(true)
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    async ({gridFsId, asBase64}) => {
      if (!asBase64) {
        return toResponse({
          gridFsId,
          imageUrl: client.getImageUrl(gridFsId)
        });
      }

      const {mimeType, buffer} = await client.getImage(gridFsId);
      return toResponse({
        gridFsId,
        mimeType,
        sizeBytes: buffer.byteLength,
        base64: buffer.toString('base64')
      });
    }
  );

  server.registerTool(
    'bigbrother_wait_for_next_scrap',
    {
      title: 'Wait For Next BigBrother Scrap',
      description: 'Poll for the next scrap after a cursor and optionally include image bytes.',
      inputSchema: {
        sinceId: z.string().optional(),
        timeoutMs: z.number().int().positive().optional(),
        pollMs: z.number().int().positive().optional(),
        includeImageBase64: z.boolean().default(true)
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false
      }
    },
    async ({sinceId, timeoutMs, pollMs, includeImageBase64}) => {
      const next = await waitForNextScrap(
        client,
        {sinceId, timeoutMs, pollMs},
        {
          timeoutMs: config.MCP_REALTIME_TIMEOUT_MS,
          pollMs: config.MCP_REALTIME_POLL_MS
        }
      );

      if (!next.found || !next.scrap) {
        return toResponse(next as unknown as Record<string, unknown>);
      }

      const scrapId = getScrapId(next.scrap);
      if (!includeImageBase64) {
        return toResponse({
          ...next,
          scrapId,
          imageUrl: client.getImageUrl(next.scrap.gridFsId)
        } as unknown as Record<string, unknown>);
      }

      const {mimeType, buffer} = await client.getImage(next.scrap.gridFsId);
      return toResponse({
        ...next,
        scrapId,
        image: {
          mimeType,
          sizeBytes: buffer.byteLength,
          base64: buffer.toString('base64')
        }
      } as unknown as Record<string, unknown>);
    }
  );

  server.registerTool(
    'bigbrother_get_policies',
    {
      title: 'Get BigBrother Policies',
      description: 'Return backend policy catalog used for capture decisions and prompt hints.',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    async () => {
      const policies = await client.getPolicies();
      return toResponse({policies});
    }
  );
}
