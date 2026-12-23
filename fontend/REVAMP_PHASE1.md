# Patarabibaha – Website Revamp, Phase 1

Scope: `Patarabibaha/` (public Angular website) only. **No changes** to `backed-api`, `Patarabibaha-Admin` or the database.

A local git repository was initialised in `Patarabibaha/` with a **baseline commit of the original code** (`Baseline before Phase 1 UI revamp`). All revamp work is left uncommitted on top of it, so `git diff` shows every change and `git checkout -- <file>` restores any file.

---

## 1. Project analysis (summary)

| Item | Finding |
|---|---|
| Framework | Angular 14.3 (NgModules, lazy `pages`, `v1` member area, `auth`, `chat`), Bootstrap 5.2 (SCSS) + Tailwind, PrimeNG 14, Angular Material 14, ngx-toastr, SweetAlert2, ng-block-ui, owl-carousel |
| API | Lumen backend on `:8080`; generic `fetch/save/update` CRUD + raw SQL endpoints, JWT for member routes |
| Auth | `auth.signIn` → `authentication()` stores encrypted creds; guards `AuthGuard`, `CheckProfileStatusGuard`, `SuspendGuard`, ngx-permissions (`PROFILE_PHOTO`, `PROFILE_DETAILS`) |
| Registration | single template-driven form → `setupuserAuthAccount`; profile completion happens later in `/v1/setup/profile` |
| OTP | **none in the website** (forgot-password uses an emailed reset link) – no OTP UI was added |
| Brand problems found | Title/meta, logo, footer and homepage copy said **Choice Marriage**; homepage contained **Kalyan Jewellers / kalyanmatrimony.com** claims and hot-linked images |

---

## 2. Design system (new)

`src/styles/` – registered **last** in `angular.json` so it re-skins every vendor library:

| File | Contents |
|---|---|
| `_variables.scss` | Palette, gradients, raised/inset shadows, radii, type scale (`clamp()`), Bootstrap & PrimeNG CSS variable overrides |
| `_typography.scss` | DM Sans (+ Noto Sans Oriya for Odia), headings, focus ring, eyebrow/section headings |
| `_buttons.scss` | `.pb-btn` primary / secondary / outline / gold / ghost, sizes, loading spinner, disabled (recessed) |
| `_forms.scss` | Recessed 52px fields, labels, errors, input groups, icon inputs, segmented tabs, pill toggles, captcha box, password strength, step indicator, recovery screens; Bootstrap form re-skin |
| `_cards.scss` | Raised cards, section bars, badges, chips, **profile card + grid**, rails, skeletons, empty states, progress, pricing cards |
| `_responsive.scss` | Containers, sections, page heads, grids, prose (CMS), reveal animations, `prefers-reduced-motion`, bottom-nav spacing |
| `_vendor.scss` | Bootstrap buttons/utilities/cards/modals/dropdowns, Toastr, SweetAlert2, ng-block-ui, loading bar, Owl, PrimeNG, Angular Material, ng-multiselect |

**No black**: all `#000`, `black`, `rgba(0,0,0,…)`, `#111/#222` in templates/styles were replaced with Text Gray `#424747` (or grey-tinted shadows); vendor black (Toastr, block-ui overlay, `.text-dark`, `.bg-dark`, Tailwind `text-[#000000]`) is overridden. A final grep finds no black values in `src/` (excluding comments).

### New reusable pieces
- `shared/plan-cards/` – membership pricing cards (home + membership page)
- `shared/captcha.util.ts` – one captcha renderer (was copy-pasted in 4 components)
- `customPipe/rich-text.pipe.ts` – renders CMS content stored as Markdown / editor-HTML-with-Markdown

---

## 3. Page-wise summary

