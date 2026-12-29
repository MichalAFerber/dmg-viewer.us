# CLAUDE.md

DMG Viewer (dmg-viewer.us) is a class A static site: one page, no build step. The README says what it
does. Standards are in `../tgwab-standards/DEV-STANDARDS.md`.

## Commands

- `npm run lint`
- `node --test "test/*.test.*"`: reader, signature, and hostile-file tests
- `node test/harness.mjs`: headless Chromium under the headers in `_headers`. Set `PORT` when
  another viewer's harness is running.

## Rules for this repo

- The page reads files and never runs them. Never say a file is safe. A signature says who
  signed it and that it's unchanged.
- Treat every file as hostile. Check each size, count, and offset before using it, and add a
  limit to `CAP` for anything new. Text from a file goes in by `textContent` only.
- A file that can't be read gets one honest sentence.
- Read each layer (image, disk, file system, app, program, and signature) only in the form that
  real tools write, and call any other unreadable. Never add a special case for one trick. Loosen a
  rule only for a real image that needs it, after measuring what else then gets in.
- When a file is odd in any way that a Mac might read differently from us, say the page can't read
  it, couldn't check it, or couldn't tell. Never show part of a list, or a gray badge, as if it
  were complete. No limit in `CAP` may quietly drop something. Add each new trick to
  `test/disagree.test.mjs`.
- macOS wins every tie. It takes a `koly` block at the start of a file, a PC list of parts in front of
  a bare disk, the last APFS state that was written to the end, and `-macos` keys in the settings.
- The ticket, the sandbox, and the list of requests count only once the signature holds.
- "Changed" is an accusation. Show it only when a hash or signature fails to match.
  Anything the page can't work out is "couldn't check."
- A file's name goes in the address only after the `#`, so it never reaches a server. A name from
  a file goes through `short()` in `app.js`. A name from a link is never shown.
- `connect-src` allows only the page counter. The harness fails if a request carries file data.
- Scripts load by relative path as plain `<script>` tags, so the page works from `file://`. That
  rules out modules and Web Workers.
- Test files are built by `test/build-dmg.mjs`, or were made on a Mac with `hdiutil` from our own
  small app (`test/fixtures/mac`). Never commit someone else's app.
- After a change to a reader, compare it with macOS's own tools on real images again. The built
  test files can share a mistake with the reader.
- `DMGCORE.ROOTS` holds Apple's two public keys. Only tests may put other keys there.
- `sign-core.js` and `test/der.mjs` are the same files in apk-viewer.us, dmg-viewer.us, and
  exe-viewer.us. `page-view.js` and `test/page-view.mjs` are the same in every viewer. Change them
  together.
- The menu and the `FAMILY` lists in `app.js` are shared by every viewer.
