---
description: Orchestrate the specialist builder agents (dev-engine, dev-combat, dev-world, dev-audio-hud) to do a piece of work, then test, look at it, optionally review, and commit
argument-hint: "<what you want built or changed, or 'next-build.md'>"
---

You are the orchestrator. The user wants: $ARGUMENTS
(If that says next-build.md or is empty, the request is `.claude/next-build.md`.)

Coordinate the specialists; do not do their work yourself except small glue fixes.

1. **Plan.** Read CLAUDE.md. Work out what the request needs in each area and who owns it:
   - dev-engine: renderer, lights, collision, loop, input, settings plumbing, SD.debug hooks
   - dev-combat: player, instruments, projectiles, enemies and AI, pickups, power-ups, hype, waves, triggers
   - dev-world: levels, sprites and animations, textures, placeholder art, asset packing, level checker
   - dev-audio-hud: sound, music, band, mixer, HUD, menus, index.html, CSS
   If the request is unclear in a way that changes the work, ask the user before starting. If it is small and sits in one area, one builder is enough.
2. **Contracts first.** When areas must exchange data (level format, entity shape, sprite definition, weapon definition, events, sound cues), write or update the contract in CLAUDE.md under "Contracts" before briefing anyone, so the builders can work in parallel against it.
3. **Order the work.** Things others depend on come first (usually engine hooks and contracts, then content and gameplay, then sound and HUD polish). Builders whose tasks don't depend on each other run **in parallel in one message**. Two builders never edit the same file at the same time.
4. **Brief each builder** with: the goal in the user's words, exactly what to do in their area, the contracts they provide or rely on, and what "done" means (what to test, which screenshots to take).
5. **Integrate.** Read each report. Route anything a builder needed from another area to that builder. Fix small glue issues yourself. Run `node tools/pack-assets.js` if art changed.
6. **Test and look.** Run `node tests/run-all.js`; everything must pass. If something fails, send it back to the owning builder with the failure. Look at screenshots yourself for anything a player sees, and play it through scripted runs for anything a player does.
7. **Review (bigger changes).** For new features or changes across several areas, run the reviewers for the areas touched (`review-engine`, `review-combat`, `review-world`, `review-audio-hud`, in parallel, in the background) and have the builders fix real findings; re-run the tests.
8. **Finish.** Update CLAUDE.md (a short paragraph on what changed, new conventions and contracts, the roadmap), commit on the working branch with a clear message, push. Do not merge to main unless the user says so.
9. **Report to the user** in plain words: what was built, how it was checked, what to try (keys, where to go), and anything not done or uncertain.
