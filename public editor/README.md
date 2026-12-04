# VexForge

VexForge is the public desktop edition, developed by Vexon Studios.

## Run on Windows

1. Install Node.js LTS.
2. Install FFmpeg, including `ffmpeg.exe` and `ffprobe.exe`, and add both to `PATH`.
3. In this folder, run `npm install`, then `npm start`.

If FFmpeg is installed outside `PATH`, set `FFMPEG_PATH` and `FFPROBE_PATH` to the executable paths before starting the app.

## Build and release

- `npm run package` builds the custom-branded Windows NSIS installer in `dist`.
- `npm run release` (from either edition) builds and publishes both editions together to one versioned GitHub Release. It requires `GH_TOKEN` or `GITHUB_TOKEN` with release permissions; do not commit the token.

The auto-updater reads the `vexforge` update channel from the public `SLCCEO/Vexforge` GitHub Releases feed. It downloads updates in the background and asks before restarting to install. Both editions must be published together because each release contains both update manifests. The repository must contain published releases and Windows builds must be signed for verified production updates. The current source repository has no releases yet; until those prerequisites are met, update checks can report that no feed is available.

## Editor

- Import video, still-image, and audio files.
- Preview video and stills, adjust still-image size, trim and split clips, reorder the sequence, and build a separate music track.
- Select waveform or spectrum visualization for music, preview it during playback, and include it in video exports.
- Save and reopen `.vexproj` projects, including projects saved by versions 0.1.1 and 0.2.0.
- Export the visual sequence as 1080p H.264/AAC MP4 with background music mixed in.

FFmpeg is intentionally not bundled. Install FFmpeg separately and review its licensing terms.

## Ownership

The installer and in-app Ownership & Software Notice identify Vexon Studios as the owner. This is draft product notice text, not legal advice; obtain legal review before commercial distribution.
