'use strict';

/**
 * The integration API as data: one entry per endpoint with a sample request and response. The guide,
 * the OpenAPI file and the Postman collection are generated from it (generate-integration-docs.js),
 * column names and limits come from the validators the server uses, and
 * tests/integration/integration-docs.test.js sends every sample to the real API.
 */
const { SECTIONS, ACCOUNT } = require('../src/services/integration/fields');
const { INTEGRATION, SUPPORT } = require('../src/routes/integration');
const stories = require('../src/services/successStoryService');

const BASE = 'https://www.choicemarriage.com/node-api/v1/integration';
const USER = 'GB1A2B3456';
const MD5 = '5f4dcc3b5aa765d61d8327deb882cf99'; // md5('password'), a sample value

const REGISTER = {
  userId: USER,
  consent: { profileSharing: true, documentSharing: true, acceptedAt: '2026-12-20T10:15:00Z' },
  auth_user: { auth_email: 'asha@example.com', auth_phone_no: '9876543210', auth_password: MD5 },
  user_info: {
    user_profileType: 'myself', user_fname: 'Asha', user_lname: 'Patra', user_gender: 'Female', user_dob: '1998-02-03', user_mother_toungh: 'Odia',
    user_marital_status: 'Single', user_privacy: 'public', country_code: '91', user_whatsapp_no: '9876543210', whats_app_c_code: '91',
  },
  user_religion: { user_religion: 'Hindu', user_caste: 'Patara', user_subcaste: 'Asini Patara' },
  user_locations: {
    user_country: 'India', user_state: 'Odisha', user_city: 'Cuttack', user_Permanent_country: 'India', user_Permanent_state: 'Odisha', user_Permanent_city: 'Cuttack',
    user_Permanent_Address: 'Badambadi, Cuttack', user_Address: 'Badambadi, Cuttack', user_current_and_permanent_address_same: 'Yes',
  },
  user_family: {
    user_family_type: 'Joint Family', user_family_value: 'Traditional', user_family_status: 'Middle Class', user_father_name: 'R. Patra', user_father_occupation: 'Business',
    user_mother_name: 'S. Patra', user_mothers_occupation: 'House Wife', user_no_of_unmarried_brother: 1, user_no_of_unmarried_sister: 0, user_no_of_married_brother: 0, user_no_of_married_sister: 1,
  },
  user_physical_details: { user_height: 162, user_weight: 55, user_body_type: 'Slim', user_complextion: 'Fair', user_physical_status: 'Normal' },
  user_about: { user_about: 'I am a software engineer and I like music.' },
  user_diet_hobbies: { user_diet: 'Full Vegetarian', user_drinking: 'No', user_smoking: 'No', user_like: 'Music' },
  user_education_occupations: {
    user_highest_education: 'B.Tech', user_additional_education: 'MBA', user_employed_In: 'Private', user_occupation: 'Software Engineer', user_deg: 'Engineer',
    user_occupation_location: 'Bhubaneswar', user_anual_income: 600000,
  },
  user_horoscope: { user_mangalik: 'No', user_dateoftime: '10:30', user_dateofplace: 'Cuttack', user_gotra: 'Kashyap', user_zodiacs: 'Mesh', user_nakhyatra: 'Ashwini' },
  user_partnerpreference: { json_data: { from_user_age: '27', to_user_age: '34', user_religion: ['Hindu'], user_marital_status: ['Single'] } },
  photos: [{ photoId: '501' }],
};

