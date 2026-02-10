import {z} from 'zod';

const envSchema = z.object({
  MCP_TRANSPORT: z.enum(['stdio', 'http']).default('stdio'),
  MCP_HTTP_HOST: z.string().default('127.0.0.1'),
  MCP_HTTP_PORT: z.coerce.number().int().positive().default(8787),
  BIGBROTHER_BASE_URL: z.string().url().default('http://localhost:9999'),
  MCP_REALTIME_POLL_MS: z.coerce.number().int().positive().default(2000),
  MCP_REALTIME_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  MCP_AUTH_TOKEN: z.string().min(1).optional()
});

export type McpConfig = z.infer<typeof envSchema>;

export function loadConfig(source: NodeJS.ProcessEnv = process.env): McpConfig {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.errors
      .map((err) => `${err.path.join('.') || 'env'}: ${err.message}`)
      .join('; ');
    throw new Error(`Invalid MCP configuration: ${details}`);
  }
  return parsed.data;
}
