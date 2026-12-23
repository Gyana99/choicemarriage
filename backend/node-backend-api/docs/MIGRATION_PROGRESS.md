# Migration progress

The table below is generated from the live route table (`src/routes/index.js`) and the recorded test
results (`docs/parity-results.json`, the Jest suites and the write-flow parity run). Regenerate it with:

```
node scripts/parity-compare.js --write   # needs Lumen on :8099 and Node on :3099, see API_TEST_REPORT.md
node scripts/generate-progress.js
```

Column meanings:

- **Migration**: the route exists in Express with the same path and method and the Lumen logic has been ported.
- **Testing**:
  - *Parity n/m* is the number of read-only cases where the Lumen and Node responses were identical.
  - *Write-flow parity* means the same write sequence was run on both backends and the resulting DB rows compared.
  - *Jest* means the endpoint is covered by `tests/integration/api.test.js`.
- **Compatibility**:
  - *Verified identical* means the tests above found no difference.
  - *hardened* means the behaviour for the Angular apps is unchanged but unauthenticated or non-admin callers are now refused.
  - *Expected identical (not verified)* means the code was ported but no automated test covers that route. Those routes are **not** claimed as verified.

<!-- TABLE:START -->
Routes: **113** migrated / 113 total · tested: **98** · not tested: **15** · parity cases matching: **266/267** (2026-12-10)