const REVIEW_FIELDS = {
  status: ['required', '`approved` or `rejected`.'],
  reason: ['optional', 'Why it was rejected, at most 500 characters. Kept in `review_note`; when left out, "Rejected on <website name>" is stored.'],
};
const documentUpload = (title, table, folder, id) => ({
  title, table, columns: ['user_ID', 'ID_image (file name)', 'status', 'review_status', 'review_note', 'reviewed_by', 'reviewed_at', 'created_At'],
  what: `Stores the file privately in \`storage/${folder}/\` and sets it to pending. A member has one file of this kind, so a new one replaces the earlier one and has to be approved again.`,
  fields: {
    documentId: ['required', `The \`${table}.id\` on your website (letters, digits, - and _, at most 50). Give a new file a new id if your website does.`],
    file: ['required', 'JPG, PNG, GIF, WEBP, BMP or PDF, at most 5 MB. The type is read from the content, not the name.'],
    documentConsent: ['conditional', '`true`, when the member agreed to share documents only after registration. Then `consentAcceptedAt` is required.'],
    consentAcceptedAt: ['conditional', 'When the member agreed, ISO 8601.'],
  },
  form: { documentId: id },
  file: { field: 'file', name: `${folder}.pdf`, type: 'application/pdf' },
  response: { documentId: id, status: 'pending' },
  http: 201,
  mapping: 'New file: `status` = 0, `review_status` = NULL (pending).',
  errors: ['FILE_REQUIRED', 'FILE_TYPE_NOT_ALLOWED', 'FILE_TOO_LARGE', 'CONSENT_REQUIRED', 'LOCAL_DOCUMENT_EXISTS', 'DOCUMENT_ID_IN_USE'],
});
const documentApproval = (title, table, id) => ({
  title, table, columns: ['status', 'review_status', 'review_note', 'reviewed_by', 'reviewed_at'],
  what: 'Sends the decision of your admin about one file. It changes nothing else: no other document, no photo and not the account status.',
  fields: { documentId: ['required', 'The id used at the upload. If the file was replaced since, the approval is refused.'], ...REVIEW_FIELDS },
  json: { documentId: id, status: 'approved' },
  response: { documentId: id, status: 'approved' },
  mapping: '`approved`: `status` = 1, `review_status` = approved. `rejected`: `status` = 0, `review_status` = rejected. `reviewed_by` = `site:<your website code>`.',
  errors: ['DOCUMENT_NOT_FOUND', 'REVIEWED_ON_CHOICEMARRIAGE'],
});

