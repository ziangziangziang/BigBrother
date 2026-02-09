# Database & GridFS Configuration

## Connectivity
- **Primary Database:** `BigBrother`
- **Inference Interaction:** Use standard MongoDB Driver (not the MCP) for write operations in the backend.

## GridFS Structure
We use GridFS to store high-resolution WebP "scraps" to avoid the 16MB BSON limit.
- **Bucket Name:** `scraps_bucket`
- **Storage Strategy:** One file per "noteworthy" event.

## Metadata Schema (Collection: `scraps`)
```typescript
{
  _id: ObjectId,
  timestamp: Date,
  url: String,
  domain: String,
  userComment: String,
  aiSummary: String,
  isNoteworthy: Boolean,
  gridFsId: ObjectId, // Reference to the file in GridFS
  cropCoords: { x1: Number, y1: Number, x2: Number, y2: Number },
  tags: String[]
}
```
---

### 3. `@docs/vl-processing.md`
This defines how we talk to the Vision-Language model without naming it.

```markdown
# Vision-Language (VL) Processing Pipeline

## Pipeline Steps
1. **Screening:** The model determines if a capture is "garbage" (ads, empty tabs) or "gold" (content).
2. **Grounding:** The model identifies the bounding box `[x1, y1, x2, y2]` of the main content.
3. **Summarization:** The model extracts the "Why this matters" text.

## Normalization
The Inference Engine must return coordinates in a **normalized 0-1000 scale**.
- Backend mapping: `left = (x1 / 1000) * width`, `top = (y1 / 1000) * height`.

## Image Optimization
- Use the `sharp` library to perform the crop.
- Convert final output to **WebP** at 80% quality for the best storage/visual balance.
