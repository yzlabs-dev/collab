# U10 — Theme switcher UI and accent presets (SHOULD)

**Depends on:** U01, U03 · **Docs:** `docs/UI_DESIGN_SYSTEM.md` §2

## Goal
Users can choose Dark, Light or System with a visual picker, and optionally an accent colour. Every screen must still pass contrast in all combinations.

## Scope
- `Settings → Appearance` page (add to settings nav): 
  - **Theme picker:** three preview tiles (Dark, Light, System). Each tile is a miniature mock of the app (sidebar strip, message lines, accent button) rendered with that theme's tokens, so the person sees what they get. Radio-group semantics (`role="radiogroup"`, arrow keys, `aria-checked`), selected tile has the accent outline. System tile is split diagonally between dark and light.
  - **Accent presets:** Indigo (default), Blue, Teal, Green, Orange, Rose, Violet as round swatches (radio group). Each preset defines `accent`, `accent-hover`, `accent-fg`, `accent-soft`, `focus` for both themes in `lib/styles/accents.css` using `:root[data-accent='teal'][data-theme='dark'] { … }` selectors.
  - **Density** is out of scope.
- The avatar menu theme items (U03) and this page share the same store. Add `accent` to the theme store (`theme.svelte.ts`), persisted in `localStorage('accent')`, applied as `data-accent` by the inline script in `app.html` before first paint (no flash).
- Every accent value must pass the contrast rules: `accent-fg` on `surface`/`bg` ≥ 4.5, white-ish `accent-fg-on` text on `accent` ≥ 4.5, `focus` on `bg`/`surface` ≥ 3, `accent-soft` text pairs as in §2.3. Extend `tokens-contrast.test.ts` to loop over all presets and both themes. Compute candidate values with a script and adjust until they pass; do not guess.
- Storage is per device only (no API, no database changes). State that in the UI hint: "Saved on this device".
- `forced-colors` mode and `prefers-contrast: more` keep working (accent ignored in forced colors).

## Acceptance criteria
- Changing theme or accent updates the whole app instantly with no reload and no flash on reload. `<meta name="theme-color">` follows.
- Screenshots of `settings-appearance` in both themes, and `board` with two non-default accents in both themes, show no illegible text or invisible focus rings.
- Contrast test covers all presets × both themes and passes. Unit tests for the store and the radiogroup keyboard behaviour. Axe clean.
