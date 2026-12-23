# Home page — Membership removal, hero background slider, mobile bottom navigation

Page: `http://localhost:4200/` (`HomeComponent`, `src/app/pages/home`). No backend, admin, DB, routing or API changes.
Membership routes (`/subscription/plan`, `/subscription/payment/:…`, `/v1/my-plan`), header links, services and APIs are
untouched.

## File-wise changes
| File | Changes | Reason |
|---|---|---|
| `src/app/pages/home/home.component.html` | Removed the "MEMBERSHIP PREVIEW" `<section>` (heading, plan cards, "Compare all plans"). Added `.pb-hero__bg` (one `<img>` per slide) as the first child of the hero, plus a small Pause/Play button. Hero content markup unchanged. | Requirements 3 and 4 |
| `src/app/pages/home/home.component.scss` | Added slider styles (absolute background layer, `object-fit: cover`, 1.2s opacity cross-fade, brand-tinted light wash, pause button); hero grid given `position: relative; z-index: 1` so content sits above the photos. Removed `.pb-home-plans` (home-only membership styles). WhatsApp button lifted above the bottom bar on mobile. | 3, 4, 5 |
| `src/app/pages/home/home.component.ts` | Slide list (`HERO_SLIDES`), 5s rotation timer run outside Angular (no change detection per slide), one timer max, pause/resume, pause when the tab is hidden, cleanup in `ngOnDestroy`, reduced-motion = no autoplay. Removed `plans` / `getPlans()` (its only use was the removed section — saves one API request on every home visit). Listens for `?redirectUrl=` and opens the existing Sign In panel. | 3, 4, 5 |
| `src/app/shared/buttom-navigation-bar/buttom-navigation-bar.component.ts` / `.html` | Guests on `/` (and `/home`) now see the same bar; Home is highlighted there and links to `/` for guests. Members: unchanged. | 5 |
| `src/assets/img/hero-slides/*.jpg` (4 new files) | Resized copies of two existing project photos. | Optimised images |

## 1. Membership section — removed
Heading, 4 plan cards, description and "Compare all plans" are gone, as are its styles and its plan request. The page now
goes Success stories → Announcements → CTA with the normal section spacing (no leftover gap; measured section bounds are
contiguous). `PlanCardsComponent` stays declared (no restructuring).

## 2. Hero background slider
- Images: only **two** existing photos suit this purpose (checked every image in `assets/`):
  - `assets/images/auth/Login_bg.jpg` — Indian bride and groom's mehendi hands with bangles (4512×3008, 2.2 MB)
  - `assets/images/auth/Login_bg6.jpg` — couple in wedding attire (6016×4016, 1.8 MB)

  Served as `assets/img/hero-slides/wedding-hands-{960,1920}.jpg` (46 KB / 161 KB) and
  `wedding-couple-{960,1920}.jpg` (55 KB / 191 KB) via `srcset`. Originals are untouched.
  Not usable: `img/hero.jpg` is a 43 MB plain linen texture; `marrage.jpg` and the other couples are illustrations on
  white; the carousel/dashboard/theme images are generic stock (typewriter, flowers, offices, cities).
- **Needed for 3–5 slides:** 1–3 more licensed landscape photos (≥1920px wide), ideally an Odia wedding ceremony and a
  traditional Indian couple, with the subject towards the right half (the left half sits behind the text on desktop).
  Add them to `assets/img/hero-slides/` and one entry each to `HERO_SLIDES`.
- Behaviour: first photo is the only one requested on load (`fetchpriority="high"`); the second gets its `src` after the
  first has loaded. 5 s per slide, 1.2 s cross-fade, loops; a slide only changes if the next image has loaded (no blank
  frame). Heading, text, buttons, badges, the Register/Sign In card and the illustration stay fixed — measured title
  offset 0px across slide changes. Hero height unchanged (1078px at 1440 before and after).
- Readability: a light wash in the site's own background/rose tones (no black overlay); stronger on mobile where text
  covers the whole width.
- Accessibility: Pause/Play button (`aria-pressed`, labelled, 36px; 44px on touch); `prefers-reduced-motion` → no autoplay
  and no fade; images are decorative (`alt=""`, `aria-hidden`).

## 3. Mobile footer and bottom navigation
- The traditional footer was **already hidden below 768px on every page** (`footer.component.scss`, earlier mobile-nav
  work) — no change needed; desktop/tablet footer unchanged (361px at 1440, shown at 768+).
- The existing bottom bar was members-only, and members never stay on `/` (they are redirected to `/v1/search_match`), so
  mobile home visitors had neither footer nor bar. As agreed, guests on the home page now get the **same bar with the same
  5 items**; **Home** is highlighted. Member-only items go through the existing `AuthGuard`, which returns guests to
  `/?redirectUrl=…`; the home page now opens its Sign In panel and focuses the user-ID field so the tap is not silent.
- Spacing: the existing `body.pb-has-bottom-nav` padding (bar height + 16px + safe-area inset) applies; the WhatsApp
  button moved above the bar (it was covering "My Profile"). Bar hidden at ≥768px by its existing breakpoint.

## Testing
| Width | Horizontal overflow | Photo covers hero | Bottom bar | Footer |
|---|---|---|---|---|
| 320 | none | yes | shown | hidden |
| 375 | none | yes | shown, Home active | hidden |
| 425 | none | yes | shown | hidden |
| 768 | none | yes | hidden | shown |
| 1024 | none | yes | hidden | shown |
| 1440 | none | yes | hidden | shown |
| 1920 | none | yes | hidden | shown |
| 2560 | none | yes | hidden | shown |

Also checked: rotation at 5.0s intervals (two cycles), pause keeps the slide for 6.5s, resume changes it; guest tap on
Matches → Sign In panel; Register/Sign In tabs, login form and captcha render; no console errors (only the existing
ChatComponent warning and existing ad-carousel logs); `ngc` type-check and production build pass.

Screenshots: `docs/home-changes/screens/` (`before-*`, `after-*`).

## Remaining issues / limitations
- Only 2 suitable photos exist (see above); no Odia-ceremony photo is in the project.
- `Login_bg6.jpg` is a Western-style couple; replace it when Indian/Odia photos are available.
- On mobile the hero is ~1470px tall (it contains the Sign In card), so a large part of the photo sits behind the card.
- Not tested on a real phone (safe-area inset verified only through CSS).
