# BigBrother

Local, privacy-first memory guardian:
- Chrome extension captures screenshots + notes.
- Backend analyzes/crops/summarizes with local VL inference.
- UI shows scrapbook timeline and prompt playground.

## Dependencies

### Required runtime

- Node.js `>=18`
- MongoDB (local, default URI: `mongodb://localhost:27017`)
- A local **vision-language** inference endpoint that is OpenAI-compatible
  - default base URL: `INFER_URL=http://localhost:8000/v1`
  - required endpoints:
    - `POST /chat/completions`
    - `GET /models`
- Chrome `>=116` (extension side panel + command APIs)

### VL model capability requirements

The selected model must support:
- image input for screenshot analysis
- visual grounding output (`cropCoords` in normalized `0..1000`)
- OCR-quality text understanding for summary generation
- stable JSON-style responses under prompt constraints

Example configured model (from `.env.example`):
- `INFER_MODEL=cyankiwi/Qwen3-VL-30B-A3B-Thinking-AWQ-8bit`

### Project dependencies

- Backend: `express`, `mongodb`, `sharp`, `axios`, `zod`
- Frontend: `react`, `vite`
- MCP server: `@modelcontextprotocol/sdk`

## Environment

Copy `.env.example` and adjust only what you need:

- `PORT=9999`
- `MONGODB_URI=...`
- `INFER_URL=...`
- `INFER_MODEL=...` (optional override if your endpoint can auto-discover model)

## Versioning (SCM-first)

This repo now uses a git-tag driven version flow similar to `setuptools-scm`.

### Source of truth

- Release tags: `vX.Y.Z`
- Synced release files:
  - `package.json`
  - `client/package.json`
  - `mcp/package.json`
  - `extension/manifest.json`

### Commands

- `npm run version:derive`
  - Derives build version from git metadata.
  - Examples:
    - exact tag: `0.2.0`
    - commits after tag: `0.2.0-dev.3+gabc1234`
    - dirty tree: `0.2.0-dev.3+gabc1234.dirty`

- `npm run version:verify`
  - Verifies all synced files share the same version.

- `npm run version:sync -- 0.2.0`
  - Sets all synced files to a specific release version.

- `npm run release:patch | npm run release:minor | npm run release:major`
  - Bumps version across all synced files (no commit/tag created).

## Minor release runbook

1. Ensure clean branch and passing checks:
   - `npm run test`
   - `npm run build`
   - `npm run build:client`
2. Bump version:
   - `npm run release:minor`
3. Verify:
   - `npm run version:verify`
4. Commit:
   - `git add -A`
   - `git commit -m "chore(release): vX.Y.Z"`
5. Tag:
   - `git tag vX.Y.Z`
6. Push branch + tag:
   - `git push`
   - `git push origin vX.Y.Z`

## Notes

- Dev/build metadata should use `npm run version:derive`.
- Promotion of playground policies does not change package version by itself.