const E = {
  USER_REGISTER: {
    title: '1. Registration', table: `auth_user, ${Object.keys(SECTIONS).join(', ')}, user_profile_images`,
    what: 'Creates the member with status Pending and without a membership plan. The member is in no search until the initial approval. '
      + 'Send JSON when there are no photos, otherwise multipart/form-data with the JSON text in `payload` and the files in `photos`.',
    fields: {
      userId: ['required', 'The public user ID on your website, `user_info.user_id` (letters, digits, _ @ -, at most 45). Use the same ID in every later URL.'],
      consent: ['required', '`profileSharing` must be `true`; `documentSharing` allows the document uploads; `acceptedAt` is when the member agreed (ISO 8601).'],
      'auth_user.auth_email': ['required', 'Unique on ChoiceMarriage, at most 45 characters.'],
      'auth_user.auth_phone_no': ['required', 'Unique, 6 to 10 digits without country code. `+91` in front of 10 digits is removed.'],
      'auth_user.auth_password': ['optional', 'The stored 32-character MD5 value. Never the password itself. Ignored unless ChoiceMarriage accepts password hashes (`INTEGRATION_ACCEPT_PASSWORDS`, off by default); the answer is then `reset_required` and the member uses **Forgot password** once.'],
      'user_info.user_fname, user_lname, user_gender, user_dob, user_marital_status': ['required', '`user_gender`: Male or Female. `user_dob`: YYYY-MM-DD, age 18 to 100. The age is calculated.'],
      'user_info.country_code, user_whatsapp_no, whats_app_c_code': ['optional', 'Country codes without +.'],
      'user_religion.user_religion, user_caste': ['required', ''],
      'All other sections': ['optional', 'Every column in the column table. Blank values are left out.'],
      photos: ['optional', '`[{ "photoId": "501" }]`: one entry per uploaded file, in the same order. At most 6 files of 5 MB.'],
    },
    json: REGISTER, multipart: true, file: { field: 'photos', name: 'photo.jpg', type: 'image/jpeg' },
    response: { choiceMarriageUserId: USER, userStatus: 'pending', passwordStatus: 'synced', photos: [{ photoId: '501', status: 'pending' }] },
    http: 201,
    mapping: '`user_info.user_status` = Pending, `user_membership_plan_active` = 0, `status` = 1, `deleted` = 1. Photos: `status` = pending.',
    errors: ['CONSENT_REQUIRED', 'USER_ALREADY_REGISTERED', 'ACCOUNT_CONFLICT', 'REGISTRATION_NOT_ALLOWED', 'DUPLICATE_FILE', 'FILE_TYPE_NOT_ALLOWED', 'FILE_TOO_LARGE'],
  },
  PROFILE_UPDATE: {
    title: '2. Profile update', table: Object.keys(SECTIONS).join(', '),
    what: 'Changes the columns you send and leaves all others as they are. Send only the sections that changed. A text column can be emptied with `""` or `null`, except names, date of birth and marital status.',
    fields: { '<table>': ['one or more', 'An object of columns. See the column table for names and limits.'] },
    json: { user_info: { user_lname: 'Patra Das' }, user_locations: { user_city: 'Bhubaneswar' }, user_about: { user_about: 'Updated text.' } },
    response: { sections: ['user_info', 'user_locations', 'user_about'] },
    mapping: 'The approval status does not change.', errors: [],
  },
  PHOTO_UPLOAD: {
    title: '3. Profile photo upload or replacement', table: 'user_profile_images, user_info.user_profile_image', columns: ['user_ID', 'user_profile_images', 'user_feature_images', 'status', 'user_profile_images_for_approval'],
    what: 'Adds one photo as pending. The same photoId with a new file replaces the photo, which then waits for approval again. The same file again changes nothing.',
    fields: { photoId: ['required', 'The `user_profile_images.id` on your website.'], file: ['required', 'JPG, PNG, GIF, WEBP or BMP, at most 5 MB.'] },
    form: { photoId: '502' }, file: { field: 'file', name: 'photo.jpg', type: 'image/jpeg' },
    response: { photoId: '502', status: 'pending' }, http: 201,
    mapping: '`status` = pending, `user_profile_images_for_approval` = 0.',
    errors: ['FILE_REQUIRED', 'FILE_TYPE_NOT_ALLOWED', 'FILE_TOO_LARGE', 'DUPLICATE_FILE', 'PHOTO_ID_IN_USE'],
  },
  INITIAL_APPROVAL: {
    title: '4. Initial approval or rejection', table: 'user_info', columns: ['user_status', 'user_membership_plan_type', 'user_membership_plan_active', 'user_ready_for_active_account'],
    what: 'Sends the first decision about the account. Approval activates the member with the default free plan of ChoiceMarriage, like an approval in its admin panel but without free contact views, because the member already has those on your website. '
      + 'A rejected member can be approved later; an approved one cannot be rejected through the API.',
    fields: { status: REVIEW_FIELDS.status, reason: ['optional', 'At most 500 characters. Shown in the sync history.'] },
    json: { status: 'approved' }, response: { userStatus: 'approved' },
    mapping: '`approved`: `user_status` = Approved and the default plan row. `rejected`: `user_status` = Rejected.',
    errors: ['ALREADY_APPROVED', 'USER_SUSPENDED', 'APPROVAL_NOT_POSSIBLE'],
  },
  PHOTO_APPROVAL: {
    title: '5. Profile photo approval or rejection', table: 'user_profile_images, user_info.user_profile_image', columns: ['status', 'user_profile_images_for_approval', 'review_status', 'review_note', 'reviewed_by', 'reviewed_at'],
    what: 'Sends the decision about one photo. `isProfilePhoto` makes an approved photo the main picture. Rejecting the main picture removes it from the profile.',
    fields: { ...REVIEW_FIELDS, isProfilePhoto: ['optional', '`true` when this is the main picture (`user_info.user_profile_image`) on your website.'] },
    json: { status: 'approved', isProfilePhoto: true }, response: { photoId: '502', status: 'approved' },
    mapping: '`approved`: `status` = approved, `user_profile_images_for_approval` = 1. `rejected`: `status` = reject, 0.',
    errors: ['PHOTO_NOT_FOUND', 'REVIEWED_ON_CHOICEMARRIAGE'],
  },
  ID_PROOF_UPLOAD: documentUpload('6. ID proof upload', 'use_id_upload', 'idproof', '301'),
  ID_PROOF_APPROVAL: documentApproval('7. ID proof approval or rejection', 'use_id_upload', '301'),
  SALARY_SLIP_UPLOAD: documentUpload('8. Salary slip upload', 'use_payment_slip_upload', 'paymentslip', '401'),
  SALARY_SLIP_APPROVAL: documentApproval('9. Salary slip approval or rejection', 'use_payment_slip_upload', '401'),
  HOROSCOPE_UPLOAD: documentUpload('10. Horoscope upload', 'use_horoscope_upload', 'horoscope', '601'),
  HOROSCOPE_APPROVAL: documentApproval('11. Horoscope approval or rejection', 'use_horoscope_upload', '601'),
  VERIFICATION_UPDATE: {
    title: '17. Verification status', table: 'sync_member_map, use_id_upload, use_payment_slip_upload, use_horoscope_upload', columns: ['id_proof_status', 'salary_slip_status', 'horoscope_status', 'status', 'review_status', 'review_note', 'reviewed_by', 'reviewed_at'],
    what: 'Tells ChoiceMarriage which documents your website has verified, **without sending the documents**. This is the normal way; the document uploads 6 to 11 are closed unless ChoiceMarriage opens them (`INTEGRATION_ACCEPT_DOCUMENTS`). Always send all three states.',
    fields: { ...Object.fromEntries(['idProof', 'salarySlip', 'horoscope'].map((k) => [k, ['required', '`none`, `pending`, `approved` or `rejected`.']])), reasons: ['optional', '`{ "idProof": "The photo is not readable" }`: why a document was rejected, at most 500 characters each.'] },
    json: { idProof: 'approved', salarySlip: 'pending', horoscope: 'none' },
    response: { verification: { idProof: 'approved', salarySlip: 'pending', horoscope: 'none' } },
    mapping: 'A row without a file in the document table (`approved`: `status` = 1; `rejected`: `status` = 0, `review_status` = rejected), so the usual admin pages show the state. A document the member uploaded on ChoiceMarriage, or one reviewed there, is not touched. A file you sent earlier is deleted when its state is no longer `approved`.', errors: ['ACTIVITY_NOT_ALLOWED'],
  },
  ACCOUNT_UPDATE: {
    title: '12. Account information update', table: 'auth_user, user_info', columns: ['auth_user.auth_email = user_info.user_email', 'auth_user.auth_phone_no = user_info.user_phone_no', 'user_info.country_code', 'user_info.user_whatsapp_no', 'user_info.whats_app_c_code', 'user_info.user_gender'],
    what: 'Changes login and contact details. Send it after your website has accepted the change. Send only what changed.',
    fields: {
      auth_email: ['optional', 'New e-mail address, unique on ChoiceMarriage.'], auth_phone_no: ['optional', 'New mobile number, unique, without country code.'],
      country_code: ['optional', 'For example 91.'], user_whatsapp_no: ['optional', '6 to 15 digits.'], whats_app_c_code: ['optional', ''], user_gender: ['optional', 'Male or Female.'],
    },
    json: { auth_email: 'asha.new@example.com', auth_phone_no: '9876500000', user_whatsapp_no: '9876500000' },
    response: { fields: ['auth_email', 'auth_phone_no', 'user_whatsapp_no'] }, mapping: 'No status changes.', errors: ['ACCOUNT_CONFLICT'],
  },
  CREDENTIAL_UPDATE: {
    title: '13. Password update', table: 'auth_user', columns: ['auth_password'],
    what: 'Closed unless ChoiceMarriage accepts password hashes (`INTEGRATION_ACCEPT_PASSWORDS`). '
      + 'Replaces the stored password hash after the member changed the password on your website. A password the member set on ChoiceMarriage is never replaced.',
    fields: { auth_password: ['required', 'The new stored 32-character MD5 value from `auth_user.auth_password`. Never the password itself.'] },
    json: { auth_password: '7c6a180b36896a0a8c02787eeafb0e4c' }, response: { passwordStatus: 'synced' }, mapping: 'No status changes.',
    errors: ['PLAINTEXT_PASSWORD_REFUSED', 'PASSWORD_CHANGED_ON_CHOICEMARRIAGE'],
  },
  PHOTO_DELETE: {
    title: '14. Photo deletion', table: 'user_profile_images, user_info.user_profile_image', columns: ['the photo row', 'user_profile_image'],
    what: 'Removes one photo your website sent, with its file. When it was the main picture, the profile shows the default picture. Answers `unchanged` when the photo is not there. No request body.',
    fields: {}, response: { photoId: '502', status: 'deleted' }, mapping: 'The row is deleted.', errors: ['PHOTO_NOT_FOUND'],
  },
  ACCOUNT_STATUS: {
    title: '15. Activation or deactivation', table: 'user_info', columns: ['status', 'online_status'],
    what: 'Hides the member on ChoiceMarriage (no search, no sign-in) or shows the member again. Use `inactive` also when the member withdraws the consent. '
      + 'A suspension made by a ChoiceMarriage admin is not lifted: the answer is then `"accountStatus": "suspended"`.',
    fields: { status: ['required', '`active` or `inactive`.'], reason: ['optional', 'At most 250 characters, for the sync history.'] },
    json: { status: 'inactive', reason: 'Unpublished by the website' }, response: { accountStatus: 'inactive' }, mapping: '`inactive`: `status` = 0. `active`: `status` = 1. Approval and membership stay as they are.', errors: [],
  },
  USER_DELETE: {
    title: '16. Profile deletion', table: 'user_info, auth_user', columns: ['user_info.user_status', 'user_info.status', 'user_info.deleted', 'auth_user.account_status'],
    what: 'Send it after your website accepted the delete request. The member disappears from ChoiceMarriage at once and cannot sign in. Later events for this user get `USER_REMOVED`. '
      + 'The rows are kept for the ChoiceMarriage admin, who can remove them for good. No request body.',
    fields: {}, response: { userStatus: 'deleted' }, mapping: '`user_status` = Deleted, `status` = 0, `deleted` = 0, `account_status` = deleted. A waiting delete request becomes approved, waiting photos and requests you sent are removed, and your stories of this member are no longer shown.', errors: [],
  },
  DELETE_REQUEST: {
    title: '18. Delete request', table: 'user_delete_request', columns: ['user_id', 'user_cause', 'states', 'review_status', 'review_note', 'reviewed_by', 'reviewed_at', 'created_At'],
    what: 'Reports that a member asked for the deletion of the profile, or that your admin rejected the request. The profile stays as it is. When your admin accepts the request, send the profile deletion (16) instead.',
    fields: {
      status: ['required', '`pending` or `rejected`.'], cause: ['optional', 'What the member wrote, at most 2000 characters.'],
      reason: ['optional', 'Why the request was rejected, at most 500 characters.'], requestedAt: ['optional', 'When the member asked, ISO 8601.'],
    },
    json: { status: 'pending', cause: 'I found my partner.', requestedAt: '2026-12-20T10:15:00Z' }, response: { requestId: '71', status: 'pending' },
    mapping: '`states` = 0. `rejected`: `review_status` = rejected.', errors: ['REQUEST_ID_IN_USE', 'REVIEWED_ON_CHOICEMARRIAGE'],
  },
  CHANGE_REQUEST: {
    title: '19. Account change request', table: 'email_id_update, mobile_no_update, whatsapp_no_update, gender_update', columns: ['user_id', 'old_… and new_… value', 'c_code', 'change_states', 'review_status', 'review_note', 'reviewed_by', 'reviewed_at', 'created_At'],
    what: 'Reports a request to change the e-mail address, mobile number, WhatsApp number or gender, and its decision. It never changes the profile: after an approval send the account information update (12) first.',
    fields: {
      kind: ['required', '`email`, `mobile`, `whatsapp` or `gender`.'], status: ['required', '`pending`, `approved` or `rejected`.'], requested: ['required', 'The new value, with the same rules as in 12.'],
      previous: ['optional', 'The value before.'], countryCode: ['optional', 'Only for `mobile` and `whatsapp`.'], reason: REVIEW_FIELDS.reason, requestedAt: ['optional', 'ISO 8601.'],
    },
    json: { kind: 'email', status: 'pending', previous: 'asha@example.com', requested: 'asha.new@example.com', requestedAt: '2026-12-20T10:15:00Z' }, response: { requestId: '81', kind: 'email', status: 'pending' },
    mapping: '`change_states` = 0 while pending, otherwise 1 with `review_status`.', errors: ['REQUEST_ID_IN_USE', 'REVIEWED_ON_CHOICEMARRIAGE'],
  },
  SUCCESS_STORY: {
    title: '20. Success story', table: 'success_story_by_user', columns: ['login_id', 'partner_id', 'login_name', 'partner_name', 'marriage_date', 'ring_exchange_date', 'the texts', 'wedding_photo', 'status', 'review_status', 'review_note', 'reviewed_by', 'reviewed_at', 'created_At'],
    what: 'Creates or replaces a story of one of your members, with its state. Only a story that is `approved` and `published` is shown on ChoiceMarriage. '
      + 'Send JSON without a photo, otherwise multipart/form-data with the JSON text in `payload` and the picture in `photo`. Without a picture the earlier one stays. A decision made by a ChoiceMarriage admin is kept.',
    fields: {
      status: ['required', '`pending`, `approved` or `rejected`.'], published: ['optional', '`true` shows an approved story on the website.'], reason: REVIEW_FIELDS.reason,
      submittedAt: ['optional', 'ISO 8601.'], partnerUserId: ['optional', 'The user ID of the partner on your website. Linked only when you registered the partner too.'],
      'story.login_name, partner_name': ['required', 'At most 100 characters.'], 'story.marriage_date, ring_exchange_date': ['optional', 'YYYY-MM-DD.'],
      [stories.TEXT_FIELDS.map((f, i) => (i ? f : `story.${f}`)).join(', ')]: ['optional', `At most ${stories.TEXT_MAX} characters each.`],
      photo: ['optional', 'JPG, PNG, GIF, WEBP or BMP, at most 5 MB.'],
    },
    json: { status: 'approved', published: true, submittedAt: '2026-12-20T10:15:00Z', story: { login_name: 'Asha Patra', partner_name: 'Ravi Das', marriage_date: '2026-11-20', [stories.TEXT_FIELDS[0]]: 'We met here and are happy.' } },
    multipart: true, file: { field: 'photo', name: 'wedding.jpg', type: 'image/jpeg' },
    response: { storyId: '91', status: 'approved', published: true }, http: 201,
    mapping: '`status` = 1 only when published; `review_status` holds the decision.', errors: ['STORY_ID_IN_USE', 'FILE_TYPE_NOT_ALLOWED', 'FILE_TOO_LARGE'],
  },
  SUCCESS_STORY_DELETE: {
    title: '21. Success story deletion', table: 'success_story_by_user', columns: ['the story row'],
    what: 'Removes one story you sent, with its picture. Answers `unchanged` when it is not there. No request body.',
    fields: {}, response: { storyId: '91', status: 'deleted' }, mapping: 'The row is deleted.', errors: ['STORY_NOT_FOUND'],
  },
};

