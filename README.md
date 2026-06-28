# Idea Capture

Point at any website, draw a box, speak or type your idea, repeat across pages, then download
**one folder** you hand to Claude Code. No more describing UI Claude can't see.

## Install (1 minute, one time)

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top-right)
3. Click **Load unpacked** → pick this `idea-capture/` folder
4. (Optional) Pin it from the puzzle-piece menu so the toolbar icon is one click away

## Use

1. **Start** a session: click the toolbar icon, or press **Alt+Shift+I**. A red-dot recorder bar
   appears top-right.
2. Click **▢ Box note** → drag a rectangle over the thing you mean (`Esc` cancels the drag).
3. A panel opens: **🎤 Dictate** to speak (live transcription), or just type. Click **Save note**.
4. Scroll, click links, open other tabs/pages — the session keeps recording. Add as many boxes as
   you want.
5. Click **■ Done**. **One file** lands in your Downloads: `idea-capture_<timestamp>.zip`
   containing:
   ```
   session.md          ← notes, in order, each linking its screenshot
   shots/note-01.png   ← full viewport with your orange box drawn on it
   shots/note-02.png
   ```
   One file, not 20 loose images — your Downloads folder stays clean.

## Hand it to Claude Code

Drag the single `idea-capture_<timestamp>.zip` into your repo (anywhere) and tell Claude:

> Unzip `idea-capture_<timestamp>.zip`, read `session.md` and the screenshots in `shots/`,
> then make these changes.

Claude unzips it, reads each note + its screenshot, and knows the **exact spot** you meant.

## Notes & limits

- **Voice** uses Chrome's built-in Web Speech API — free, local-ish, no key. Technical words
  ("Tailwind", "i18n") may mis-transcribe; the transcript is editable before you save.
- Screenshots capture the **visible viewport** (what's on screen), with your box painted on top.
- Mic permission: Chrome asks once per site the first time you dictate there.
- Everything is stored in `chrome.storage.local` until **Done** or **✕ discard** — closing a tab
  mid-session is fine, the bar comes back on the next page.

## Roadmap (not built yet)

- MCP server so Claude pulls the latest session with zero file dragging (+~1 hr)
- Hold-to-talk key instead of click-toggle mic
- Full-page (scrolling) screenshots
