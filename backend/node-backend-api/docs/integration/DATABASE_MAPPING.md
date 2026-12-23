# Table and column mapping

The child websites and ChoiceMarriage have the same table and column names, so a column is stored under its own name. This file shows the exceptions, the status values and the new tables. Every accepted profile column with its limits is in [API_REFERENCE.md](API_REFERENCE.md#profile-columns).

## Which activity writes which table

| Activity | Tables |
|---|---|
| Registration | `auth_user`, `user_info`, `user_religion`, `user_locations`, `user_family`, `user_physical_details`, `user_about`, `user_diet_hobbies`, `user_education_occupations`, `user_horoscope`, `user_partnerpreference`, `user_profile_images` |
| Profile update | The same tables without `auth_user` login columns and `user_profile_images`. `auth_user.auth_name` follows the name. |
| Photo upload, photo approval | `user_profile_images`, `user_info.user_profile_image` |
| Initial approval | `user_info`, and once the default plan rows `user_plan_deatils`, `plan_details`, `edited_plan_details` |
| ID proof | `use_id_upload` |
| Salary slip | `use_payment_slip_upload` |
| Horoscope file | `use_horoscope_upload` |
| Account update | `auth_user`, `user_info` |
| Verification status | `sync_member_map`, and a row **without a file** in `use_id_upload`, `use_payment_slip_upload`, `use_horoscope_upload` |
| Delete request | `user_delete_request` |
| Account change request | `email_id_update`, `mobile_no_update`, `whatsapp_no_update`, `gender_update` |
| Success story, story deletion | `success_story_by_user`, photo in `storage/successstory/` |
| Password update | `auth_user.auth_password` |
| Photo deletion | `user_profile_images` (row and file removed), `user_info.user_profile_image` |
| Activation, deactivation | `user_info.status`; `sync_member_map.site_status` |
| Deletion | `user_info` (hidden), `auth_user.account_status`; `sync_member_map.site_status` = `deleted` |

The default plan is ChoiceMarriage's own (`membership_plan.membership_plan_default = 1`). It is given once, at the approval, but **with 0 contact views** for a member of a child website: the member has the free contact views of the own website, and a second allowance here would go around its package limit. No request can choose or change a plan, a payment, an expiry date or a counter.

## Member id columns

| Child website | ChoiceMarriage |
|---|---|
| `user_info.user_id` | `sync_member_map.source_member_id` |
| | `sync_member_map.central_member_id` = `auth_user.auth_ID` = `user_info.user_id` = `user_ID` of the other tables. It is the original ID when free, otherwise a new one. |
| Website | `sync_member_map.site_id`, and the domain in `user_info.data_come_from` |
| `user_profile_images.id`, `use_id_upload.id`, `use_payment_slip_upload.id`, `use_horoscope_upload.id`, `success_story_by_user.id`, `user_delete_request.request_id`, `id` of the four change tables | `sync_record_map.source_record_id` with its `kind`; the local id is `central_record_id` |

Auto-increment ids are always the ones ChoiceMarriage creates.

## Values ChoiceMarriage sets itself

| Column | Value |
|---|---|
| `user_info.user_full_name`, `auth_user.auth_name` | First name and last name |
| `user_info.user_age` | From `user_dob` |
| `user_info.user_email`, `user_phone_no` | The same as `auth_email`, `auth_phone_no` |
| `user_info.user_has_complete_profile` | 1 |
| `user_info.user_all_table_complited` | 1 once every section exists |
| `completed` in the section tables | 1 for a received section |
| `user_profile_images.user_profile_images`, `ID_image` | A new random file name; the original name is not used |
| `user_partnerpreference.json_data.user_ID` | The ChoiceMarriage user id |

## Status values

| What | Request | Stored |
|---|---|---|
| Member | (registration) | `user_info.user_status` = `Pending`, `user_membership_plan_active` = 0 |
| | `approved` | `Approved`, `user_membership_plan_active` = 1, default plan |
| | `rejected` | `Rejected` |
| Photo | (upload) | `status` = `pending`, `user_profile_images_for_approval` = 0 |
| | `approved` | `approved`, 1 |
| | `rejected` | `reject`, 0 |
| ID proof, salary slip, horoscope | (upload) | `status` = 0, `review_status` = NULL |
| | `approved` | `status` = 1, `review_status` = `approved` |
| | `rejected` | `status` = 0, `review_status` = `rejected` |
| Delete request | `pending` | `states` = 0, `review_status` = NULL |
| | `rejected` | `states` = 0, `review_status` = `rejected`, reason in `review_note` |
| | (deletion) | `states` = 1, `review_status` = `approved` |
| Account change request | `pending` | `change_states` = 0 |
| | `approved`, `rejected` | `change_states` = 1, `review_status` |
| Success story | `pending`, `rejected` | `status` = 0, `review_status` |
| | `approved` | `review_status` = `approved`; `status` = 1 only with `published` |

The raw files arrive only with `INTEGRATION_ACCEPT_DOCUMENTS=true`. Normally only the status of each document is stored, in the document tables with an empty `ID_image`, so that the approval pages and the member page show it, and in `sync_member_map.id_proof_status`, `salary_slip_status` and `horoscope_status`, each `none`, `pending`, `approved` or `rejected`.

`Rejected` is a new value in the existing column `user_info.user_status`. Every search needs `Approved`, so pending and rejected members are never shown. A rejected member cannot sign in.

`reviewed_by` is `site:<website code>` for a decision of the child website and the admin's user ID for a decision on ChoiceMarriage.

## New tables

All are created or extended by `20261226_integration_api.sql`; `20261228_integration_verification.sql` adds the three document states to `sync_member_map`.

| Table | Purpose |
|---|---|
| `sync_site` | Child websites: code, name, domain, SHA-256 of the API key, on or off |
| `sync_member_map` | Website and original user ID → ChoiceMarriage user ID; consent; password state; active, inactive or deleted by the website |
| `sync_record_map` | Original photo or document id → local row and file checksum |
| `sync_inbox` | Every event with its result: duplicate protection and sync history. Holds a checksum of the request, not its content |
| `sync_member_state` | Last applied version per member and kind of data |

These two files add nothing to the existing tables. The delete requests and success stories need the review columns (`review_status`, `review_note`, `reviewed_by`, `reviewed_at`) of `20261220_delete_request_review.sql` and `20261220_success_story_review.sql`; without them those events wait and are repeated.

## Who wins when both sides change something

| Data | Rule |
|---|---|
| Profile, account | The latest event of the child website is stored. Changes made on ChoiceMarriage stay local and can be overwritten by a later event for the same column. |
| Photo, document, story or request decision | A decision by a ChoiceMarriage admin stays until a new file arrives. |
| Document uploaded on ChoiceMarriage | Never replaced by the child website. |
| Password | A password set on ChoiceMarriage is never replaced. |
| Approved, suspended or deleted on ChoiceMarriage | Not changed by the child website. `active` from the website never publishes a member whom a ChoiceMarriage admin has unpublished. |