const SAMPLE_USER = { userId: USER, choiceMarriageUserId: USER, userStatus: 'approved', accountStatus: 'active', public: true, passwordStatus: 'synced', documentConsent: true, verification: { idProof: 'approved', salarySlip: 'none', horoscope: 'none' }, lastSyncAt: '2026-12-23T10:15:00Z' };
const SAMPLE_EVENT = { eventId: '6f1c1b9e-6d0c-4f0e-9a53-2f3c0f7c1a01', activity: 'PROFILE_UPDATE', version: 1201, userId: USER, recordId: null, result: 'applied', errorCode: null, retry: false, attempts: 1, updatedAt: '2026-12-23T10:15:00Z' };
/** Bulk and reading. No event headers; only the website's own members and events. */
const S = {
  '/health': {
    title: 'Connection check', what: 'Answers when the address, the database and your key work, and says what this server accepts. Changes nothing.',
    response: { success: true, status: 'ok', website: 'gopalabibaha', time: '2026-12-23T10:15:00.000Z', accepts: { registrations: true, documents: false, passwords: false } },
  },
  '/events/batch': {
    title: 'Bulk events', what: 'Up to 50 events without files in one request, applied in the given order. Each has its own event ID, version and result, as if it had been sent alone. '
      + 'The HTTP status is 200 when the request itself was valid; check `http` and `success` of every result. For larger numbers send page after page.',
    json: { events: [{ eventId: '6f1c1b9e-6d0c-4f0e-9a53-2f3c0f7c1a01', version: 1201, activity: 'PROFILE_UPDATE', userId: USER, body: { user_about: { user_about: 'Hello' } } }] },
    response: { success: true, total: 1, failed: 0, results: [{ http: 200, success: true, result: 'applied', userId: USER, sections: ['user_about'], eventId: '6f1c1b9e-6d0c-4f0e-9a53-2f3c0f7c1a01', activity: 'PROFILE_UPDATE' }] },
  },
  '/users/:userId': {
    title: 'Profile lookup', what: 'The sync state of one of your members, with the photos and documents you sent. `userStatus`: pending, approved, rejected, deleted, or removed (deleted by ChoiceMarriage).',
    response: { success: true, user: { ...SAMPLE_USER, photos: [{ photoId: '501', status: 'approved', isProfilePhoto: true }], documents: { idProof: { documentId: '301', status: 'approved' }, salarySlip: null, horoscope: null } } },
  },
  '/users': { title: 'List members', query: 'limit=50&cursor=0', what: 'All your members, oldest first, at most 100 per page. Send `nextCursor` as `cursor` for the next page; it is `null` on the last one.', response: { success: true, users: [SAMPLE_USER], nextCursor: null } },
  '/events/:eventId': { title: 'Status of an event', what: 'What happened to one event. `retry` is true when the same event should be sent again.', response: { success: true, event: SAMPLE_EVENT } },
  '/events': { title: 'List events', query: 'result=failed&limit=50&page=1', what: 'Your events, newest first. `result`: `failed` or `applied`; `userId` limits it to one member. To retry an event, send it again with the same event ID.', response: { success: true, events: [SAMPLE_EVENT], page: 1, hasMore: false } },
};