| Area | What changed |
|---|---|
| **Header** (`shared/nav-bar`) | Sticky raised header, brand mark + wordmark, active indicator, Register/Login buttons; member dropdowns generated from one menu definition; **mobile drawer** (Escape / overlay / navigation close it, scroll lock, accordion groups, profile completion bar); light store buttons replace black store badges |
| **Footer** | Light rose footer, brand, quick links, membership, policies, dynamic social links (hidden when empty), dynamic year; one template instead of two duplicates |
| **Bottom nav** (members, phones) | Floating raised bar: Home, Matches, Interests, Alerts (badge), Profile; uses `routerLink` (old one used `href` → full page reloads) |
| **Homepage** | Hero (“Find Your Perfect Life Partner”), Register/Find Your Match CTAs, sign-in/register panel with segmented tabs, How it works, Why Patarabibaha (only supported features), success stories (API), **membership preview (API)**, ads (API, kept), final CTA, WhatsApp button. Removed the Kalyan Jewellers copy and hot-linked kalyanmatrimony images |
| **Login** | Recessed fields, show/hide password, captcha refresh, inline errors, loading state + duplicate-submit guard, forgot/register links. Same `auth.signIn` + `login_activity` calls |
| **Registration** | **3-step** flow (Account → Personal → Community) on the *same* form & API payload: step progress, per-step validation, Enter advances a step, confirm password, strength meter, “WhatsApp same as mobile”, 18+ year list, dynamic mother tongue / religion / caste / sub-caste, terms, duplicate-submit guard |
| **/auth shell** | Centered card with Register / Sign In segmented links; signed-in users are redirected to matches |
| **Forgot / Reset password** | Re-styled; reset defaults to masked password (was plain text); inline mismatch message |
| **About / Privacy / Terms** | Page header + readable prose card + skeleton loading; CMS Markdown rendered properly |
| **Contact** | Two-column info + form; country codes now from the `country` API (were 230 hardcoded options); **form validity is now checked** before sending; wrong-captcha/error feedback; submit guard |
| **Success stories** | Grid + detail view (how we met, proposal, wedding day, dates), loading/empty states |
| **Membership** | Plan cards, recommended plan highlighted with red border, empty state |
| **404** | Branded empty state |
| **Member dashboard shell** | Two-column layout with sticky sidebar; **activity sidebar** with icons/counts (was hot-linking icons from patarabibaha.com); **package card now shows the member’s real active plan** (was hardcoded “Luxury / INR 200 / March 16, 2024” for everyone) |
| **Match rails** (`recommended-matches-profile`) | New profile card (4:5 photo, premium badge, age/height/occupation/caste/state), skeletons, empty state with link to preferences |
| **Match listing** (`/v1/search_match/:type`) | Card grid, result count, client-side sort by age, loading/empty states; **photos fixed** (template used an undefined `profileImageUrl`) |
| **Profile details** (`member-profile`) | Gallery card + summary card (quick facts, views/likes), Send Message / View Contact / View Horoscope, Shortlist / Like / **Block** (see bug fix below); Material sections restyled; permission gates unchanged |
| Other member pages | Section headers converted to the new bar style; everything else inherits the global skin (forms, buttons, cards, modals, toasts) |
| **SEO** | New title/description/OG tags; per-route titles via Angular route `title` |
| **Performance** | Removed duplicate Bootstrap 5.3 CDN CSS (already bundled), removed render-blocking Font Awesome **JS** (CSS font only), removed duplicate Popper CDN, `display=swap` fonts, lazy images, explicit image sizes |

### Behavioural bug fixes made along the way
1. **Profile page “Intrest” button actually blocked the member** (`ignoreProfile`) with no confirmation, and the “Ignore” button did nothing. Now: one **Block** button with a confirmation dialog; dead button removed.
2. Dashboard “Package information” showed fake hardcoded plan data to every member → bound to the real active plan query (same query as *My Plan*).
3. Match listing images were always broken (`profileImageUrl` never set).
4. Contact form could submit while invalid; no error feedback.
5. Bottom nav used `href` (full app reload, lost state) → `routerLink`.
6. Register → sign-in failure path had no error handler.

---

## 4. Build & test results (actually run)

