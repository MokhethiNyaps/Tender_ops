# One step. Then another.

A 25-second vertical (1080×1920, 9:16) animated short.

A small stick figure with a red scarf and a lantern stands at the foot of a vast
moonlit stone staircase. The climb looks impossible. He lifts the lantern, sees
one step, and takes it — then another, and another, until he is standing on the
landing with the warm doorway ahead of him.

No voiceover, no dialogue, no vocals in the music. The only text is the closing
line: **One step. Then another.**

- **Deliverable:** `out/the-next-step.mp4` — 25.0 s, 1080×1920, 30 fps, H.264 + AAC stereo.
- Poster frame: `out/poster.png`
- Contact sheet (one frame every 0.83 s): `out/contact_sheet.png`

## Beats

| Time | Beat |
| --- | --- |
| 0–5 s | Stands at the bottom of the stairs, lantern held low. Looks up at the doorway far above; shoulders drop. The flight reads as enormous. |
| 5–9 s | Looks down; the lantern lights the first step. His eyes settle on that one step and his posture focuses. |
| 9–14 s | Climbs the first step: weight shift, a wobble, balance found. A small smile. The camera holds long enough for it to register. |
| 14–21 s | Climbs several more steps with growing confidence. The camera tracks alongside; lantern light travels across the stone, the scarf trails. |
| 21–25 s | Pauses on the landing, looks back down the flight, smiles, and turns toward the doorway. Title fades in. |

## Sound

Everything is synthesised from scratch in `src/audio.js` (48 kHz stereo, no samples,
no vocals): a felt-piano motif, warm detuned pads, bowed-string swells, a soft bass
pulse, room shimmer, plus a stone footstep on every plant in the choreography
(taken from the same `PLANTS` list that drives the animation, so picture and sound
cannot drift apart) and quiet cloth rustles on the weight shifts. A short
Schroeder reverb and a gentle bus stage glue it together.

The score moves from a sparse D major pad into a rising arpeggio and melody as he
climbs, then resolves on a warm sustained chord on the landing.

## How it is made

Nothing is hand-drawn frame by frame: the film is a tiny 3D-ish renderer written
against the Canvas 2D API. The hall is painted once into layered parallax
canvases, the stairs are drawn as real geometry with per-step shading, and the
character is a small 2-bone IK rig driven by a hand-authored timeline.

```
src/
  util.js        easing, lerp/smoothstep, rng, fbm noise, keyframe track/spline, 2-bone IK
  textures.js    grain, fibre, glow, light pools, shafts, masonry, arch paths
  camera.js      1080×1920 stage + camera transform
  hall.js        the stone hall: far wall, moon window, banners, stairs, landing, lantern light
  character.js   the rig: IK solve, limb inking, face, scarf physics, lantern
  timeline.js    the performance: poseAt(t), footfalls, hip spring, camera, light, title alpha
  audio.js       the score, footsteps and cloth
  render.js      compositing (depth haze, motes, bloom, vignette, grade, grain, title) and the drivers
  crop.js        small helper for inspecting regions of a still
out/             rendered deliverable
```

Key technique notes:

- **Feet are planted, not interpolated.** Each step has a plant time and a tread;
  while a foot is in stance it is pinned to that tread, and during the swing it
  arcs to the next one. Contact is therefore exact.
- **The hips follow the support.** Both feet carry weight during double support;
  the support weights ramp in after a plant and out before a lift. The raw hip
  target is then run through a critically-damped spring (offline, 1/240 s table)
  so weight transfer reads as a body shifting mass rather than a sliding offset.
- **The camera does the acting.** A wide, low, slightly canted opening shot makes
  the flight look tall; the lens then creeps in as he notices the first step and
  travels with him during the climb, ending behind his shoulder at the door.
- **Light is the second character.** The lantern's warm pool is drawn under and
  in front of him on the treads, and the doorway glow grows as he approaches.

## Rebuilding

```bash
npm install                                  # needs NODE_EXTRA_CA_CERTS in some sandboxes
npm run build                                # score + 750 frames + mux  (~2.5 min)
node src/render.js --stills 3,9.5,16,22.8    # quick look at individual frames
```

Requires Node 18+. The only dependencies are `@napi-rs/canvas` (drawing) and
`@ffmpeg-installer/ffmpeg` (encoding).
