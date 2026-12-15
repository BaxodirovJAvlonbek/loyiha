---
name: HotelOS
description: A calm boutique-hotel reception workspace with clear guest and room relationships.
colors:
  primary: "#234d72"
  primary-hover: "#183b5a"
  rail: "#173147"
  navigation-active: "#345872"
  navigation-hover: "#24465e"
  brass: "#9a783c"
  brass-selection: "#c5aa77"
  background: "#f3f2ee"
  foreground: "#1b3046"
  surface: "#fff"
  muted: "#526477"
  border: "#dbe1e5"
  focus: "#466c91"
  field-border: "#c5d0d9"
  field-label: "#354d61"
  table-heading: "#f5f7f7"
  table-heading-text: "#3d5367"
  table-hover: "#f8fafb"
  outline-border: "#bdcbd5"
  outline-text: "#294b68"
  ghost-text: "#345675"
  action-hover: "#edf3f6"
  occupied-background: "#e2ecf5"
  occupied-text: "#214b70"
  ready-background: "#e7f2ec"
  ready-text: "#245d43"
  dirty-background: "#f7edda"
  dirty-text: "#74521d"
  error-text: "#a02e25"
typography:
  headline:
    fontFamily: '"Segoe UI", Arial, Helvetica, sans-serif'
    fontSize: "30px"
    fontWeight: 650
    lineHeight: 1.25
    letterSpacing: "-.025em"
  title:
    fontFamily: '"Segoe UI", Arial, Helvetica, sans-serif'
    fontSize: "20px"
    fontWeight: 650
    lineHeight: 1.6
    letterSpacing: "-.015em"
  body:
    fontFamily: '"Segoe UI", Arial, Helvetica, sans-serif'
    fontSize: "14px"
    lineHeight: 1.6
  label:
    fontFamily: '"Segoe UI", Arial, Helvetica, sans-serif'
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.6
  table:
    fontFamily: '"Segoe UI", Arial, Helvetica, sans-serif'
    fontSize: "13px"
    lineHeight: 1.65
  status:
    fontFamily: '"Segoe UI", Arial, Helvetica, sans-serif'
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1.6
rounded:
  status: "6px"
  control: "9px"
  navigation: "10px"
  surface: "14px"
  login: "16px"
spacing:
  icon-gap: "8px"
  compact-gap: "12px"
  form-column-gap: "16px"
  card-gap: "18px"
  form-row-gap: "20px"
  form-stack: "22px"
  toolbar: "24px"
  section: "28px"
  workspace: "36px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
    typography: "{typography.label}"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-outline:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.outline-text}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
    typography: "{typography.label}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ghost-text}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
    typography: "{typography.label}"
  field:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "11px 12px"
  navigation-active:
    backgroundColor: "{colors.navigation-active}"
    textColor: "{colors.surface}"
    rounded: "{rounded.navigation}"
    padding: "11px 13px"
  workspace:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.surface}"
  room-card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.surface}"
    padding: "20px"
  status-ready:
    backgroundColor: "{colors.ready-background}"
    textColor: "{colors.ready-text}"
    rounded: "{rounded.status}"
    padding: "4px 9px"
    typography: "{typography.status}"
---

# Design System: HotelOS

## Overview

HotelOS uses the owner-selected boutique-hotel direction: deep slate-blue navigation, warm limestone ground, white work surfaces and restrained brass detail. Readable system typography and generous separation support reception work across the guest register, rooms, stays, checkout, payments, housekeeping, documents, settings and audit history.

The recognizable navigation and guest-register entry remain the organizing structure. Guest-to-room relationships must remain easy to find. Artwork supports login and dashboard orientation; operational screens give space to real records and clear actions.

**Key Characteristics:**
- Quiet blue and warm neutral contrast.
- Rounded work surfaces with soft offset elevation.
- Explicit labels, keyboard focus and text-based room states.
- Brief feedback motion with reduced-motion support.

This is a code-extracted snapshot, not an approved visual comp. The owner-pinned direction in PRODUCT.md and `.impeccable/surfaces/hotel-redesign.md` supplies the descriptive language; no new named metaphor or hotel identity is asserted. Source order is `globals.css`, `hotel.css`, `phase3.css` through `phase6.css`, then `premium.css` in `apps/web/src/app/layout.tsx`. The final stylesheet overrides shared presentation while earlier files still supply component structure and specialist statuses.

## Colors

### Primary

Slate blue carries primary actions. The darker rail anchors navigation; a lighter blue selection and brass underline mark the active destination. Brass stays a detail in navigation and KPI icons, with white reserved for strong contrast on dark surfaces.

### Neutral

Warm limestone is the application ground. White workspaces, muted secondary text and cool fine borders separate operational information. Table headings use a pale neutral fill, with a subtle row hover state. The focus token is an explicit visible outline rather than a color-only action cue.

### Semantic states

Occupied rooms use pale blue with blue text; vacant and clean rooms use pale green with green text; dirty rooms use warm amber with brown text. These states retain their own readable Uzbek labels. Payment and housekeeping statuses additionally retain the source-specific semantic colors from `phase3.css` and `phase4.css`; do not substitute a room state for a payment or task state.

**The State Separation Rule.** Occupancy, cleanliness and room category are independent information. Keep their labels separate even when two states share a fill.

## Typography

Use the system sans stack in the frontmatter. There is no bundled display face. Main headings use a slightly tightened, medium-bold treatment; body and controls remain compact enough for daily reception work.

