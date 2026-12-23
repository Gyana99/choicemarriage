'use strict';

/**
 * Education & Occupation section (user_education_occupations), the same rules as the website form
 * (Patarabibaha/src/app/shared/occupation-rules.ts):
 *
 *   always required           highest education, occupation
 *   always optional           additional degree
 *   occupation without a job  "Preparing for job", "Study continue", "Not Working": the five work
 *                             fields are not asked (hidden on the form). Whatever is sent, employed
 *                             in and designation are stored as "NA" and details, location and annual
 *                             income as NULL (no income given is not 0), so job details from an
 *                             earlier occupation are never saved with the new one
 *   any other occupation      employed in, designation, details, location and annual income required
 *
 * The profile stores the occupation name, not a master id, so names are compared without case or
 * extra spaces; they are the occupation master's names (ids 15, 16 and the "Not Working" row).
 *
 * Annual income is the amount in lakhs (annual_income.annualincome); 0 is a real value ("No income"),
 * never treated as missing. Only fields present in the data are checked, so partial updates (e.g.
 * the `completed` flag alone) keep working.
 */
const NOT_WORKING = 'not working';
/** Occupations without a job, normalised (lower case, single spaces). */
const NO_JOB_OCCUPATIONS = ['preparing for job', 'study continue', NOT_WORKING];
const NA = 'NA';

const LABELS = {
  user_highest_education: 'Highest education',
  user_occupation: 'Occupation',
  user_employed_In: 'Employed in',
  user_deg: 'Designation',
  user_occupation_details: 'Details of occupation',
  user_occupation_location: 'Job / business location',
  user_anual_income: 'Annual income',
};
/** Required unless the occupation is one without a job. */
const WORK_FIELDS = ['user_employed_In', 'user_deg', 'user_occupation_details', 'user_occupation_location', 'user_anual_income'];

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const blank = (v) => v === null || v === undefined || String(v).trim() === '';
const norm = (v) => String(v).trim().replace(/\s+/g, ' ').toLowerCase();
const isNoJobOccupation = (v) => !blank(v) && NO_JOB_OCCUPATIONS.includes(norm(v));
/** Kept for existing callers: same as isNoJobOccupation. */
const isNotWorking = isNoJobOccupation;

/**
 * Checks (and normalises in place) one section save.
 * @returns {{ok: true} | {ok: false, message: string, field: string}}
 */
function checkEducation(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: true };
  const fail = (field, message) => ({ ok: false, field, message: message || `${LABELS[field]} is required.` });

  // annual income: '' means "not given" (stored as NULL; the column is a number), 0 is kept
  if (has(data, 'user_anual_income')) {
    const v = data.user_anual_income;
    if (blank(v)) data.user_anual_income = null;
    else if (!Number.isFinite(Number(v)) || Number(v) < 0) return fail('user_anual_income', 'Choose an annual income from the list.');
    else data.user_anual_income = Number(v);
  }
  if (has(data, 'user_highest_education') && blank(data.user_highest_education)) return fail('user_highest_education');
  if (!has(data, 'user_occupation')) return { ok: true };
  if (blank(data.user_occupation)) return fail('user_occupation');

  if (isNoJobOccupation(data.user_occupation)) {
    // set even when not sent, so an occupation change never keeps the old job details
    data.user_employed_In = NA;
    data.user_deg = NA;
    data.user_occupation_details = null;
    data.user_occupation_location = null;
    data.user_anual_income = null;
    return { ok: true };
  }
  for (const f of WORK_FIELDS) {
    if (has(data, f) && blank(data[f])) return fail(f);
  }
  return { ok: true };
}

module.exports = { checkEducation, isNoJobOccupation, isNotWorking, NO_JOB_OCCUPATIONS, NOT_WORKING, NA, WORK_FIELDS };
