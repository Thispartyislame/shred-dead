# Next /build: build 2 — better graphics with Blender

Status: **built 2026-12-12, waiting for Steve's playtest** (see CLAUDE.md "Build history"). Next: build 3 (campaign systems, design/campaign.md).

## What the user asked for (their words, lightly tidied)

"Review this, try to make the graphics better. The guitar is at the wrong angle. You would be looking at it like
you hold it. From the back. Feel free to start bringing Blender in to upgrade the art. I plan on making this
multi level with a skill tree and a story mode."

## Goal of this build

A clear visual step up, still "better than Doom, not full 3D", chunky pixels, goofy:
1. Blender pipeline for characters, props and the first-person instruments (CLAUDE.md "Blender pipeline").
2. Normal-mapped lighting on sprites, textures and the view model, so coloured lights shape everything (C6, C9).
3. First-person instruments held correctly (C6 weapons wording): looking down over the body, neck up-left, hands
   in playing position; fire = strum with string glow, bash = a swing with the body.
4. Multi-page atlases so art can grow (and more levels later) (C6).
The multi-level / skill tree / story mode plan is recorded in the roadmap; it gets its own design pass and build.

## Done means
- Before/after screenshots at the same spots (stage, dance floor with enemies, bar, boss) show a clear improvement.
- Every character, prop and the three instruments come from Blender (or are kept from build 1 where Blender was
  not better, with a reason), with normal maps.
- Full suite passes; new tests for multi-page atlases, normal-map lighting direction, view-model draw.
- Re-rendering everything takes a practical time on 2 CPU cores (report it); Steve can open each `.blend`.

## Mid-build change (Steve, 2026-12-11 23:26)
"Import the ideas from my Parole or Perish graphics prompt to look better and be more realistic but still be a
browser game." Decisions: **full HD pre-rendered** (no pixel art: 1280x720 default, smooth filtering, HDR, AgX,
bloom, PBR normal + roughness), and **both** for characters: agents build the best procedural realistic versions
now, and the pipeline accepts Steve's MPFB2/Mixamo .blend files to replace them. See CLAUDE.md "The look" and
"Art bible". Done means adds: the art passes the silhouette test and the value rule in the club; memory budget
(~384 MB GPU, ~60 MB on disk) reported by the packer; HUD readable at 1280x720 and 1920x1080.
