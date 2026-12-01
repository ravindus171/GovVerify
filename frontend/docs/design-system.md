# GovVerify design system

The current homepage uses a monochrome palette, black primary actions and electric blue for links, selected input modes and evidence references. The split hero pairs bold type with an original document-inspection visual. Its CTA focuses the active verification field. The form stays close to the introduction, with the process alongside it on desktop and below it on smaller screens.

## Central tokens

The Tailwind v4 theme and semantic tokens live in src/styles/tokens.css. Shared styles consume these variables. Homepage composition and illustration styles live in src/styles/home.css.

| Role                     | Value              |
| ------------------------ | ------------------ |
| Primary text and buttons | #09090B            |
| Surface and page         | #FFFFFF            |
| Neutral background       | #F4F4F5            |
| Muted text               | #71717A            |
| Electric blue accent     | #2563EB            |
| Borders                  | #E4E4E7            |
| High risk                | #B91C1C on #FEF2F2 |
| Unverified               | #B45309 on #FFFBEB |
| Consistent               | #1D4ED8 on #EFF6FF |

Local Inter, Noto Sans Sinhala and Noto Sans Tamil continue to provide script-aware typography. The hero uses a compact two-line heading, with a smaller scale for Sinhala and Tamil. Controls retain visible focus indicators and a 44-pixel minimum primary action height. The new visual is decorative and excluded from the accessibility tree. It uses message, document and source shapes without implying a live investigation.

## Homepage interactions

The form keeps text, screenshot and URL modes, validation, privacy guidance and canvas redaction. The process explanation is visible alongside the form, followed by service and emergency links. The optional fictional example action requires VITE_ENABLE_EXAMPLES=true explicitly. The competition preset supplies it. Confirmation protects existing text, URL and image content before replacement.

Below 860 pixels the form takes a full row. On narrow translated layouts, the input mode selector can scroll horizontally to preserve complete labels. Reduced-motion preferences disable transitions and smooth scrolling. The original routes, API adapters and domain models continue to supply investigation behaviour.

## Validation phase

Automated testing is deferred until stabilization. Removed sources and configuration are recoverable from Git commit b08e98b. This refinement uses TypeScript checking, the production build and focused manual browser review. Native-speaker review of Sinhala and Tamil copy remains pending.
