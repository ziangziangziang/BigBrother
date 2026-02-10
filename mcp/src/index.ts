import {loadConfig} from './config.js';
import {runHttp} from './http.js';
import {runStdio} from './stdio.js';

async function main(): Promise<void> {
  const config = loadConfig();

  if (config.MCP_TRANSPORT === 'http') {
    await runHttp(config);
    return;
  }

  await runStdio(config);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Failed to start BigBrother MCP server: ${message}`);
  process.exit(1);
});
