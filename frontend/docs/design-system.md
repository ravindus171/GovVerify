# GovVerify design system

The light theme’s white navigation, cream pages and navy editorial sections share a centered 80rem content width. The homepage places the working composer beside a lifestyle photograph. At narrow widths the composer comes first. The dedicated verification page pairs the same form with privacy guidance and an explanation of the checks.

| Role | Value |
| --- | --- |
| Ink, hero and footer | `#0B1B3F` |
| Page and cards | `#FBF8F3`, `#FFFFFF` |
| Body support on light and dark surfaces | `#51607F`, `#B7C2DD` |
| Primary action | `#FF8A1F` with navy text |
| Evidence highlight | Accent surface, `#FFF0DF` in light mode |
| Links | `#1D4ED8` |

Space Grotesk, Inter and the local Noto Sinhala and Tamil fonts provide the display and reading styles. Spacing, radius, type and color tokens live in `src/styles/tokens.css`. Component states have text labels, keyboard focus outlines and icons. The native dialog handles modal focus and Escape. The editor supports both pointer redaction and keyboard entry of rectangle coordinates.

The built-in image generator produced `public/checking-together.jpg`. The prompt requested a portrait documentary photograph of a Sri Lankan woman in a rust shirt and her mother in a pale patterned blouse reading a smartphone together at a wooden table on a shaded veranda, in natural tropical daylight, without text or branding.

The interface uses the light palette throughout. Navy editorial sections and the footer retain their dark background. The header offers language selection and responsive navigation.

The refinement uses a 1280px maximum container, responsive gutters from 20px to 64px, 24px card gaps, and 24–32px card padding. Service cards distinguish evidence coverage from review status. Emergency guidance emphasizes the first protective step, followed by recovery instructions and reviewed destinations. Dialogs keep dismissal controls in view while their content scrolls.
