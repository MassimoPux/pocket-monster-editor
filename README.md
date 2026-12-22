# Pocket monster editor

Map painter and game maker for a monster-collecting RPG. Stage 1: paint and walk.

- `npm install`, then `npm run dev` to work on it, `npm test` for the tests, `npm run build` for `dist/`.
- `npm run art` redraws the placeholder sprites (needs Python with Pillow).
- `src/model.ts` project format, `src/rules.ts` walking and painting rules, `src/fit.ts` import size checks,
  `src/cloud.ts` sync between devices, `src/game/scene.ts` the Phaser game, `src/ui/` the editor screens.
- `npm run site` builds into `docs/`, which GitHub Pages serves (Settings > Pages > branch `main`, folder `/docs`).
  There it saves to the browser only, and works offline after the first visit. Move projects with backup files.
- The same build also runs as a Claude artifact that declares `db`, `user`, `downloads` and `ui`; that adds sync.
- Saved projects must keep loading: change the format in `model.ts` only with a conversion for older data.
