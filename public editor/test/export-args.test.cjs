const assert = require("node:assert/strict");
const test = require("node:test");
const { buildExportArgs } = require("../export-args.cjs");

test("builds a normalized MP4 export for a silent clip", () => {
  const args = buildExportArgs(
    [{ path: "C:\\media\\first clip.mp4", start: 1, end: 3 }],
    [false],
    "C:\\exports\\cut.mp4"
  );
  const filterGraph = args[args.indexOf("-filter_complex") + 1];

  assert.ok(args.includes("C:\\media\\first clip.mp4"));
  assert.match(filterGraph, /anullsrc=r=48000:cl=stereo,atrim=duration=2\.000\[a0\]/);
  assert.match(filterGraph, /concat=n=1:v=1:a=1\[outv\]\[outa\]/);
  assert.equal(args.at(-1), "C:\\exports\\cut.mp4");
});

test("keeps clip order and handles mixed audio streams", () => {
  const args = buildExportArgs(
    [
      { path: "voice.mp4", start: 0, end: 4.25 },
      { path: "silent.mp4", start: 2, end: 5 }
    ],
    [true, false],
    "sequence.mp4"
  );
  const filterGraph = args[args.indexOf("-filter_complex") + 1];

  assert.match(filterGraph, /\[0:a:0\]aresample=48000,apad,atrim=duration=4\.250,asetpts=PTS-STARTPTS\[a0\]/);
  assert.match(filterGraph, /anullsrc=r=48000:cl=stereo,atrim=duration=3\.000\[a1\]/);
  assert.match(filterGraph, /\[v0\]\[a0\]\[v1\]\[a1\]concat=n=2/);
});

test("exports still images and mixes sequenced background music", () => {
  const args = buildExportArgs(
    [{ type: "image", path: "cover.png", start: 0, end: 5 }],
    [false],
    "sequence.mp4",
    [{ path: "music.mp3", start: 2, end: 7, timelineStart: 0 }]
  );
  const filterGraph = args[args.indexOf("-filter_complex") + 1];

  assert.ok(args.includes("-loop"));
  assert.ok(args.includes("cover.png"));
  assert.ok(args.includes("music.mp3"));
  assert.match(filterGraph, /adelay=0:all=1/);
  assert.match(filterGraph, /amix=inputs=2:duration=first/);
  assert.equal(args.at(-1), "sequence.mp4");
});

test("applies still-image size while preserving the 1080p frame", () => {
  const args = buildExportArgs(
    [{ type: "image", path: "cover.png", start: 0, end: 5, scale: 150 }],
    [false],
    "sequence.mp4"
  );
  const filterGraph = args[args.indexOf("-filter_complex") + 1];

  assert.match(filterGraph, /scale=trunc\(iw\*1\.50\/2\)\*2:trunc\(ih\*1\.50\/2\)\*2/);
  assert.match(filterGraph, /crop=1920:1080/);
  assert.throws(
    () => buildExportArgs([{ type: "image", path: "cover.png", start: 0, end: 5, scale: 201 }], [false], "out.mp4"),
    /invalid image size/
  );
});

test("exports portrait clips with transforms and compositing controls", () => {
  const args = buildExportArgs(
    [{
      type: "image",
      path: "portrait.png",
      start: 0,
      end: 5,
      x: 10,
      y: -5,
      scale: 150,
      rotation: 90,
      opacity: 50,
      blendMode: "screen",
      backgroundEnabled: true,
      backgroundColor: "#112233",
      shadowEnabled: true,
      shadowColor: "#445566",
      shadowBlur: 4,
      shadowX: 5,
      shadowY: 7
    }],
    [false],
    "portrait.mp4",
    [],
    "off",
    "9:16"
  );
  const graph = args[args.indexOf("-filter_complex") + 1];

  assert.match(graph, /scale=1080:1920:force_original_aspect_ratio=decrease/);
  assert.match(graph, /colorchannelmixer=aa=0\.50,rotate=1\.57080/);
  assert.match(graph, /color=c=0x112233:s=1080x1920/);
  assert.match(graph, /overlay=x=\(W-w\)\/2\+108:y=\(H-h\)\/2-96/);
  assert.match(graph, /lutrgb=r=68:g=85:b=102,gblur=sigma=4/);
  assert.match(graph, /blend=all_mode=screen/);
  assert.match(graph, /crop=1080:1920/);
});

test("adds audio-reactive waveform and spectrum overlays from music", () => {
  const audioClips = [{ path: "music.mp3", start: 0, end: 5, timelineStart: 0 }];
  const makeGraph = (visualizer) => {
    const args = buildExportArgs(
      [{ type: "image", path: "cover.png", start: 0, end: 5 }],
      [false],
      "sequence.mp4",
      audioClips,
      visualizer
    );
    return args[args.indexOf("-filter_complex") + 1];
  };
  const waveformGraph = makeGraph("waveform");
  const spectrumGraph = makeGraph("spectrum");

  assert.match(waveformGraph, /showwaves=/);
  assert.match(spectrumGraph, /showspectrum=/);
  assert.match(waveformGraph, /overlay=x=0:y=H-h-24:shortest=1\[outvideo\]/);
  assert.match(waveformGraph, /amix=inputs=2:duration=first:dropout_transition=0\[outmix\]/);
  assert.throws(
    () => buildExportArgs([{ path: "clip.mp4", start: 0, end: 1 }], [false], "out.mp4", [], "waveform"),
    /at least one music clip/
  );
});

test("rejects empty or invalid timeline clips", () => {
  assert.throws(() => buildExportArgs([], [], "out.mp4"), /at least one video clip/);
  assert.throws(
    () => buildExportArgs([{ path: "bad.mp4", start: 2, end: 2 }], [false], "out.mp4"),
    /invalid media or trim points/
  );
});

test("rejects invalid background audio timing", () => {
  assert.throws(
    () => buildExportArgs(
      [{ path: "clip.mp4", start: 0, end: 1 }],
      [false],
      "out.mp4",
      [{ path: "music.mp3", start: 0, end: 1, timelineStart: -1 }]
    ),
    /invalid media or timing/
  );
});
