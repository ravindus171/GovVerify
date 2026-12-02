# GovVerify design system

The shared shell aligns navigation, page content and footer to a 76rem maximum width. At 1024px and above, the hero pairs a left-aligned introduction with the verification composer in a 42:58 split. Below that width, the introduction is centered above a full-width composer. Investigation, service and guidance pages use quieter surfaces so that evidence, actions and limitations remain easy to read.

## Theme and typography

The Tailwind theme and semantic CSS variables live in `src/styles/tokens.css`. Shared components use `src/styles.css`. Landing-page sections use `src/styles/home.css`.

| Role | Dark | Light |
| --- | --- | --- |
| Page | `#000000` | `#FAF9FF` |
| Surface | `#101018` | `#FFFFFF` |
| Primary text | `#F5F5FA` | `#171128` |
| Action text | `#C4B5FD` | `#5B21B6` |
| Mesh | `#B5B1F3` | `#7850D4` |

Both themes use a pastel violet primary button with dark text. Risk, uncertainty and supported findings retain their own semantic tokens, icons and labels. The navbar and composer use glass treatments over opaque fallback surfaces.

Space Grotesk provides display type. Inter and the local Noto Sans Sinhala and Tamil faces support body copy and translated headings. The hero heading scales from 2rem to 3.75rem. Cards reflow, navigation collapses, and translated input tabs can wrap onto a second row.

## Appearance and motion

`public/theme.js` restores appearance before first paint. Dark is the initial theme. The header toggle persists the chosen theme under `govverify.theme`.

The GovVerify wordmark uses a ten-second gradient animation inside the letters. The hero mesh uses scroll position for parallax and signed scroll velocity for spring deformation. It relaxes to its original shape when scrolling stops. The resource section reuses the static mesh.

The footer control saves the decorative motion preference under `govverify.motion`. The operating system’s reduced-motion preference takes precedence. The hero stops updating outside the viewport and when the document is hidden.

## Verification interfaces

The composer supports messages, screenshots and URLs through Radix tabs. Screenshot editing supports pointer selection and keyboard coordinate entry. The example action requires `VITE_ENABLE_EXAMPLES=true` and asks before replacing content.

The investigation timeline renders the session’s events. Findings link to their evidence records. Follow-up and draft controls follow the capabilities returned with the session. Demo labels, privacy guidance and verdict limitations remain visible in context.
