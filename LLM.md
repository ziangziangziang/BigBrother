# BigBrother LLM Pipeline

## 1) Manual Capture (Primary Write Path)

```mermaid
sequenceDiagram
autonumber
participant U as User
participant UI as SidePanel/Popup
participant BG as Extension Background
participant API as Backend /api/capture
participant INF as Inference Engine
participant IMG as Image Processor
participant DB as MongoDB/GridFS

U->>UI: Save & Capture(comment,userCrop?)
UI->>BG: manualCapture
BG->>API: POST /api/capture(dataUrl,url,title,comment,userCrop,scrollY)
API->>API: validate payload
API->>API: shouldSkipCapture(url)
alt skipped
API-->>BG: 200 success, skipped, reason
BG-->>UI: show skipped status
else process
API->>INF: analyzeImage(image,pageContext,userHints)
INF-->>API: cropCoords + summary
API->>IMG: cropImage(image,cropCoords,domain)
IMG-->>API: cropped webp
API->>DB: upload GridFS + insert scrap
DB-->>API: ids
API-->>BG: 201 success,id
BG-->>UI: show success
end
```

## 2) Cmd+B Selection Capture (Reliable Popup Path)

```mermaid
sequenceDiagram
autonumber
participant U as User
participant TAB as Web Page Tab
participant BG as Extension Background
participant POP as Popup UI
participant API as Backend

U->>TAB: Press Cmd+B
TAB->>BG: command startSelectionCapture
BG->>TAB: inject selection overlay
U->>TAB: drag region + confirm
TAB-->>BG: viewport rect
BG->>BG: normalize to userCrop(0..1000)
BG->>BG: capture screenshot draft
BG->>BG: store pendingManualDraft + pendingUserCrop
BG->>POP: open popup (guaranteed path)
U->>POP: add note + click Save & Capture
POP->>BG: manualCapture(comment,dataUrl,userCrop)
BG->>API: POST /api/capture
```

## 3) Auto Capture + Queue

```mermaid
sequenceDiagram
autonumber
participant EVT as Activity Events
participant BG as Extension Background
participant Q as In-Memory Queue
participant API as Backend

EVT->>BG: alarm/tab-updated/tab-activated/window-focus
BG->>BG: resolveCaptureTab + URL checks + scroll delta checks
alt skipped
BG->>BG: write lastAutoSkipReason
else enqueue
BG->>Q: push auto job
loop while queue not empty
Q->>BG: pop job
BG->>API: POST /api/capture
API-->>BG: success/skipped/error
BG->>BG: write lastAutoResult + debug keys
end
end
```

## 4) Crop Decision Order

1. Validate `userCrop` in request schema (`0..1000`, ordered corners).
2. Build inference prompt with domain hints and optional user hints.
3. Parse model output for `cropCoords`.
4. If model crop exists and overlaps user crop enough, use model crop.
5. If model crop drifts from user crop, keep user crop.
6. Post-process crop in image pipeline (expand, area guard, safety fallback).

## 5) Web Rule Matrix (Current)

### Rule Update Plan

1. Add or edit rule rows in `src/policyCatalog.ts` (`CAPTURE_POLICIES`).
2. Ensure classifier mapping in `src/pageRules.ts` routes URLs to the intended `rule id`.
3. Keep this table in sync with `CAPTURE_POLICIES` and bump `POLICY_VERSION` on behavior changes.
4. Verify with unit tests for classification/skip logic and one manual capture on each changed site/page type.

### Rule Table

| Rule ID | Site | Page Type | URL Match (Summary) | Action | Skip Reason | Prompt Focus (Condensed) |
|---|---|---|---|---|---|---|
| `generic` | `generic` | `unknown` | Non-special domains / unknown pages | Capture | — | prioritize main content block; ignore nav/footer/sidebar/ads |
| `reddit_listing` | `reddit` | `listing` | Home/feed/search/subreddit listing pages | Skip | `reddit_listing_page` | if ever processed, avoid chrome and recommendation modules |
| `reddit_post` | `reddit` | `post_detail` | `/comments/<id>` detail pages | Capture | — | focus post body + top comments, ignore side modules |
| `zhihu_article` | `zhihu` | `article_detail` | `/question/<id>` or `/p/<id>` | Capture | — | bias center article column; avoid banners/right rail/ads |
| `bigbrother_ui` | `bigbrother` | `ui` | `localhost:port` + `/ui` path | Skip | `bigbrother_ui_page` | never capture internal BigBrother UI pages |

### Skip Example: `empty_page_without_user_note`

**Trigger conditions**

1. `userComment` is empty after trim.
2. `aiSummary` indicates blank/unloaded/no-substantive-content page.

**Exact API output shape (`POST /api/capture`)**

```json
{
  "success": true,
  "skipped": true,
  "reason": "empty_page_without_user_note"
}
```

**Expected behavior**

1. Backend returns HTTP `200` with the payload above.
2. No crop extraction is performed.
3. No GridFS upload occurs.
4. No `scraps` document is inserted.
5. Extension treats this as a successful skip and shows skip status (not failure).

## 6) Runtime Observability Keys

1. Queue: `captureQueueLength`, `captureQueueProcessing`, `lastQueueJobAt`.
2. Auto: `lastAutoAttemptReason`, `lastAutoSkipReason`, `lastAutoResult`.
3. UI open state: `lastOpenAttempt`.
4. Pending manual state: `pendingManualDraft`, `pendingUserCrop`, `pendingUserComment`.
5. Errors: `lastError`.

## 7) Source Map

1. Extension worker: `extension/background.js`
2. Selection overlay: `extension/content/selectionOverlay.js`
3. Panel UI logic: `extension/sidePanel/panel.js`
4. Capture API: `src/server.ts`
5. Inference arbitration: `src/inference.ts`
6. Image post-process: `src/imageProcessor.ts`
7. Rule engine: `src/pageRules.ts`

## 8) Playground Runtime Config (Live Promotion Path)

When evaluating or promoting a policy version, LLM runtime fields are now part of policy behavior:

1. `model` (nullable override)
2. `temperature`
3. `topP`
4. `maxTokens`
5. `seed` (nullable)
6. `presencePenalty`
7. `frequencyPenalty`

Effective precedence used by inference:

1. Inline playground override (`/api/playground/evaluate`)
2. Active policy version `llmConfig`
3. System defaults in `policyStore`

Promotion impact:

1. Promoting a policy version updates prompt contracts and runtime config together.
2. New production captures (`POST /api/capture`) immediately use the promoted runtime settings.

## 9) Playground Candidate Delete Semantics

Endpoint: `DELETE /api/playground/candidates/:candidateId`

Behavior:

1. Deletes candidate metadata from `playground_candidates`.
2. Deletes linked runs from `playground_runs`.
3. Deletes candidate screenshot from GridFS when present.
4. Returns cleanup summary:
   1. `deletedCandidate`
   2. `deletedRunsCount`
   3. `deletedImage`
