# DMG Viewer

Drag & drop a Mac disk image (`.dmg`) and see **who signed the app inside, whether Apple’s
ticket is attached, and what the app can ask for**. It's a **viewer**: it reads the file and
never opens or runs what's inside. No accounts and no uploads. Everything runs locally in your
browser.

**Live:** not yet. It will be at `https://dmg-viewer.us/`.

![License](https://img.shields.io/badge/license-MIT-blue)

> **Class A (open source).** Part of the **[File Viewer](https://file-viewer.us/) family**:
> APK, Audio, Cert, Data, DMG, DOCX, EML, ePUB, EXE, HTML, Image, Log, Markdown, PDF, PPTX,
> PUB, Sheets, and Video each have their own viewer.

## Features

- **Signature check**: the main program, the settings, and the entitlements, against the
  signature in the app. A gray badge means they're unchanged since they were signed. A red one
  means that something was changed. The disk image's own signature is checked too.
- **Signer**: the developer's name and team ID, checked back to Apple's own key.
- **Apple's notarization ticket**: whether one is attached to the app or the disk image, whether
  Apple signed it, and whether it names this app.
- **What it can ask for**: the camera, the microphone, your files, and so on, in plain words, with
  the reasons the app gives.
- **Which Macs**: the oldest macOS, and Apple silicon, Intel, or both. If the app says one macOS
  and its program was built for another, the page says so.
- **What else is in the disk image**, hidden files included. A hidden app comes after the ones you
  would see.
- **Built-in example**, made up for the page. There's no sample file to download.
- **No build and no dependencies.** It works offline, even from `file://`.
- **Private page counts**: self-hosted, cookieless [Plausible](https://plausible.io/). It never
  gets a file or a file name.

## Supported file types

`.dmg`, with HFS+ or APFS inside, packed in any of the ways that macOS can write: not at all,
ADC, zlib, bzip2, LZFSE, or LZMA.

These get a sentence that says why they can't be shown: disk images locked with a password or split
into several files, sparse disk images (`.sparseimage` and `.sparsebundle`), images with more than one
disk, and other file systems. An image with only an installer (`.pkg`) shows what's in it,
and says that the page can't read installers.

## Quick start

Download this repository (**Code → Download ZIP**), unzip it, and double-click `index.html`.
Keep the other files beside it. Or serve the folder:

```sh
python3 -m http.server 8080   # then open http://localhost:8080
```

## How it works

| File | What it reads |
| --- | --- |
| [`disk-core.js`](disk-core.js) | The disk image, the parts of the disk, and the file system: HFS+ or APFS |
| [`unpack-core.js`](unpack-core.js) | Packed pieces |
| [`plist-core.js`](plist-core.js) | Settings (property lists), as text or binary |
| [`dmg-core.js`](dmg-core.js) | The app, its main program, the code signature, and Apple's ticket |
| [`sign-core.js`](sign-core.js) | Certificates and signatures. It's the same file in [apk-viewer.us](https://github.com/MichalAFerber/apk-viewer.us) and [exe-viewer.us](https://github.com/MichalAFerber/exe-viewer.us) |

Only the parts of the file that are needed are read, a piece at a time, so a large image is never
held in memory. The page puts text from a file on the screen only as text, and the content
security policy in [`_headers`](_headers) allows connections only to the page counter. Every size,
count, and depth in a file is checked against a limit before it's used, and so is the work to unpack it.

A disk image can be built so that a Mac finds one file and a page like this another, to hide
something. So the page reads each layer only in the one form that real tools write, measured on
46 public disk images and on images made with macOS. It says it can't read any other.
[`test/disagree.test.mjs`](test/disagree.test.mjs) holds the tricks we know of.

The address keeps the name of the file you opened, after a `#`, where browsers don't send it to
any server. Someone who opens such a link is told that it was shared for a file, and not the name.

## What it can't tell you

These pages read honest files right and refuse odd ones, but someone who works at it may still find
a way to fool them.

- A signature says who signed an app and that it's unchanged. It doesn't say what the app does.
- **The other files in the app aren't checked.** The signature covers a list of them, and this
  page checks the list but not each file against it. A Mac does. If a library or a helper inside the
  app was changed, this page doesn't notice. The badge says only "Main program unchanged since
  signed," and the line under it says the rest.
- It doesn't check when a certificate runs out.
- A browser can't ask Apple whether a certificate or a ticket was canceled, or whether there's a
  ticket that isn't attached. So "Not attached" isn't a bad sign by itself.
- An app can ask for more than its file says once it's open, and its smaller programs can have lists of
  their own.
- A Mac refuses some very old signatures that this page shows as unchanged, because it now wants a
  newer kind of list of the app's files. We saw one, on an app for PowerPC Macs.
- The checksums that a disk image keeps of itself aren't checked. A Mac checks them when it opens
  the image.
- An app's reasons are shown in the language of its main settings. In another language, the app may
  say something else.
- An app whose settings or main program has a second name on an HFS+ disk (a hard link) can't be
  read.

## Tests

```sh
npm ci
npm run lint
npm test    # reader, signature, and hostile-file tests, then headless Chromium under the real headers
```

[`test/build-dmg.mjs`](test/build-dmg.mjs) builds disk images from nothing, signed with keys made
on the spot by a stand-in for Apple. The images in `test/fixtures/mac` were made on a Mac with
`hdiutil`, and hold a small app we wrote for the tests. No one else's app is in this repository.

The page was also compared with macOS's own tools (`codesign`, `spctl`, `plutil`, `lipo`, and `vtool`)
on 46 public disk images, on December 29, 2026.

## Deploy

A push to `main` deploys to the Cloudflare Pages project `dmg-viewer-us` through
[`deploy.yml`](.github/workflows/deploy.yml). Pull requests get a preview.

## Credits

| What | By | License |
| --- | --- | --- |
| [lzfse](https://github.com/lzfse/lzfse), which the LZFSE and LZVN code is based on | Apple Inc. | BSD 3-Clause |
| [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) (headings) | The JetBrains Mono Project Authors | SIL OFL 1.1 |
| Some menu icons, from [vscode-icons](https://github.com/vscode-icons/vscode-icons) | Roberto Huertas and contributors | CC BY-SA 4.0 |
| [Plausible](https://plausible.io/) tracker script (tests only) | Plausible Insights OÜ | MIT |

The rest of the menu icons are in [NOTICE.md](NOTICE.md).

## Standards

Built to the TGWAB Dev Standards **v7.2.0** (internal).

## Deviations

- Buttons in the header are 40 px, not 44 px, to match the other viewers.
- `security.txt` gives the address the other viewers give, not `security@techguywithabeard.com`.

## License

[MIT](LICENSE) © 2026 Michal Ferber, aka **TechGuyWithABeard**.
