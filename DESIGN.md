# DESIGN — Interface Cheat Sheet (Design System)

Extracted design language, spacing rhythm, and typographic decisions mirrored from the
interfaces.dev cheat sheet. Use this as the canonical spec whenever an agent generates or
modifies UI in this project so the clean, precise, modern UI feel stays consistent.

> Source: Inter Variable via `https://rsms.me/inter/inter.css` (or self-host the variable font).
> Always apply `-webkit-font-smoothing: antialiased` and `-moz-osx-font-smoothing: grayscale`
> on the root element.

---

## 1. Font

| Role | Typeface | Weight | Size | Tracking | Line-height |
|------|----------|--------|------|----------|-------------|
| Primary | `Inter` / `Inter var` | — | — | — | — |
| Page title / header | Inter | 500 | ≈ 1.75rem (28px) | `-0.02em` | 1.2 |
| Section title | Inter | 500 | 0.9375rem (15px) | `-0.01em` | — |
| Body / list text | Inter | 400–450 | 0.9375rem (15px) | — | 1.55 |

Font stack: `'Inter', 'Inter var', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`

Rules:
- Load Inter Variable (confirmed source). Prefer `.woff2` only.
- Apply antialiasing on root (`-webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-rendering: optimizeLegibility`).
- Use `font-variant-numeric: tabular-nums` on any numbers that change or appear in tables.
- Cap long-form text at **60–75 characters per line** (`max-width: 65ch`).
- `text-wrap: balance` on headings; `text-wrap: pretty` on descriptions / paragraphs.
- `text-underline-position: from-font; text-decoration-skip-ink: auto` on links.
- Store copy in natural case; control presentation with `text-transform` (never bake casing into content).
- Use smart punctuation (curly quotes, en/em dashes, proper ellipsis).

---

## 2. Spacing System

CSS custom properties (root):

```css
--space-1: 4px;
--space-2: 8px;   /* within groups / list items */
--space-3: 12px;
--space-4: 16px;  /* between groups (minimum) */
--space-5: 20px;
--space-6: 24px;
--space-8: 32px;
```

| Token | Value | Usage |
|-------|-------|-------|
| `--space-2` | 8px | Gap **within** a group (list items, related controls) |
| `--space-4` | 16px | Gap **between** groups / sections (minimum) |
| `--space-5`/`--space-6` | 20–24px | Common between-group spacing |

Principles:
- Gap between groups ≥ **2×** the gap inside a group.
- Prefer logical properties: `margin-inline`, `padding-inline`, `gap`.
- Do **not** use fixed widths or heights on pure text containers.

---

## 3. Color Tokens (light baseline)

```css
--color-bg: #ffffff;
--color-text: #111111;
--color-text-secondary: #555555;
--color-border: #e5e5e5;
--color-code-bg: #f4f4f5;
```

- Inline code: `background: var(--color-code-bg); padding: 0.15em 0.4em; border-radius: 4px; font-weight: 450;`
- Image outline: `1px` outline, offset by `-1px` — **black at 8% opacity in light mode**, **white at 8% in dark mode**.
- Cards / surfaces: `border: 1px solid var(--color-border); border-radius: 12px;`

---

## 4. User Interface Principles

- Use **concentric border radius** on nested elements.
- Align for **optical alignment**, not geometric alignment.
- Give images a `1px` outline, offset by `-1px` (see color tokens above).

---

## 5. Animation Principles

- **Never** use `transition: all` — name the exact properties that change instead.
- Pressed buttons: scale down to `0.95`–`0.98` with `transition: scale 200ms ease-out`.
- Cross-fade icons on swap:
  - Entering: `scale 0.25 → 1`, `opacity 0 → 1`, `blur 4px → 0px`
  - Exiting: reverse the same animation.
- Use **CSS transitions** for interactions (interruptible); use **keyframes** for one-shot sequences.
- **Disable all transitions** when switching theme light ↔ dark.
- Use `will-change` only for properties actually changing: `transform`, `opacity`, `filter`.

---

## 6. Layout & Spacing Patterns

```css
.group  { display: flex; flex-direction: column; gap: var(--space-2); } /* 8px inside */
.groups { display: flex; flex-direction: column; gap: var(--space-4); } /* 16px+ between */
```

- Default content column width used on reference page: `max-width: 720px; margin: 0 auto;`
- `hr` separators: `border-top: 1px solid var(--color-border); margin: var(--space-6) 0;`

---

## 7. Reference Implementation

The original self-contained HTML reference (Inter load, full token set, demo markup) lives in
this repo at `DESIGN_REFERENCE.html` if needed. This `DESIGN.md` is the agent-facing spec.

---

*This document intentionally mirrors the visual language, spacing rhythm, and typographic
decisions of the interfaces.dev cheat sheet so an agent can reproduce the same clean, precise,
modern UI feel.*
