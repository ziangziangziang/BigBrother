# BigBrother MCP Server

Local read-only MCP server for BigBrother.

It exposes:
- BigBrother health
- Scrap listing and latest scrap retrieval
- Scrap image retrieval
- Real-time wait for next scrap (polling)
- Capture policy introspection

## Requirements

- Node.js 18+
- BigBrother backend running (default: `http://localhost:9999`)

## Install

```bash
npm --prefix mcp install
npm run mcp:build
```

## Run

### stdio (default)

```bash
npm run mcp:stdio
```

### streamable HTTP

```bash
MCP_TRANSPORT=http npm run mcp:http
```

HTTP endpoint:
- `POST /mcp`
- Health probe: `GET /healthz`

## Environment Variables

- `MCP_TRANSPORT`: `stdio` or `http` (default `stdio`)
- `MCP_HTTP_HOST`: HTTP bind host (default `127.0.0.1`)
- `MCP_HTTP_PORT`: HTTP bind port (default `8787`)
- `BIGBROTHER_BASE_URL`: BigBrother backend URL (default `http://localhost:9999`)
- `MCP_REALTIME_POLL_MS`: polling interval for `wait_for_next_scrap` (default `2000`)
- `MCP_REALTIME_TIMEOUT_MS`: default wait timeout (default `30000`)
- `MCP_AUTH_TOKEN`: optional bearer token for HTTP mode

## Tools

1. `bigbrother_health`
2. `bigbrother_list_scraps`
3. `bigbrother_get_latest_scrap`
4. `bigbrother_get_scrap_image`
5. `bigbrother_wait_for_next_scrap`
6. `bigbrother_get_policies`

## Example MCP Client Config

### stdio

```json
{
  "mcpServers": {
    "bigbrother": {
      "command": "npm",
      "args": ["run", "mcp:stdio"],
      "cwd": "/Users/zziang/Documents/projects/vibeCoding/Agents/BigBrother"
    }
  }
}
```

### HTTP

```json
{
  "mcpServers": {
    "bigbrother": {
      "url": "http://127.0.0.1:8787/mcp",
      "headers": {
        "Authorization": "Bearer <MCP_AUTH_TOKEN>"
      }
    }
  }
}
```

## Troubleshooting

- `Backend request failed ...`: ensure BigBrother backend is up and reachable at `BIGBROTHER_BASE_URL`.
- `No scraps found`: confirm extension capture is running and `/api/scraps` is non-empty.
- `Image fetch failed`: verify `gridFsId` exists and `/api/image/:gridFsId` works.
- Wait tool timeout: increase `MCP_REALTIME_TIMEOUT_MS` or pass `timeoutMs` input.
