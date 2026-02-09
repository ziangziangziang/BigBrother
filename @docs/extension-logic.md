# Chrome Extension logic

## Capture Rules
- **Automatic:** Triggered by `chrome.alarms` every 5 minutes IF `chrome.idle` state is 'active'.
- **Manual:** User submits a comment via the SidePanel; triggers immediate capture.
- **Optional Preview + Crop:** User can request a preview screenshot and drag a crop box to suggest a region.

## Permissions
- `tabs`, `activeTab`: To read URLs and titles.
- `storage`: To save user preferences (frequency, blacklist).
- `idle`: To respect user privacy when away.

## Messaging
- Use `chrome.runtime.sendMessage` to request a preview screenshot (`requestScreenshot`) or submit a manual capture (`manualCapture`).
- `manualCapture` may include `dataUrl` (preview screenshot), `comment`, and optional `userCrop` coords (0-1000).
- Background worker forwards `dataUrl`, metadata, and optional `userCrop` to the Node.js backend.
