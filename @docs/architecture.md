# BigBrother Architecture Overview

## System Components
1. **Sensor (Chrome Extension):** Monitors browser state, captures screenshots, and collects user thoughts.
2. **Gateway (Node.js Backend):** Receives raw data, orchestrates inference, and handles persistence.
3. **Brain (Local Inference Engine):** A local Vision-Language model that provides classification and grounding.
4. **Vault (MongoDB):** Stores structured metadata and binary image chunks (GridFS).
5. **Gallery (React Frontend):** The user interface for querying and visualizing captured "scraps."

## Data Flow
[Extension] --(Screenshot + Metadata)--> [Backend]
[Backend] --(Image)--> [Local Inference Engine]
[Inference Engine] --(Crop Coords + Summary)--> [Backend]
[Backend] --(Process/Crop Image)--> [GridFS]
[Backend] --(Structured Data)--> [MongoDB]
[Frontend] --(Query)--> [MongoDB] & [GridFS]
