# Ding Design System (`design/DESIGN.md`)

> Canonical brand, color, typography, and interface contract for Ding (`ding.ing`), preserving the official October 10, 2026 fire-alarm bell identity and `tokens.css` foundation for Ding `0.16.0`.

---

## 1. Product Voice & Vocabulary

- Use **Ding** in prose and `ding.ing` for the edge service and domain.
- Lead with the verifiable human-in-the-loop chain: **Request → Scrub → Decide → Resume**.
- State exactly what happened, what evidence was scrubbed, and what the human or caller can do next.
- Use consistent terms across website, CLI, MCP, PWA, and Slack: **gate**, **notification**, **decision**, **receipt**, **channel**, **exit code**.
- Never fabricate benchmarks, fake production screenshots, or advertise unpublished install commands. Illustrative previews must be labeled explicitly as interactive demos.

---

## 2. Official Color Palette (`design/tokens.css`)

`design/tokens.css` is the single source of truth for warm light and graphite dark surfaces, green actions, text, spacing, and semantic statuses.

| Role | Token | Light | Dark | Required Use |
| --- | --- | --- | --- | --- |
| Original Ding green | `--ding-green` | `#7EE787` | `#7EE787` | Unchanged official bell fill, primary action button fills, dark-theme links |
| Primary button ink | `--ding-on-brand` | `#17251C` | `#17251C` | Text on `#7EE787` green buttons (10.4:1 contrast). Never use bright `#7EE787` as small text on ivory |
| Warm ivory canvas | `--ding-bg` | `#F7F6F2` | `#171C19` | Light page canvas and light logo backing (`--ding-logo-surface: #F7F6F2`) |
| Elevated surface | `--ding-surface` | `#FFFFFF` | `#202722` | Cards, panels, interactive demos |
| Subtle surface | `--ding-subtle` | `#EEEEE7` | `#29312B` | Quiet code surfaces, chips, secondary controls |
| Graphite ink | `--ding-text` | `#222B25` | `#F0F1E9` | Primary copy and headings |
| Muted ink | `--ding-muted` | `#62695F` | `#ACB6AB` | Secondary descriptions, metadata, code comments |
| Border | `--ding-border` | `#D9DDD2` | `#3B473C` | Hairline 1 px dividers and panel frames |
| Pine / readable brand | `--ding-brand` | `#246239` | `#7EE787` | Readable links, headline emphasis, and code values |
| Soft violet surround | `--ding-violet-soft` | `#ECE5F3` | `#332C40` | Marketing product surround, selection tint, informational pills |
| Violet ink | `--ding-violet` | `#68538B` | `#C2ADDF` | Code keys, informational & unknown labels |
| Amber pending | `--ding-attention` | `#80530F` | `#EBBC74` | Pending gates, queued states, code numbers (always labeled) |
| Coral failure/denied | `--ding-incident` | `#A33C33` | `#F0A398` | Denied, timed-out, or failed states (always labeled) |

### Semantic Status & Code Highlighting
- **Always pair semantic color with text or icon labels**—never color alone.
- **Statuses:** Pending/Waiting = Amber; Approved/Delivered = Green; Denied/Timed Out/Error = Coral; Canceled/Paused = Muted neutral; Unknown/Meta = Violet.
- **Navigation selection** uses a neutral surface—never green—so navigation never implies health or approval.
- **Code syntax palette:** Keys = `--ding-code-key` (violet), Values = `--ding-code-value` (pine/green), Numbers = `--ding-code-number` (amber), Comments = `--ding-code-comment` (muted).

---

## 3. Official Bell Artwork (`design/assets/`)

- **`design/assets/mark.svg`** (`434 × 429`) is the canonical scalable fire-alarm bell mark. The full green circle (`#7EE787`) MUST remain **in front of** the gray mounting rectangle—never restore older snapshots with reversed draw order.
- Keep the bell mark on a small warm ivory backing (`--ding-logo-surface: #F7F6F2`) in dark navigation and dark cards so its `#2B2B2B` stroke stays crisp.
- Semantic notification bell variants retain identical geometry, outlines, and draw order; only the bell fill changes:
  - **Green (`mark.svg`, `#7EE787`)**: Approved / delivered / brand identity.
  - **Yellow (`bell-yellow.svg`, `#E7E37E`)**: Pending gate / attention required / warning.
  - **Red (`bell-red.svg`, `#E77E7E`)**: Denied / fail-closed timeout / error.

---

## 4. Typography, Spacing & Accessibility

- **Fonts:** System sans-serif (`--ding-font: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`) and system monospace (`--ding-mono: "SFMono-Regular", Consolas, "Liberation Mono", monospace`). Zero external web-font requests.
- **Type scale:** Public body text `>= 16px` (`17px/1.65` default on marketing pages); product UI views `>= 14px`. Tight display tracking (`-0.03em` to `-0.04em`), weight `600`.
- **Spacing scale:** Strict `4 / 8 / 12 / 16 / 24 / 32px` increments (section rhythm `64 / 88 / 120px`).
- **Radii:** Controls `6px`, cards `10px`, panels `12px`.
- **Accessibility & motion:** Visible `:focus-visible` outline (`2px solid var(--ding-focus)`, `3px` offset), skip link on public pages, explicit light/dark/system toggle, and `@media (prefers-reduced-motion: reduce)` disabling all transitions/animations.
