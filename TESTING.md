# Testing — Clean Scan v1.0.0

## Automated checks (run in the scaffold)

```bash
npm run typecheck   # tsc --noEmit, strict — must be 0 errors
npm test            # jest (jest-expo preset)
```

**Status at scaffold handover:** `npm run typecheck` passes with 0 errors.
`npm test` runs with **no test files yet** (exit code 0, "No tests found")
— the engine/UI agents own the first real tests. Do not add a test that
asserts a fake enhancement success; every enhancement test must run the
real engine on a real image fixture and assert on the real output file
(dimensions, file size > 0, valid JPEG magic bytes).

### Tests to add (engine agent)

- `__tests__/enhance.test.ts` — run the real engine on a small fixture
  image (e.g. 400×400 JPEG with a shadowed corner): output file exists,
  same dimensions, valid JPEG, output differs from input bytes.
- `__tests__/imageIo.test.ts` — decode/encode round-trip preserves
  dimensions; oversized input is scaled to `maxOutputDimension`.
- `__tests__/historyStore.test.ts` — add/list/remove/clear round-trips
  through AsyncStorage (mocked in jest).

### Tests to add (UI agent)

- Navigation smoke test: Splash → Home with onboarding seen.
- Enhance screen: changing a slider updates settings; pressing Clean
  calls the engine once and navigates to Result only on real success.

## Manual QA checklist (on a real device)

1. **First run:** Splash → Onboarding → Home. Kill and relaunch:
   Splash → Home directly.
2. **Gallery pick:** Home → Scan → pick a photo → Crop → Enhance →
   Result. Result shows before/after, dimensions and file size.
3. **Camera:** Scan → take a photo of a document with a visible shadow
   → cleaned result visibly reduces the shadow.
4. **Sliders/presets:** each preset changes the result; "Remove
   Shadows" and "Deblur" produce visibly different outputs.
5. **Save/share:** save to gallery appears in Photos; share sheet opens.
6. **History:** cleaned image appears in History; delete removes it
   (and its file); clear removes all.
7. **Settings:** theme light/dark/system applies immediately; output
   quality and max dimension are respected on the next clean.
8. **Permissions denied:** deny camera/gallery — app shows a clear
   message, does not crash, and offers to retry.
9. **Large image:** a 4000px photo is scaled to the max dimension and
   still cleans without crashing.
10. **Dark mode:** all screens readable; no white-on-white or
    black-on-black text.

## Known limits to verify honestly

- Heavy blur cannot be fully recovered — verify the Result screen never
  claims otherwise.
- Progress during cleaning must track the engine's real stages
  (`ProcessingStage`), never a timer.