const COMMON = ['INVALID_JSON', 'INVALID_EVENT_ID', 'INVALID_RECORD_VERSION', 'INVALID_CREDENTIALS', 'VALIDATION_FAILED', 'USER_NOT_REGISTERED', 'USER_REMOVED', 'STALE_VERSION', 'EVENT_ID_REUSED', 'RATE_LIMITED', 'TEMPORARY_FAILURE'];
/** code: [HTTP status, meaning, what the child website should do] */
const ERRORS = {
  INVALID_REQUEST: [400, 'The multipart request could not be read.', 'Fix the request.'],
  INVALID_JSON: [400, 'The body (or the `payload` form field) is not a JSON object.', 'Fix the request.'],
  INVALID_EVENT_ID: [400, '`X-Event-Id` is not a UUID.', 'Fix the request.'],
  INVALID_RECORD_VERSION: [400, '`X-Record-Version` is not a positive whole number.', 'Fix the request.'],
  INVALID_CREDENTIALS: [401, 'Wrong or missing website code or API key.', 'Stop sending and check the settings.'],
  HTTPS_REQUIRED: [403, 'The request came over http.', 'Use https.'],
  BROWSER_NOT_ALLOWED: [403, 'The request came from a web page.', 'Call the API from your server only.'],
  SITE_DISABLED: [403, 'ChoiceMarriage disabled your website.', 'Stop sending and contact ChoiceMarriage.'],
  ACTIVITY_NOT_ALLOWED: [403, 'This activity is switched off for your website.', 'Contact ChoiceMarriage.'],
  REGISTRATION_NOT_ALLOWED: [403, 'Your website may not register members.', 'Contact ChoiceMarriage.'],
  CONSENT_REQUIRED: [403, 'The member has not agreed to share the profile or the documents.', 'Ask the member, then send again.'],
  USER_NOT_REGISTERED: [404, 'Your website never registered this user ID.', 'Send the registration first.'],
  PHOTO_NOT_FOUND: [404, 'This photo was not uploaded for this user.', 'Send the photo first.'],
  DOCUMENT_NOT_FOUND: [404, 'This document was not uploaded, or was replaced.', 'Send the current document first.'],
  STORY_NOT_FOUND: [404, 'This story was not sent for this user.', 'Nothing.'],
  EVENT_NOT_FOUND: [404, 'Your website never sent this event.', 'Send the event.'],
  UNKNOWN_ENDPOINT: [404, 'There is no such URL.', 'Fix the request.'],
  METHOD_NOT_ALLOWED: [405, 'Wrong HTTP method.', 'Fix the request.'],
  USER_ALREADY_REGISTERED: [409, 'The registration was already received.', 'Use the update endpoints.'],
  ACCOUNT_CONFLICT: [409, 'The e-mail or mobile number belongs to another account. Nothing was merged.', 'Do not repeat. An admin has to decide.'],
  EVENT_ID_REUSED: [409, 'The event ID was used for a different request.', 'Create a new event ID.'],
  STALE_VERSION: [409, 'A newer version of the same data was already applied.', 'Nothing. Mark the event as done.'],
  ALREADY_APPROVED: [409, 'An approved member cannot be rejected through the API.', 'Do not repeat.'],
  USER_SUSPENDED: [409, 'ChoiceMarriage suspended the account.', 'Do not repeat.'],
  APPROVAL_NOT_POSSIBLE: [409, 'The approval conditions are not met.', 'Contact ChoiceMarriage.'],
  REVIEWED_ON_CHOICEMARRIAGE: [409, 'A ChoiceMarriage admin already decided on this file.', 'Do not repeat. A new file starts a new review.'],
  DUPLICATE_FILE: [409, 'The same photo already exists under another photoId.', 'Do not repeat.'],
  PHOTO_ID_IN_USE: [409, 'The photoId belongs to another user of your website.', 'Fix the photoId.'],
  DOCUMENT_ID_IN_USE: [409, 'The documentId belongs to another user of your website.', 'Fix the documentId.'],
  REQUEST_ID_IN_USE: [409, 'The request id belongs to another user of your website.', 'Fix the id.'],
  STORY_ID_IN_USE: [409, 'The story id belongs to another user of your website.', 'Fix the id.'],
  LOCAL_DOCUMENT_EXISTS: [409, 'The member uploaded this document on ChoiceMarriage.', 'Do not repeat.'],
  PASSWORD_CHANGED_ON_CHOICEMARRIAGE: [409, 'The member set a password on ChoiceMarriage.', 'Do not repeat.'],
  USER_REMOVED: [410, 'The member was deleted on ChoiceMarriage.', 'Stop sending events for this user.'],
  FILE_TOO_LARGE: [413, 'A file is larger than 5 MB.', 'Send a smaller file.'],
  FILE_TYPE_NOT_ALLOWED: [415, 'The content is not an allowed file type.', 'Send another file.'],
  JSON_REQUIRED: [415, 'This endpoint needs `application/json`.', 'Fix the request.'],
  MULTIPART_REQUIRED: [415, 'This endpoint needs `multipart/form-data`.', 'Fix the request.'],
  VALIDATION_FAILED: [422, 'Fields are missing or invalid; `error.fields` names each one.', 'Correct the data and send again.'],
  PLAINTEXT_PASSWORD_REFUSED: [422, 'The request contains a password field.', 'Send only the stored hash.'],
  FILE_REQUIRED: [422, 'No file, or too many files.', 'Fix the request.'],
  RATE_LIMITED: [429, 'Too many requests.', 'Wait for `Retry-After`, then send again.'],
  TEMPORARY_FAILURE: [500, 'ChoiceMarriage could not process the event.', 'Send again later with the same event ID.'],
};

const ENDPOINTS = INTEGRATION.map(([method, path, activity, payload]) => ({ method: method.toUpperCase(), path, activity, payload, http: 200, ...E[activity] }));

const SUPPORT_ENDPOINTS = SUPPORT.map(([method, path]) => ({ method: method.toUpperCase(), path, ...S[path] }));

module.exports = { BASE, USER, ENDPOINTS, SUPPORT_ENDPOINTS, COMMON, ERRORS, SECTIONS, ACCOUNT };