| Check | Result |
|---|---|
| `ngc -p tsconfig.app.json` (full AOT template type-check) | **Pass** |
| `ng build --configuration production` | **Pass** (exit 0). Initial bundle 3.54 MB raw / **686 KB transfer**; styles 520 KB raw / 59 KB transfer |
| Dev server (`ng serve`, port 4310) against local API `:8080` | Runs; public pages load live data (plans, stories, countries, religion/caste/sub-caste, CMS) |
| Horizontal overflow at 320 / 375 / 390 / 430 / 768 / 1024 / 1440 / 1920 px | **None** on: `/`, `/auth/login`, `/auth/register`, `/auth/forgot_password`, `/about-us`, `/contact-us`, `/success_story`, `/success_story/1`, `/subscription/plan`, `/privacy_policy`, `/terms_conditions`, `/error` |
| Registration flow (UI) | Step validation blocks empty steps; steps 1→2→3 advance with valid data; gender filters “profile created for”; Divorced shows children; caste loads sub-castes from API; submit without terms is blocked with **no API call**. *Final submit was not executed to avoid creating a real account.* |
| Login negative paths | Required-field and wrong-captcha inline errors |
| Sign-in with a real test account (on `:4200`; `:4310` is not in the API's CORS allow-list) | **Pass** – lands on `/v1/setup/profile`, which is correct for this account (profile *Not Completed*, status *Pending*) |
| Member pages reachable by that account | Profile setup, My Profile, sidebar (live counts, real "no active plan" card), member header dropdowns + account menu (1440px), member drawer with real completion % and bottom nav (375px): **render, no console errors, no overflow** |
| Member pages behind the completed/approved guard (matches, activity lists, search, chat, notifications, other members' profiles) | **Not verified in a browser** – the test account can't reach them until its profile is completed and approved (compile-checked only) |

**Fixed during sign-in testing:** (1) the header's member menu was a getter returning new objects each change-detection pass, which made `*ngFor` + `routerLinkActive` loop forever and froze the page after login – now a stable property; (2) post-login redirects (login page and homepage) now wait for the stored profile, so the guard no longer misroutes completed members to setup; (3) `savedata()` forwards HTTP errors and the `login_activity` save is best-effort, so it can't surface as an uncaught `ERROR`; (4) a `moment` default import that broke compilation was restored to `import * as moment`; (5) My Profile shows a placeholder when no photo is uploaded.
| Lighthouse | **Not run** (Lighthouse is not installed in this environment and was not downloaded). No scores are claimed |

---

## 5. Unresolved issues / decisions needed

1. **Search pages are not functional and were left as-is (global skin only).** `quick-search`, `advance-search`, `keyword-search`, `id-search` filter forms are static HTML that **POST to `https://www.patarabibaha.com/search/search_now`** (a different, legacy system). Only “Search by Profile ID” works. There is no backend endpoint for ad-hoc filtered search (`filterData` uses saved partner preferences). See backend requirement B1. Decide: keep, hide, or replace with ID search + preference-based matches.
2. **CMS / admin data still shows the old brand**: About/Contact content mentions “ChoiceMarriage.com” and `choicemarriage24@gmail.com`; the admin-uploaded logo (`appConfig.logoList`) is the Choice Marriage logo, so the header now uses the bundled Patarabibaha logo (`NavBarComponent.logoSrc` – one line to switch back). Update content in the Admin app.
3. **Hero imagery**: no real Indian wedding photograph exists in the assets; the hero uses the existing wedding illustration. Supply a licensed photo (WebP, ~1200px) to replace `assets/img/6635100_3344439.jpg`.
4. **Captcha is client-side only** (generated and checked in the browser, never verified by the API) – existing behaviour, kept as-is.
5. Large legacy files not refactored: `member-profile.component.scss` (~10k lines), `my-profile` (1.5k-line template), `setup-account` (1.2k-line template). They inherit the new skin but were not rebuilt section by section.
6. `/privacy-policy` (with hyphen, labelled “Return policy”) routes to the **Contact** page – existing routing, unchanged.
7. Image optimisation (WebP/AVIF) not done – no image tooling installed and no dependencies were added. `assets/img/hero.jpg` is **44 MB** (unused by the new homepage, but shipped in `assets`).
8. The dashboard bottom-nav “Interests” item points to `/v1/acceptance` (requested profiles) – there is no separate sent/received/accepted interests feature in the API.

## 6. Backend requirements for a future phase

- **B1 – Filtered search API** (gender, age range, religion, caste, mother tongue, location, marital status, pagination, sort) that respects block lists and privacy.
- **B2 – Server-side SQL hardening (security, high priority).** The website sends **raw SQL strings** to `/getDataFormQuery` and the unsecured query endpoint (e.g. notification count, active plan, advertisements built with string concatenation of user/city values). Replace with parameterised, purpose-specific endpoints; this is an injection and data-exposure risk.
- **B3 – Server-verified captcha** (or rate limiting) for login, forgot-password, contact.
- **B4 – Interests API** (send / received / accepted / declined) if an “Express Interest” workflow is wanted.
- **B5 – Public featured-profiles endpoint** (privacy-safe fields only) if the homepage should show profiles to guests.
- **B6 – OTP** mobile verification for registration, if required.
- **B7 – Pagination** on match endpoints (they currently return full lists).

## 7. Modified files

New: `src/styles/*` (7 partials + entry), `src/app/shared/plan-cards/*`, `src/app/shared/captcha.util.ts`, `src/app/customPipe/rich-text.pipe.ts`, `src/assets/img/brand/patarabibaha-logo.png`, this report.

Modified (96 files): run `git -C Patarabibaha status` / `git -C Patarabibaha diff --stat` for the exact list. Main groups: `angular.json`, `src/index.html`, `app.component.html`, routing modules (titles), `shared/{nav-bar,footer,buttom-navigation-bar,shared.module}`, `layout/{auth-view,dashboard-view}`, `auth/{login,register,forgotpassword,generate-link}`, `pages/{home,about-us,privacy-policy,term-condition,contact-us,success-story,error-page}`, `component/{subscription,profile-activity,package-information,recommended-matches-profile,matches,findmatches,member-profile}`, plus colour-only edits in legacy SCSS/CSS (`styles.scss`, `custom.scss`, `assets/css/*.css`, several component styles).

Dev preview config: `../.claude/launch.json` (serves on port 4310 because 4200/4300 are used by another local project).
