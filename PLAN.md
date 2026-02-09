# BigBrother Development Roadmap

## Phase 1: The Foundation ✅
- **Definition of Done**:
  - [x] Initialize `package.json` with Node.js dependencies (express, mongodb, gridfs-stream, sharp)
  - [x] Create `tsconfig.json` with strict TypeScript configuration
  - [x] Establish MongoDB connection to `BigBrother` DB
  - [x] Configure GridFS bucket named `scraps_bucket`
  - [x] Define shared TypeScript interfaces matching `@docs/mongodb-config.md` schema

## Phase 2: The Sensor ✅
- **Definition of Done**:
  - [x] Implement Chrome extension with `manifest.json` and required permissions
  - [x] Create automatic capture logic (5-min intervals via `chrome.alarms`)
  - [x] Build SidePanel UI for manual captures with comment input
  - [x] Add optional preview + drag-to-crop in SidePanel
  - [x] Implement `chrome.runtime.sendMessage` to forward screenshots to backend

## Phase 3: The Gateway (In Progress)
- **Definition of Done**:
  - [x] Create Express endpoints for screenshot ingestion (`/api/capture`)
  - [x] Implement `sharp` image processing pipeline for WebP conversion
  - [x] Write GridFS storage handler for cropped images
  - [ ] Build metadata validation layer matching `@docs/mongodb-config.md` schema

## Phase 4: The Brain (In Progress)
- **Definition of Done**:
  - [x] Integrate local VL model with OpenAI-compatible interface
  - [x] Implement coordinate normalization (0-1000 scale to pixel values)
  - [x] Include user note + optional crop hint in LLM prompt
  - [x] Fallback to user-suggested crop when LLM coords are missing
  - [ ] Create fallback logic for invalid coordinates (smart center crop)
  - [ ] Validate AI output format matches `@docs/vl-processing.md` requirements

## Phase 5: The Gallery ✅
- **Definition of Done**:
  - [x] Build React dashboard with Masonry layout using Tailwind CSS
  - [x] Implement infinite scroll loading from MongoDB `scraps` collection
  - [x] Create image streaming endpoint at `/api/image/:gridFsId`
  - [x] Design Journal Cards with handwritten comment styling and AI summaries

## TODO (Next Steps)
- Implement schema validation for incoming `Scrap` metadata on `/api/capture`.
- Add smart center-crop fallback when VL coordinates are missing/invalid.
- Validate and parse VL output robustly against the 0-1000 spec (reject/repair malformed responses).
- Add tests for manual crop hint flow (note-only, crop-only, note+crop).
