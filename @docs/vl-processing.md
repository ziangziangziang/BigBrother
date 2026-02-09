# Vision-Language Processing (Inference Engine)

## Model Requirements
The chosen local model must support:
1. **Image Input:** Ability to process high-resolution screenshots.
2. **Visual Grounding:** Returning bounding box coordinates for the "main content."
3. **OCR & Summarization:** Extracting text and distilling the "gist" of the page.

## The Prompting Interface
The backend should send two primary requests to the Inference Engine:
- **Check 1 (Importance):** "Is this content noteworthy for a knowledge ledger? (Yes/No)"
- **Check 2 (Extraction):** "Identify the central article/image and provide crop coordinates in [x1, y1, x2, y2] format (0-1000 scale)."
- **Optional User Hints:** Include user notes and a user-suggested region (0-1000) when available to guide grounding.

## Image Transformation Logic
Regardless of which model is used, the backend assumes a **0-1000 normalized coordinate system**.
- **Width Scale:** `(x_coord / 1000) * actual_width`
- **Height Scale:** `(y_coord / 1000) * actual_height`

## Error Handling
If the model fails to provide coordinates, the system should default to a user-suggested crop (if provided), otherwise a "Smart Center Crop" or save the full screenshot to ensure no data is lost.
