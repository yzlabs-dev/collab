# U02 — UI primitives refresh

**Depends on:** U01 · **Docs:** `docs/UI_DESIGN_SYSTEM.md` §4.2, §5, §6, §9

## Goal
Every shared primitive follows the design system recipes, so screens built from them look consistent. Remove hand-rolled button markup.

## Scope
- Restyle components in `apps/web/src/lib/components/ui/`: `Button`, `IconButton`, `Input`, `Textarea`, `Dialog`, `Sheet`, `DropdownMenu`, `Tooltip`, `Avatar`, `Badge`, `Tabs`, `Skeleton`, `Toast`, `EmptyState`, `ProgressBar`, `FolderTree` (visual only, behaviour untouched; full redesign is U07).
- **Keep every component's props API** and keep their tests passing (`apps/web/tests/button.test.ts`, `dialog.test.ts`, etc.). Where a recipe needs new props, add them with defaults that preserve current behaviour (for example `Button` variants `primary | secondary | ghost | danger | icon`, sizes `sm | md | lg`).
- Add new primitives: `Select` (styled native `<select>` wrapper is fine), `Popover` (bits-ui based), `Kbd`, `Separator`, `SectionHeader` (title + optional trailing action slot), `ListRow` (selected indicator, hover, `aria-current`), `Spinner`, `Switch` and `Checkbox` if not present (custom 18px box with the `border-border` outline, accent fill when checked).
- Size variants and `coarse:` variants exactly per `UI_DESIGN_SYSTEM.md` §4.2.
- Visual reference: read the current shadcn-svelte documentation for button, input, dialog, dropdown-menu, tabs, tooltip, sheet, popover, select. Use it as a **structural and visual reference only**. Do not run its CLI into this repo and do not add its dependencies beyond what is already installed (bits-ui, lucide-svelte, tailwind). Express everything with our token utilities.
- Replace raw hand-styled buttons (`grep -rn "inline-flex min-h-" apps/web/src --include=*.svelte`, 26 hits at last count) with `<Button>` or `<IconButton>` in all files.
- Dialog on mobile (`< lg`) renders as a bottom sheet when it contains a form (prop `mobileSheet`, default true for dialogs with inputs; keep focus trapping and `Esc`).
- Avatar presence dot and size options per §6. Initials fallback uses neutral tokens.
- Add a hidden dev page `/dev/ui` that renders every primitive in every variant and state (only when `import.meta.env.DEV`; make sure it is excluded from the production build and from the route list the a11y suite walks). `pnpm ui:shots` captures it as screen `ui-primitives`.

## Acceptance criteria
- All existing web unit tests pass. New tests cover new variants (render + a11y role/name) and `Select`, `Popover`, `Kbd`.
- `grep -rn "inline-flex min-h-" apps/web/src` returns nothing outside `components/ui/`.
- `/dev/ui` screenshots show consistent buttons, fields, menus, tabs in both themes. The agent reviewed them.
- Focus rings are visible on every primitive in both themes.
- One filled primary button per example group. No border on card-like primitives.
