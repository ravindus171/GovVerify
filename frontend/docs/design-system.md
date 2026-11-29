# GovVerify design system

## Audit and redesign

The original homepage gave the example showcase a full column and added separate sample controls to the URL and screenshot inputs. The directory repeated the same institution icon and two links for each record. The report placed the next action after the limitations, separated claims from their citations, and gave each section similar visual weight. The narrow Tamil header exceeded its viewport. Desktop, tablet and mobile renders of the original six pages and recovery route informed the changes.

The homepage now has one continuous verification surface. A compact illustrated heading leads into three underlined input modes, a labelled field, adjacent privacy guidance and one primary action. A single optional text button loads the fictional example. The two day-to-day destinations sit below the form. The how-it-works explanation opens on demand.

## Tokens and typography

`src/styles/tokens.css` defines the Tailwind v4 theme, semantic aliases and control tokens. `src/styles.css` applies them to the shared shell, controls, pages and reports. Brand SVGs are self-contained local assets.

| Role | Value |
| --- | --- |
| Brand / hover | #2563EB / #1D4ED8 |
| Navy and primary text | #0F172A |
| Secondary text / running prose | #64748B / #334155 |
| Soft blue / blue border | #EFF6FF / #BFDBFE |
| Page / surface | #F8FAFC / #FFFFFF |
| Muted background / separator | #F1F5F9 / #E2E8F0 |
| High risk | #B91C1C on #FEF2F2 |
| Unverified | #B45309 on #FFFBEB |
| Consistent | #1D4ED8 on #EFF6FF |

Layout uses a four-pixel base, 16–24 px control group spacing and a shared 72 rem maximum width. Heading sizes range from 40–48 px on the desktop home page to 28–36 px on content pages, 20–24 px on sections and 16–18 px on components. Text sizes adapt on smaller screens. Local Inter, Noto Sans Sinhala and Noto Sans Tamil have script-sensitive line heights. Shared actions use a 44 px baseline height, rectangular focus outlines and reduced-motion handling.

## Interaction patterns

- The header uses a baseline indicator for the active route and a mobile navigation disclosure. Demo mode stays visible across routes.
- An explicit confirmation dialog protects entered content when loading a sample. Escape and Cancel preserve work. Screenshot redaction also supports keyboard rectangle entry.
- A completed report puts the labelled verdict and immediate action first. Findings are grouped by significance. Source identifiers move keyboard focus to the evidence record and show its title and freshness on hover or focus. Source metadata and technical URL checks expand on demand. Submitted URLs remain inert.
- The directory uses aligned service, category and coverage columns. Mobile records preserve the same fields. Service guides put the procedure before prerequisites. Emergency guidance has a scenario selector and ordered recovery actions. About has in-page navigation and a readable article column.
- Status labels and icons accompany outcome colours. Loading skeletons, empty search results and actionable error messages use the same tokens.

The revised mark pairs a navy/cobalt shield with a custom wordmark treatment. The document illustration uses blue linework and a verification seal. Neither asset uses an official emblem.