| Module | Lumen endpoint | Express endpoint | Method | Migration | Testing | Compatibility | Pending issues / notes |
|---|---|---|---|---|---|---|---|
| Lookups / CMS / app | GET / | GET / | GET | Migrated | Tested (Parity 1/1, Jest) | Verified identical | — |
| Profile | POST /getsetdata | POST /getsetdata | POST | Migrated | Tested (Parity 1/1) | Verified identical | — |
| Generic data | POST /save10 | POST /save10 | POST | Migrated | Tested (Jest) | Compatible for Angular apps (hardened) | Was unauthenticated generic insert; now requires JWT (unused by both apps) |
| Generic data | POST /update10 | POST /update10 | POST | Migrated | Not tested | Compatible for Angular apps (hardened) | Was unauthenticated generic update; now requires JWT (unused by both apps) |
| Lookups / CMS / app | GET /setting | GET /setting | GET | Migrated | Tested (Parity 1/1) | Verified identical | — |
| Auth | POST /adminLogin | POST /adminLogin | POST | Migrated | Tested (Parity 2/2) | Verified identical | — |
| Auth | POST /auth | POST /auth | POST | Migrated | Tested (Parity 3/3, Write-flow parity, Jest) | Verified identical | — |
| Auth | POST /generate_reset_password | POST /generate_reset_password | POST | Migrated | Tested (Jest) | Verified identical | — |
| Auth | GET /reset_password_token_validator | GET /reset_password_token_validator | GET | Migrated | Tested (Parity 1/1, Jest) | Verified identical | — |
| Profile | POST /addUserDataFirstApi | POST /addUserDataFirstApi | POST | Migrated | Tested (Write-flow parity, Jest) | Verified identical | — |
| Profile | POST /addUserDataFirstApi10 | POST /addUserDataFirstApi10 | POST | Migrated | Not tested | Expected identical (not verified) | — |
| Profile | POST /addUserDataSecondApi | POST /addUserDataSecondApi | POST | Migrated | Tested (Write-flow parity) | Verified identical | — |
| Membership | POST /getAllData | POST /getAllData | POST | Migrated | Tested (Parity 2/2, Write-flow parity) | Verified identical | — |
| Lookups / CMS / app | POST /aboutus | POST /aboutus | POST | Migrated | Tested (Parity 1/1, Jest) | Compatible for Angular apps (hardened) | status 26/27 (write) need admin token |
| Generic data | POST /unsecuredFatchquary | POST /unsecuredFatchquary | POST | Migrated | Tested (Parity 3/3) | Verified identical | — |
| Mail / jobs | POST /feedback | POST /feedback | POST | Migrated | Not tested | Expected identical (not verified) | — |
| Matches | POST /byCastmatchesforindivisual | POST /byCastmatchesforindivisual | POST | Migrated | Tested (Parity 8/8) | Verified identical | — |
| Membership | POST /memberpaln | POST /memberpaln | POST | Migrated | Tested (Jest) | Compatible for Angular apps (hardened) | Admin token required (was public) |
| Profile | POST /successStory | POST /successStory | POST | Migrated | Not tested | Compatible for Angular apps (hardened) | Editing (id > 0) needs admin token |
| Lookups / CMS / app | POST /dataBaseBackup | POST /dataBaseBackup | POST | Migrated | Tested (Jest) | Compatible for Angular apps (hardened) | Disabled by default; admin token; no C:/backup.sql |
| Mail / jobs | POST /sendMailForChange | POST /sendMailForChange | POST | Migrated | Tested (Jest) | Compatible for Angular apps (hardened) | Admin token required (was public) |
| Mail / jobs | POST /sendCustmMail | POST /sendCustmMail | POST | Migrated | Tested (Jest) | Compatible for Angular apps (hardened) | Admin token required (was public open relay) |
| PDF | POST /generate-pdf | POST /generate-pdf | POST | Migrated | Tested (Jest) | Compatible for Angular apps (hardened) | pdfkit layout (not Dompdf); images read from local storage only |
| PDF | POST /generatemergepdf | POST /generatemergepdf | POST | Migrated | Not tested | Compatible for Angular apps (hardened) | pdfkit layout (not Dompdf); images read from local storage only |
| Mail / jobs | POST /expiredMail | POST /expiredMail | POST | Migrated | Tested (Jest) | Compatible for Angular apps (hardened) | Admin token required (was public) |
| Mail / jobs | POST /freeMail | POST /freeMail | POST | Migrated | Tested (Jest) | Compatible for Angular apps (hardened) | Admin token required (was public) |
| Uploads | POST /eventImageUplode | POST /eventImageUplode | POST | Migrated | Tested (Jest) | Compatible for Angular apps (hardened) | Admin token required (was public) |
| Mail / jobs | POST /feedbackAdminEntry | POST /feedbackAdminEntry | POST | Migrated | Tested (Jest) | Compatible for Angular apps (hardened) | Admin token required (was public) |
| Mail / jobs | GET /sendExpireMesagewhenpakageexpire | GET /sendExpireMesagewhenpakageexpire | GET | Migrated | Tested (Jest) | Verified identical | Optional JOB_TRIGGER_KEY |
| Matches | GET /SendMatchaes | GET /SendMatchaes | GET | Migrated | Tested (Jest) | Verified identical | Optional JOB_TRIGGER_KEY |
| Auth | POST /suspended | POST /suspended | POST | Migrated | Tested (Parity 2/2) | Verified identical | — |
| Uploads | POST /getcitynamefromlogitudeandlatitude | POST /getcitynamefromlogitudeandlatitude | POST | Migrated | Tested (Parity 1/1) | Verified identical | — |
| Generic data | POST /dynaquayunsequary | POST /dynaquayunsequary | POST | Migrated | Tested (Parity 1/1) | Compatible for Angular apps (hardened) | Single read-only SELECT on public tables only |
| Membership | POST /contactViewOveralCalculation | POST /contactViewOveralCalculation | POST | Migrated | Tested (Parity 1/1) | Verified identical | Legacy: 500 when both ids given (unchanged) |
| Lookups / CMS / app | POST /countryState | POST /countryState | POST | Migrated | Tested (Parity 1/1) | Verified identical | — |
| Generic data | POST /fetch | POST /fetch | POST | Migrated | Tested (Parity 10/10, Jest) | Compatible for Angular apps (hardened) | Admin tables / password columns hidden from non-admin tokens |
| Generic data | POST /save | POST /save | POST | Migrated | Tested (Jest) | Verified identical | — |
| Generic data | DELETE /delete | DELETE /delete | DELETE | Migrated | Tested (Jest) | Verified identical | — |
| Generic data | POST /update | POST /update | POST | Migrated | Tested (Jest) | Verified identical | — |
| Generic data | POST /getDataFormQuery | POST /getDataFormQuery | POST | Migrated | Tested (Parity 2/2) | Compatible for Angular apps (hardened) | Single read-only SELECT; admin tables need admin token |
| Lookups / CMS / app | POST /socialMediaLink | POST /socialMediaLink | POST | Migrated | Not tested | Expected identical (not verified) | — |
| Lookups / CMS / app | POST /getsocialMediaLink | POST /getsocialMediaLink | POST | Migrated | Tested (Parity 1/1) | Verified identical | — |
| Lookups / CMS / app | POST /country | POST /country | POST | Migrated | Tested (Parity 1/1) | Verified identical | — |
| Lookups / CMS / app | POST /state | POST /state | POST | Migrated | Not tested | Expected identical (not verified) | — |
| Generic data | POST /makeActinForMultipulData | POST /makeActinForMultipulData | POST | Migrated | Tested (Jest) | Verified identical | — |
| Generic data | POST /makeActinForMultipuldeleteData | POST /makeActinForMultipuldeleteData | POST | Migrated | Tested (Jest) | Verified identical | — |
| Generic data | POST /insertData | POST /insertData | POST | Migrated | Tested (Parity 1/1) | Verified identical | Legacy: controller method missing -> 404 (unchanged) |
| Profile | POST /getprofile | POST /getprofile | POST | Migrated | Tested (Parity 7/8, Write-flow parity, Jest) | Compatible (intentional diff) | Error text no longer includes server file paths |
| Lookups / CMS / app | POST /zodiacs | POST /zodiacs | POST | Migrated | Tested (Parity 3/3) | Verified identical | — |
| Lookups / CMS / app | POST /nakshatra | POST /nakshatra | POST | Migrated | Tested (Parity 1/1) | Verified identical | — |
| Uploads | POST /upload | POST /upload | POST | Migrated | Tested (Jest) | Verified identical | — |
| Uploads | POST /uplodeimageadmin | POST /uplodeimageadmin | POST | Migrated | Not tested | Expected identical (not verified) | — |
| Lookups / CMS / app | POST /annual_income | POST /annual_income | POST | Migrated | Tested (Parity 1/1) | Verified identical | — |
| Lookups / CMS / app | POST /city | POST /city | POST | Migrated | Tested (Parity 1/1) | Verified identical | — |
| Lookups / CMS / app | POST /privacypolicy | POST /privacypolicy | POST | Migrated | Tested (Parity 1/1) | Verified identical | — |
| Lookups / CMS / app | POST /contactus | POST /contactus | POST | Migrated | Tested (Parity 1/1) | Verified identical | — |
| Lookups / CMS / app | POST /termandcondition | POST /termandcondition | POST | Migrated | Tested (Parity 1/1) | Verified identical | — |
| Profile | POST /userActivation | POST /userActivation | POST | Migrated | Tested (Write-flow parity) | Verified identical | — |
| Profile | POST /profileValidation | POST /profileValidation | POST | Migrated | Not tested | Expected identical (not verified) | — |
| Matches | POST /matches | POST /matches | POST | Migrated | Tested (Parity 9/9) | Verified identical | — |
| Matches | POST /matchPersent | POST /matchPersent | POST | Migrated | Tested (Parity 8/8) | Verified identical | — |
| Matches | POST /getplandata | POST /getplandata | POST | Migrated | Tested (Parity 8/8, Write-flow parity) | Verified identical | — |
| Membership | POST /getUserPlan | POST /getUserPlan | POST | Migrated | Tested (Parity 8/8, Write-flow parity) | Verified identical | — |
| Membership | GET /getUserPlan | GET /getUserPlan | GET | Migrated | Tested (Parity 8/8, Write-flow parity) | Verified identical | — |
| Membership | POST /callCalculation | POST /callCalculation | POST | Migrated | Tested (Write-flow parity) | Verified identical | — |
| Membership | POST /sendMessageCalculation | POST /sendMessageCalculation | POST | Migrated | Tested (Write-flow parity) | Verified identical | — |
| Membership | POST /horscopeCalculation | POST /horscopeCalculation | POST | Migrated | Tested (Write-flow parity) | Verified identical | — |
| Membership | POST /contactViewOtherCalculation | POST /contactViewOtherCalculation | POST | Migrated | Tested (Write-flow parity) | Verified identical | — |
| Membership | POST /contactViewCalculation | POST /contactViewCalculation | POST | Migrated | Tested (Write-flow parity) | Verified identical | — |
| Uploads | POST /logoUplode | POST /logoUplode | POST | Migrated | Tested (Jest) | Verified identical | — |
| Uploads | POST /homeLogoUplode | POST /homeLogoUplode | POST | Migrated | Not tested | Expected identical (not verified) | — |
| Uploads | POST /bannerAdv | POST /bannerAdv | POST | Migrated | Not tested | Expected identical (not verified) | — |
| Uploads | POST /bannerUplode | POST /bannerUplode | POST | Migrated | Not tested | Expected identical (not verified) | — |
| Matches | POST /cast_matches | POST /cast_matches | POST | Migrated | Tested (Parity 8/8) | Verified identical | — |
| Generic data | POST /coloumUpdated | POST /coloumUpdated | POST | Migrated | Tested (Jest) | Compatible for Angular apps (hardened) | Admin token required |
| Matches | POST /premium_matches | POST /premium_matches | POST | Migrated | Tested (Parity 8/8) | Verified identical | Legacy income-column bug fixed in Node |
| Lookups / CMS / app | POST /getLoginCount | POST /getLoginCount | POST | Migrated | Tested (Parity 1/1) | Verified identical | — |
| Lookups / CMS / app | POST /getLikeCount | POST /getLikeCount | POST | Migrated | Tested (Parity 1/1, Jest) | Verified identical | — |
| Auth | POST /secondPass | POST /secondPass | POST | Migrated | Tested (Jest) | Verified identical | — |
| Auth | POST /firstPass | POST /firstPass | POST | Migrated | Tested (Jest) | Verified identical | — |
| Auth | POST /passwordresetbyadmin | POST /passwordresetbyadmin | POST | Migrated | Tested (Jest) | Compatible for Angular apps (hardened) | Admin token required (any user could reset any password) |
| Membership | POST /updateEditedPlanDetails | POST /updateEditedPlanDetails | POST | Migrated | Tested (Write-flow parity) | Verified identical | — |
| Lookups / CMS / app | POST /getUserBlockList | POST /getUserBlockList | POST | Migrated | Tested (Jest) | Compatible for Angular apps (hardened) | Legacy dd() -> 500; data only for admins |
| Uploads | POST /waterMark | POST /waterMark | POST | Migrated | Not tested | Expected identical (not verified) | — |
| Uploads | POST /barCode | POST /barCode | POST | Migrated | Not tested | Expected identical (not verified) | — |
| Membership | POST /profileView | POST /profileView | POST | Migrated | Tested (Write-flow parity) | Verified identical | — |
| Mail / jobs | POST /sendEmail | POST /sendEmail | POST | Migrated | Tested (Parity 1/1) | Verified identical | Legacy test endpoint: missing view -> 500 (no hard-coded mail sent) |
| Profile | POST /getAllDataById | POST /getAllDataById | POST | Migrated | Tested (Parity 8/8) | Compatible for Angular apps (hardened) | Password columns hidden from non-admin tokens |
| Matches | POST /filterData | POST /filterData | POST | Migrated | Tested (Parity 8/8) | Verified identical | Legacy SQL syntax error -> 500 (unchanged) |
| Mail / jobs | POST /sendData | POST /sendData | POST | Migrated | Not tested | Expected identical (not verified) | — |
| Lookups / CMS / app | POST /getAllCount | POST /getAllCount | POST | Migrated | Tested (Parity 8/8, Write-flow parity) | Verified identical | — |
| Auth | POST /checkpass | POST /checkpass | POST | Migrated | Tested (Write-flow parity, Jest) | Verified identical | — |
| Auth | POST /reset_password | POST /reset_password | POST | Migrated | Tested (Jest) | Verified identical | — |
| Uploads | POST /idProofUplode | POST /idProofUplode | POST | Migrated | Tested (Jest) | Verified identical | — |
| Uploads | POST /horoscopeUplode | POST /horoscopeUplode | POST | Migrated | Tested (Jest) | Verified identical | — |
| Uploads | POST /paymentSlipUplode | POST /paymentSlipUplode | POST | Migrated | Tested (Jest) | Verified identical | — |
| Matches | POST /recommend_matches | POST /recommend_matches | POST | Migrated | Tested (Parity 8/8) | Verified identical | Legacy income-column bug fixed in Node |
| Matches | POST /RecentlyJoinedMatches | POST /RecentlyJoinedMatches | POST | Migrated | Tested (Parity 8/8) | Verified identical | — |
| Matches | POST /getOnlinedata | POST /getOnlinedata | POST | Migrated | Tested (Parity 8/8) | Verified identical | — |
| Matches | POST /Perfect_Match | POST /Perfect_Match | POST | Migrated | Tested (Parity 8/8) | Verified identical | Legacy: always "No Match Found" (unchanged) |
| Matches | POST /spotlight | POST /spotlight | POST | Migrated | Tested (Parity 8/8) | Verified identical | — |
| Matches | POST /byCastpremimusMatches | POST /byCastpremimusMatches | POST | Migrated | Tested (Parity 8/8) | Verified identical | — |
| Matches | POST /byCastgetOnlinedata | POST /byCastgetOnlinedata | POST | Migrated | Tested (Parity 9/9) | Verified identical | — |
| Matches | POST /byCastgetSpotlightdata | POST /byCastgetSpotlightdata | POST | Migrated | Tested (Parity 8/8) | Verified identical | — |
| Matches | POST /byCastRecentlyJoinedMatches | POST /byCastRecentlyJoinedMatches | POST | Migrated | Tested (Parity 8/8) | Verified identical | — |
| Matches | POST /byCastFreeMatches | POST /byCastFreeMatches | POST | Migrated | Tested (Parity 8/8) | Verified identical | — |
| Matches | POST /byOtherCastFreeMatches | POST /byOtherCastFreeMatches | POST | Migrated | Tested (Parity 8/8) | Verified identical | — |
| Matches | POST /byOtherCastpremimusMatches | POST /byOtherCastpremimusMatches | POST | Migrated | Tested (Parity 8/8) | Verified identical | — |
| Matches | POST /byOtherCastgetOnlinedata | POST /byOtherCastgetOnlinedata | POST | Migrated | Tested (Parity 8/8) | Verified identical | — |
| Matches | POST /byOtherCastgetSpotlightdata | POST /byOtherCastgetSpotlightdata | POST | Migrated | Tested (Parity 8/8) | Verified identical | — |
| Matches | POST /byOtherCastRecentlyJoinedMatches | POST /byOtherCastRecentlyJoinedMatches | POST | Migrated | Tested (Parity 8/8) | Verified identical | — |
| Matches | POST /byOtherCastmatchesforindivisual | POST /byOtherCastmatchesforindivisual | POST | Migrated | Tested (Parity 8/8) | Verified identical | — |
| Profile | POST /deleteRequest | POST /deleteRequest | POST | Migrated | Tested (Jest) | Compatible for Angular apps (hardened) | Own account or admin only |
<!-- TABLE:END -->
