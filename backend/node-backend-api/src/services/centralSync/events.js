'use strict';

/**
 * Business events synchronised with the central ChoiceMarriage platform. One catalogue for every
 * website: the sender (outbox + worker) and the central receiver both read it.
 *
 *   group    data the event writes; the receiver keeps the last applied version per member and
 *            group, so an older event never overwrites newer data of the same group
 *   create   the event may create the central profile when the member is not mapped yet
 */
const EVENT_VERSION = 1;

const EVENTS = {
  MEMBER_REGISTERED: { group: () => 'profile', create: true, label: 'Registration' },
  MEMBER_APPROVED: { group: () => 'status', create: true, label: 'Member approval' },
  PROFILE_UPDATED: { group: () => 'profile', create: false, label: 'Profile update' },
  ACCOUNT_INFORMATION_UPDATED: { group: () => 'profile', create: false, label: 'Account information update' },
  PHOTO_APPROVED: { group: (e) => `photo:${e.source_id}`, create: false, label: 'Profile photo approval' },
  ID_PROOF_APPROVED: { group: () => 'idproof', create: false, label: 'ID proof approval' },
  HOROSCOPE_APPROVED: { group: () => 'horoscope', create: false, label: 'Horoscope approval' },
  SUCCESS_STORY_APPROVED: { group: (e) => `story:${e.source_id}`, create: false, label: 'Success story approval' },
  DELETE_REQUEST_ACCEPTED: { group: () => 'status', create: false, label: 'Delete request accepted' },
  GENDER_UPDATED: { group: () => 'gender', create: false, label: 'Gender change' },
  EMAIL_UPDATED: { group: () => 'email', create: false, label: 'Email change' },
  MOBILE_UPDATED: { group: () => 'mobile', create: false, label: 'Mobile number change' },
  WHATSAPP_UPDATED: { group: () => 'whatsapp', create: false, label: 'WhatsApp number change' },
};

/** Approved change request kind (memberReviewController) -> event. */
const CHANGE_EVENTS = { gender: 'GENDER_UPDATED', email: 'EMAIL_UPDATED', mobile: 'MOBILE_UPDATED', whatsapp: 'WHATSAPP_UPDATED' };
/** Verified document kind -> event (income proof / payment slip is not shared). */
const DOCUMENT_EVENTS = { idProof: 'ID_PROOF_APPROVED', horoscope: 'HOROSCOPE_APPROVED' };

/**
 * Profile columns (user_info) shared with the central platform. Verified details (gender, e-mail,
 * phone, WhatsApp, status, plan) travel only with their own approval events.
 */
const PROFILE_FIELDS = [
  'user_fname', 'user_lname', 'user_full_name', 'user_dob', 'user_profileType', 'user_mother_toungh',
  'user_marital_status', 'user_child', 'user_privacy',
];
const RELIGION_FIELDS = ['user_religion', 'user_caste', 'user_subcaste'];
/**
 * Education & occupation (user_education_occupations). Values are the master TEXT ("Not Working",
 * "NA" ...) and the annual income in lakhs; 0 is a real income, null means not given.
 */
const EDUCATION_FIELDS = [
  'user_highest_education', 'user_additional_education', 'user_occupation', 'user_employed_In', 'user_deg',
  'user_occupation_details', 'user_occupation_location', 'user_anual_income',
];
/** Master lists the education values come from: the central side adds a missing value once. */
const EDUCATION_MASTERS = {
  user_occupation: { table: 'occupation', column: 'occupation_name' },
  user_employed_In: { table: 'employer_in', column: 'Employer_in_name' },
  user_deg: { table: 'designation', column: 'designation' },
};

/** Site ids: stable, lower-case, no domain characters. */
const SITE_ID = /^[a-z0-9][a-z0-9_-]{1,62}$/;

module.exports = { EVENT_VERSION, EVENTS, CHANGE_EVENTS, DOCUMENT_EVENTS, PROFILE_FIELDS, RELIGION_FIELDS, EDUCATION_FIELDS, EDUCATION_MASTERS, SITE_ID };
