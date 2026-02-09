# Frontend Design Patterns

## Stack
- **React 18+**, **Vite**, **Tailwind CSS**.
- **State:** Simple `useContext` or `TanStack Query` for data fetching.

## UI Patterns
1. **The Masonry Grid:** Use a multi-column layout where cards have varying heights (Scrapbook style).
2. **The "Journal Card":**
   - Image as the primary visual.
   - User comment in a "handwritten" or highlighted font.
   - AI Summary in clean, minimal text.
3. **Infinite Scroll:** Load scraps lazily from the MongoDB collection based on the `timestamp`.

## Asset Loading
- Stream images directly from the backend GridFS endpoint: `<img src="/api/image/${scrap.gridFsId}" />`.
