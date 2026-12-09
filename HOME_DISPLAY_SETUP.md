# Nexus Home Display

This update adds a separate **Home Display** page. It does not change the existing Calendar page or Gideon's saved iCloud connection.

## Setup

1. Replace your project files with this ZIP's contents, preserving your local `.dev.vars` and other secrets. Commit and push as usual.
2. Apply the new D1 migration before using the display:
   - Local: `npm run db:local`
   - Production: `npm run db:remote`
3. Run `npm run dev` locally or `npm run deploy` for production.
4. Log in to your existing Nexus account, select **Home Display** from the sidebar, then select the settings icon.
5. Gideon's calendars are pulled from the existing personal iCloud connection. Maggie can enter **her own Apple Account email and an app-specific password** in the settings panel, with her consent. Never paste app-specific passwords into chat or source code.
6. Choose Gideon, Maggie, or both using the owner filters. Choose Month or Week, and select a date for the daily agenda. Use the expand icon for browser fullscreen.

## Design and behavior

- Read-only iCloud CalDAV connections; no event creation or modification.
- Two independently encrypted credentials stored per signed-in Nexus user in D1. Existing `CALENDAR_ENCRYPTION_KEY` is reused.
- Each event is labeled by owner. Calendar-specific visibility toggles live in settings and are saved in this browser.
- Automatically refreshes every five minutes while the page remains open; manual refresh is available.
- Today's date, live clock, selected day's agenda, responsive layouts, month/week toggle, fullscreen.
- Calendar data is never intentionally cached by the API. The display requires an active authenticated session and network access.

## Security and operational notes

- Connecting Maggie's Apple Account requires her consent and an Apple app-specific password, not her main Apple Account password.
- Anyone who can see the screen can see event titles. Anyone with access to the unlocked browser may be able to access the Nexus account. Use a trusted device and consider a dedicated, restricted display account in a future iteration.
- If the authentication session expires, the display will require a login. This version does not add a permanent unauthenticated public URL.
- The iCloud parser and calendar APIs remain read-only; existing CalDAV limitations around time zones and recurring events are unchanged.
