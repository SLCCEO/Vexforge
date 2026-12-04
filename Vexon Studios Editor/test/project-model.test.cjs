const assert = require("node:assert/strict");
const test = require("node:test");
const { clipAtTime, normalizeProject, reorderClips, sequenceDuration, VERSION } = require("../src/project-model.js");

const legacyProject = {
  format: "vexforge-project",
  version: 3,
  name: "Saved edit",
  assets: [
    { id: "video-asset", path: "video.mp4", name: "video.mp4", type: "video", duration: 10 },
    { id: "image-asset", path: "image.png", name: "image.png", type: "image", duration: 3600 }
  ],
  clips: [
    { id: "video-clip", assetId: "video-asset", start: 0, end: 4 },
    { id: "image-clip", assetId: "image-asset", start: 0, end: 5, scale: 125 }
  ]
};

test("migrates saved clip order, preview selection, and defaults into project version 4", () => {
  const project = normalizeProject(legacyProject);

  assert.equal(project.version, VERSION);
  assert.equal(project.aspectRatio, "16:9");
  assert.equal(project.selectedClipId, "video-clip");
  assert.deepEqual(project.clips.map((clip) => [clip.id, clip.timelineStart]), [
    ["video-clip", 0],
    ["image-clip", 4]
  ]);
  assert.equal(project.clips[1].scale, 125);
  assert.equal(project.clips[0].opacity, 100);
});

test("reorders visual clips and persists their new positions", () => {
  const clips = normalizeProject(legacyProject).clips;
  const moved = reorderClips(clips, "image-clip", 0);

  assert.deepEqual(moved.map((clip) => [clip.id, clip.timelineStart]), [
    ["image-clip", 0],
    ["video-clip", 5]
  ]);
});

test("resolves preview clips at timeline boundaries and includes the longer audio track", () => {
  const project = normalizeProject(legacyProject);
  const audioClips = [
    { id: "music", assetId: "music", start: 0, end: 12, timelineStart: 0 }
  ];

  assert.equal(clipAtTime(project.clips, 3.99).id, "video-clip");
  assert.equal(clipAtTime(project.clips, 4).id, "image-clip");
  assert.equal(clipAtTime(project.clips, 9), null);
  assert.equal(clipAtTime(project.clips, -1), null);
  assert.equal(sequenceDuration(project.clips, audioClips), 12);
});

test("round-trips aspect ratio, selected preview, and compositing controls", () => {
  const saved = normalizeProject({
    ...legacyProject,
    version: VERSION,
    aspectRatio: "9:16",
    selectedClipId: "image-clip",
    clips: [
      legacyProject.clips[0],
      {
        ...legacyProject.clips[1],
        x: 12,
        y: -8,
        rotation: 23,
        opacity: 72,
        blendMode: "screen",
        backgroundEnabled: true,
        backgroundColor: "#123456",
        shadowEnabled: true,
        shadowColor: "#654321",
        shadowBlur: 9,
        shadowX: 3,
        shadowY: 6
      }
    ]
  });
  const reopened = normalizeProject(JSON.parse(JSON.stringify(saved)));
  const clip = reopened.clips.find((item) => item.id === "image-clip");

  assert.equal(reopened.aspectRatio, "9:16");
  assert.equal(reopened.selectedClipId, "image-clip");
  assert.deepEqual(
    [clip.x, clip.y, clip.scale, clip.rotation, clip.opacity, clip.blendMode, clip.backgroundColor, clip.shadowBlur],
    [12, -8, 125, 23, 72, "screen", "#123456", 9]
  );
});

test("rejects unsupported aspect ratios and invalid compositing values", () => {
  assert.throws(() => normalizeProject({ ...legacyProject, aspectRatio: "4:3" }), /aspect ratio/);
  assert.throws(() => normalizeProject({
    ...legacyProject,
    clips: [{ ...legacyProject.clips[0], opacity: 101 }]
  }), /transform or compositing/);
});
