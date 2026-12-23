# Admin member page – Edit Profile tab: field mapping and binding check

Page: `/user/:profile_id` (`Patarabibaha-Admin/src/app/component/user-view`, partner section in
`component/partner-preference`). Read API: `POST /getprofile` (`userController.fatchAllaDataByUserId`,
`SELECT *` per table; INT/DOUBLE come back as numbers, DATE/varchar as strings, BIT as integers).
Writes: `POST /update` / `POST /save` (generic CRUD); partner preference `POST /save` with
`isJsonData` (merged into `user_partnerpreference.json_data`).

"Not in list" = members on `choicemarriage_migrated` (checked 2026-12-20) whose saved value is not
an option of that dropdown. Before the fix those fields showed **blank** (PrimeNG only displays a
value equal to an option, same type). They now show the saved value and save it back unchanged.

## Basic (`basicDetailsForm` → `user_info`; phone/e-mail come from `auth_user`)

| Field | Control | API property | DB column (type) | API type | Form type | Status |
|---|---|---|---|---|---|---|
| Profile ID / name / e-mail / phone (read-only card) | `profileDetailsForm.*` | `user_info.user_id`, `user_fname`+`user_lname`, `user_email`, `user_phone_no` | user_info / auth_user.auth_phone_no | string | string | OK |
| First name | `user_fname` | `user_info.user_fname` | varchar | string | string | OK |
| Last name | `user_lname` | `user_info.user_lname` | varchar | string | string | OK |
| Gender | `user_gender` | `user_info.user_gender` | varchar | string | string (string list) | OK |
| Profile created by | `user_profileType` | `user_info.user_profileType` | varchar | string | string (string list) | OK |
| Marital status | `user_marital_status` | `user_info.user_marital_status` | varchar | string | `name` | OK |
| Mother tongue | `user_mother_toungh` | `user_info.user_mother_toungh` | varchar | string | `name` (mother_tongue) | OK |
| Date of birth | `user_dob` | `user_info.user_dob` | varchar `YYYY-MM-DD` | string | **Date (local)** | **Fixed**: string was parsed as UTC midnight (day before west of UTC); now a local Date |
| Age | — (derived on save from DOB) | `user_info.user_age` | int | number | — | Saved only when DOB changes |
| WhatsApp code | `whats_app_c_code` | `user_info.whats_app_c_code` | varchar | string | `value` (country.phonecode, string) | OK; `'91'` only when empty (as before) |
| WhatsApp number | `user_whatsapp_no` | `user_info.user_whatsapp_no` | varchar | string | string | OK |

## Religion (`user_religionDetailsForm` → `user_religion`)

| Field | Control | DB column | Form value | Not in list | Status |
|---|---|---|---|---|---|
| Religion | `user_religion` | varchar | `name` | 0 | OK |
| Caste | `user_caste` | varchar | `name` | 2 | **Fixed** (saved value kept) |
| Sub-caste | `user_subcaste` | varchar | `name` (sub_cast of the caste) | 505 of 584 | **Fixed**: list is now loaded *before* the form is filled, saved value kept |

## Horoscope (`horoscopeForm` → `user_horoscope`, key `user_id`)

| Field | Control | DB column | Form value | Not in list | Status |
|---|---|---|---|---|---|
| Horoscope | `user_horoscope` (radio) | varchar | Yes / No | 89 ("Don't know") | **Fixed**: saved answer added as a radio; default was a pre-selected "Yes" for members without a row → now none |
| Mangalik | `user_mangalik` (radio) | varchar | Yes / No / May be / Anshik / Do not know | 106 ("Don't know") | **Fixed** as above (default "Yes" removed) |
| Rashi | `user_zodiacs` | varchar | `name` (label `display`) | 0 | OK |
| Nakshatra | `user_nakhyatra` | varchar | `name` | 0 | OK |
| Gotra | `user_gotra` | varchar | `name` | 396 | **Fixed** (e.g. "Nagasya" vs master "Nagashya") |
| Time of birth | `user_dateoftime` | varchar `HH:mm` | string for `<input type=time>` | — | OK |
| Place of birth | `user_dateofplace` | varchar | string | — | OK |

## Education & career (`education_occupationDetailsForm` → `user_education_occupations`)

| Field | Control | DB column | Form value | Not in list | Status |
|---|---|---|---|---|---|
| Highest education | `user_highest_education` | varchar | `name` | 46 | **Fixed** |
| Additional education | `user_additional_education` | varchar | `name` | 160 | **Fixed** |
| Occupation | `user_occupation` | varchar | `name` | 124 | **Fixed** |
| Employed in | `user_employed_In` | varchar | `name` | 975 of 995 ("Private", "Business", "Government"… vs bank names in `employer_in`) | **Fixed** |
| Designation | `user_deg` | varchar | `name` | 581 | **Fixed** |
| Annual income | `user_anual_income` | **double** | `value` (number) | 1 | OK (valid 0 kept); emptied → NULL |
| Occupation details / location | `user_occupation_details`, `user_occupation_location` | varchar | string | — | OK |

