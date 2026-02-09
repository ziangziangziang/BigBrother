# TODO

- Implement schema validation for incoming `Scrap` metadata on `/api/capture`.
- Add smart center-crop fallback when VL coordinates are missing/invalid.
- Validate and parse VL output robustly against the 0-1000 spec (reject/repair malformed responses).
- Add tests for manual crop hint flow (note-only, crop-only, note+crop).