The desktop page headline uses the headline token and changes to 27px below 760px. Section titles use the title token; drawer titles use 22px. Body copy uses the body token, with explanatory copy capped at 75ch where implemented and helpers at 70ch. Table cells use the table token; table headings are 12px and weight 650. KPI values use 32px, weight 650, tabular numerals and a 1.25 line height. The login wordmark is 50px on desktop and 34px on mobile; this is a login-specific display treatment, not a general heading scale.

**The Working Type Rule.** Preserve readable Uzbek Latin labels and integer UZS values; use tabular numerals for recurring metric comparisons.

## Layout

The desktop shell uses a 244px navigation column and a flexible content column. Content has a 1600px maximum width and 36px padding. The top bar is at least 82px high. Workspaces clip their contents, while table wrappers provide horizontal scrolling rather than compressing operational columns.

At 1150px and below, the rail becomes 216px, content padding becomes 28px by 24px and KPIs use three columns. The older 1100px rule also tightens some filters and the top bar. At 760px and below, the rail is hidden until the menu opens; its links use two columns. Content padding becomes 26px by 16px, forms become one column, and room/KPI grids use two columns. Keep inherited mobile behavior when changing the final override stylesheet.

Room cards use an auto-fill grid with a 194px minimum track and the card-gap token; they have a 220px minimum height. Drawers span up to 660px or the viewport width. Default KPI layout uses four columns, with money cards spanning two. Document/settings layouts have additional 1000px and 600px adaptations; housekeeping has a 600px compact table treatment, and automation summaries adapt at 800px.

The login uses a flexible brand area plus a 380–480px form column with responsive gutters. Below 760px it stacks, hides the supporting brand paragraph and keeps the form opaque. The dashboard heading alone uses a low-contrast architectural image. See the surface brief for composition decisions rather than treating either image placement as a reusable layout template.

## Elevation & Depth

White surfaces float gently above the warm ground. The shared surface shadow is `0 5px 20px rgb(27 48 70 / .055)`. Room hover increases it to `0 8px 25px rgb(27 48 70 / .13)` without translating the card. Primary buttons use `0 3px 8px rgb(35 77 114 / .12)`.

Drawers use `-14px 0 45px rgb(16 38 55 / .15)` with a dark translucent overlay. The opaque login form uses `0 18px 65px rgb(13 29 43 / .23)` to remain distinct from the artwork. The active navigation item's brass inset line conveys selection rather than elevation. These values and transitions are carried in the sidecar because they are outside the frontmatter component schema.

## Shapes

Workspaces and room/KPI cards use the surface radius. Login and dashboard heading panels use the login radius. Controls use the control radius, navigation and notices use the navigation radius, and compact status tags use the status radius. Fields retain fine borders; large workspaces favor tonal separation and shadow. Avoid turning every nested row into another raised card.

## Components

### Buttons

The shared button has a 42px minimum height, inline icon alignment and the label typography. Primary, outline and ghost variants are implemented by `components/ui/button.tsx`. Primary actions use slate blue with white text; outline actions retain a fine border; ghost actions retain a transparent ground. Hover uses the corresponding source colors, focus uses a 3px outline with a 3px offset, and active buttons move down 1px. Disabled buttons use half opacity and a not-allowed cursor. Table actions are compact (34px minimum height); guest room links use 32px minimum height. These exceptions remain distinct from full form controls.

### Cards / Containers

Workspaces and settings surfaces use the shared radius and elevation. Table toolbars have 24px padding and a bottom divider. Room cards use the room-card token, increasing shadow on hover; luxury cards use a warm pale fill and staff-only rooms a gray fill. The visible room label and status tags carry the meaning. KPI cards use 23px padding and at least 132px height, with a dark blue money variant.

### Inputs / Fields

Labeled fields have a 44px minimum height, the field border token and the field padding. The field component links the label to its control and validation text through `aria-describedby`; invalid controls retain the inherited red border. Helpers and errors are readable text. Search is a separate enclosed field using a 9px radius and a 2px primary focus-within outline. Inputs do not inherit the white card foreground automatically: retain their source text color when extracting previews.

### Navigation

Desktop navigation is a dark rail with pale text, 46px minimum-height links and 10px corners. Hover brightens the surface; active navigation uses the active background, white text, weight 650 and a brass inset bottom line. Preserve the existing destinations and icon/text relationships. At mobile width the menu toggle controls the hidden rail.

### Status Tags

Small, gently rounded tags use the status typography. Always show the status text alongside color. Keep occupancy, cleaning, category, payment and task labels faithful to their source meanings.

### Drawers and Login

Drawers are right-aligned, full-height surfaces with independently scrollable bodies, explicit headings and labeled actions. Login artwork sits behind the opaque form, as chosen by the owner; preserve the overlay and solid fallback ground. Shipping raster assets live in `apps/web/public/assets/hotel`: responsive lobby WebPs and the dashboard architecture WebP have adjacent provenance files. Keep exact generation prompts and provenance with each shipped raster.

## Do's and Don'ts

### Do:
- **Do** preserve recognizable navigation, the guest-register entry and the persistent guest-to-room link.
- **Do** keep primary actions clear, labels explicit and keyboard focus visible.
- **Do** retain text for all statuses and separate independent state dimensions.
- **Do** honor reduced motion: the source disables animation and transition for that preference.
- **Do** preserve responsive table scrolling, mobile menu behavior and real operational data.

### Don't:
- **Don't** add artwork behind dense tables or replace the opaque login form with transparent glass.
- **Don't** invent a hotel identity, guest names, payments or KPI values for shipping screens.
- **Don't** use ambiguous dismissal language for checkout or change business state through decorative interactions.
- **Don't** assume the final stylesheet replaces the structural and specialist rules in earlier stylesheets.