## Family (`userFamilyDetailsForm` → `user_family`)

| Field | Control | DB column | Form value | Not in list | Status |
|---|---|---|---|---|---|
| Family type / value | `user_family_type`, `user_family_value` | varchar | `name` | 0 | OK |
| Family status | `user_family_status` | varchar | `value` | 0 | OK |
| Father's name / mother's name | `user_father_name`, `user_mother_name` | varchar | string | — | OK |
| Father's occupation | `user_father_occupation` | varchar | `name` | 280 of 301 (free text from the old site) | **Fixed** |
| Mother's occupation | `user_mothers_occupation` | varchar | `name` | 251 of 321 | **Fixed**; default was the number `0` → now empty |
| Brothers / sisters, married / unmarried (4) | `user_no_of_*` | **int** | **number** (`value`) | 293 members had counts | **Fixed**: options were strings `'0'..'7'`, API sends numbers → always blank; default 0 removed |

## Location (`locationDetailsForm` → `user_locations`)

| Field | Control | DB column | Form value | Not in list | Status |
|---|---|---|---|---|---|
| Address | `user_Address` | text | string | — | OK |
| Country → State → City | `user_country`, `user_state`, `user_city` | varchar | `name` | 0 / 0 / 1 | **Fixed**: states and cities loaded before filling; children cleared only on the admin's change |
| Same as permanent | `user_current_and_permanent_address_same` | varchar | Yes / No | — | **Fixed**: copied permanent fields were not marked changed, so they were not saved |
| Permanent country → state → city | `user_Permanent_*` | varchar | `name` | — | **Fixed**: permanent states/cities were never loaded on open (blank); cities also used `status=1`, which only 4,210 of 150,616 rows have |
| Permanent address | `user_Permanent_Address` | text | string | — | OK |

## Lifestyle (`habitHobbiesForm` → `user_diet_hobbies`)

| Field | Control | DB column | Form value | Not in list | Status |
|---|---|---|---|---|---|
| Diet | `user_diet` | varchar | `name` | 0 | OK |
| Smoking / drinking | `user_smoking`, `user_drinking` | varchar | Yes / No / **Sometime** | 24 | **Fixed**: the member site stores "Sometime", admin offered "Occasionally" |
| Hobbies | `user_like` | varchar | `name` | 757 of 759 | **Fixed** |

## Physical (`physicalDeatilsForm` → `user_physical_details`)

| Field | Control | DB column | Form value | Status |
|---|---|---|---|---|
| Height | `user_height` | **int** (cm) | **number** (`value`) | **Fixed**: options were strings, API numbers → always blank; 0 (235 members, "never filled") shows empty |
| Weight | `user_weight` | **int** (kg) | **number** (`value`) | **Fixed** as height |
| Body type / complexion / physical status | `user_body_type`, `user_complextion`, `user_physical_status` | varchar | `name` | OK |

## About (`userAboutDetailsForm` → `user_about`)

| Field | Control | DB column | Status |
|---|---|---|---|
| About myself | `user_about` | text | OK |

## Partner preference (`partnerPreferenceForm` → `user_partnerpreference.json_data`)

All 1,026 saved preferences hold arrays for the multi-selects and numbers for age/height.

| Field | Control | JSON key / type | Status |
|---|---|---|---|
| Age from / to | `from_user_age`, `to_user_age` | number | OK; "27" would now be read as 27 |
| Height min / max | `user_min_height`, `user_max_height` | number | OK |
| Income min / max | `user_min_anual_income`, `user_max_anual_income` | number or "" | **Fixed** max showed the raw number as its label |
| Marital status, religion, caste, mother tongue, education, occupation, designation, employed in, complexion, body type, rashi, nakshatra, gotra, family value/status | multi-selects | string[] | **Fixed**: saved names missing from a list showed empty chips; now kept |
| Country → state → city | multi-selects | string[] | **Fixed**: the saved state/city were **reset to null** when the lookup came back empty (saving then erased them); now loaded first and never cleared on load; on the admin's own change, states/cities no longer offered are dropped |
| Mangalik | dropdown | string | OK |

## Fields in the request that this profile does not have

There are no columns (and no controls) for: alternate mobile, district, PIN code, blood group,
company name, the partner's diet preference or a horoscope-match preference. Nothing was added:
that would be a schema change.

## Saving

- A section with a saved row sends **only the fields the admin changed** (`dirty` controls), plus
  `completed` and values derived from them (full name, age). An untouched field is never sent, so
  it cannot overwrite the saved value; a field cleared on purpose is sent (number columns as NULL).
- Nothing changed → no request, "nothing was changed" toast.
- A section the member never filled is inserted whole.
- One request per section at a time (button disabled with a spinner); the server's message on
  failure (SweetAlert2); on success the member is read again, so the View and Edit tabs both show
  the saved data. Sections with unsaved edits are not refilled by that reload.
- Partner preference: one request at a time, refused while loading, merged into `json_data`
  (keys the form does not have are kept), then re-read.
