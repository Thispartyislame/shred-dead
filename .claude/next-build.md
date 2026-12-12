# Next /build: build 2 — better graphics with Blender

Status: **in progress** (2026-12-11).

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
