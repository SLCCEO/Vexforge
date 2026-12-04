# Vexon Studios Editor

The Vexon Studios-branded desktop edition.

## Run on Windows

1. Install Node.js LTS.
2. Install FFmpeg, including `ffmpeg.exe` and `ffprobe.exe`, and add both to `PATH`.
3. In this folder, run `npm install`, then `npm start`.

If FFmpeg is installed outside `PATH`, set `FFMPEG_PATH` and `FFPROBE_PATH` to the executable paths before starting the app.

## Build and release

- `npm run package` builds the custom-branded Windows NSIS installer in `dist`.
- `npm run release` (from either edition) builds and publishes both editions together to one versioned GitHub Release. It requires `GH_TOKEN` or `GITHUB_TOKEN` with release permissions; do not commit the token.

This edition uses the separate `vexon` update channel on the public `SLCCEO/Vexforge` GitHub Releases feed, so it will not install VexForge-channel updates. Updates download in the background and ask before restarting to install. Both editions must publish together so each release includes both update manifests.

Windows installers are not signed with an Authenticode code-signing certificate from a trusted certificate authority; we omit the certificate to help keep costs down. Windows may show an unknown-publisher or SmartScreen warning. The updater checks downloaded files against the SHA-512 hashes in the release manifests, but this does not verify a trusted publisher identity. Download installers and updates only from the official [Vexforge releases](https://github.com/SLCCEO/Vexforge/releases).

## Editor

- Import video, still-image, and audio files.
- Create landscape (16:9) or portrait (9:16) projects, and drag clips to reorder their timeline positions.
- Transform video and stills with position, size, rotation, and opacity controls; adjust blend mode, background color, and drop shadow.
- Trim and split clips, reorder the sequence, and build a separate music track.
- Preview the full timeline with synchronized music, scrub the sequence, and expand the monitor to fullscreen.
- Select waveform or spectrum visualization for music, preview it during playback, and include it in video exports.
- Save and reopen `.vexproj` projects, including projects saved by versions 0.1.1, 0.2.0, 0.3.0, and 0.4.0.
- Export the visual sequence as 1080p H.264/AAC MP4 with background music mixed in.

FFmpeg is intentionally not bundled. Install FFmpeg separately and review its licensing terms.

## Ownership

The installer and in-app Ownership & Software Notice identify Vexon Studios as the owner. This is draft product notice text, not legal advice; obtain legal review before commercial distribution.
