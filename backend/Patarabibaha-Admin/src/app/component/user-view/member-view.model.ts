import * as moment from 'moment';

/**
 * Turns the /admin/memberProfile answer into what the member profile page shows.
 * Every value is either readable text or null ("Not Provided" in the page). 0 and "No" are values,
 * never treated as missing.
 */

export type Tone = 'green' | 'amber' | 'red' | 'slate' | 'blue' | 'pink' | 'violet' | 'sky' | 'brand' | 'gold';

export interface MemberField {
  label: string;
  value: string | null;
  /** Shown as chips (hobbies, preference lists). */
  chips?: string[];
  wide?: boolean;
}

export interface MemberSection {
  key: string;
  title: string;
  icon: string;
  tone: Tone;
  complete: boolean | null;
  fields: MemberField[];
  empty?: boolean;
}

export interface Badge {
  label: string;
  tone: Tone;
  icon?: string;
}

export interface MemberPhoto {
  id: number | null;
  url: string;
  file: string;
  status: string;
  statusLabel: string;
  tone: Tone;
  isProfilePhoto: boolean;
  uploadedAt: string | null;
}

export interface MemberDocument {
  id: number;
  kind: 'horoscope' | 'idProof' | 'paymentSlip';
  title: string;
  icon: string;
  url: string;
  file: string;
  isPdf: boolean;
  approved: boolean;
  rejected: boolean;
  approveRoute: string;
}

export interface UsageRow {
  label: string;
  icon: string;
  unlimited: boolean;
  included: boolean;
  allocated: number | null;
  used: number | null;
  remaining: number | null;
  percentUsed: number;
  state: string;
  tone: Tone;
  passive: boolean;
}

export interface MemberView {
  id: string;
  name: string;
  initials: string;
  /** First picture to try in the summary (the first uploaded photo; see mainPhotos). */
  photoUrl: string;
  /**
   * Admin summary picture, best first: every uploaded photo in upload order (whatever its
   * approval status or the member's chosen profile picture), then the profile picture file if
   * it is not one of them (older migrated profiles). The page moves to the next one when an
   * image fails to load, and shows the default avatar when none is left.
   */
  mainPhotos: { url: string; index: number }[];
  defaultAvatar: string;
  hasRealPhoto: boolean;
  gender: string | null;
  age: number | null;
  headline: string[];
  facts: { icon: string; label: string; value: string | null }[];
  badges: Badge[];
  sourceSite: string | null;
  completion: { percent: number; completed: number; total: number; missing: string[] };
  registeredAt: string | null;
  lastLogin: string | null;
  loginCount: number;
  /** Banner rules the page always had: approve when the profile is complete (or the member is
   *  still pending) and no plan is active yet. */
  canApprove: boolean;
  isComplete: boolean;
  planActive: boolean;
  sections: MemberSection[];
  about: string | null;
  partner: MemberField[] | null;
  photos: MemberPhoto[];
  documents: MemberDocument[];
  membership: {
    status: string;
    statusLabel: string;
    tone: Tone;
    name: string | null;
    facts: MemberField[];
    usage: UsageRow[];
    history: { name: string; activatedAt: string | null; expiresAt: string | null; current: boolean }[];
  };
}

export interface ViewUrls {
  imageUrl: string;
  horoscopeUrl: string;
  idProofUrl: string;
  paymentSlipUrl: string;
}

const NO_PHOTO = /no_profile_picture/i;
const DATE_INPUTS = ['YYYY-MM-DD HH:mm:ss', 'YYYY-MM-DDTHH:mm:ss.SSSZ', 'YYYY-MM-DD', moment.ISO_8601];

/** Readable text or null. Arrays are joined; blank strings and "null" strings count as missing. */
export function text(v: any): string | null {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) {
    const items = v.map(text).filter((x): x is string => !!x);
    return items.length ? items.join(', ') : null;
  }
  if (typeof v === 'object') return null;
  const s = String(v).replace(/\s+/g, ' ').trim();
  return s === '' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined' ? null : s;
}

function list(v: any): string[] {
  if (Array.isArray(v)) return v.map(text).filter((x): x is string => !!x);
  const s = text(v);
  return s ? s.split(',').map((x) => x.trim()).filter(Boolean) : [];
}

export function formatDate(v: any, withTime = false): string | null {
  const s = text(v);
  if (!s || /^0000-00-00/.test(s)) return null;
  const m = moment(s, DATE_INPUTS);
  if (!m.isValid()) return s;
  return m.format(withTime ? 'DD MMM YYYY, hh:mm A' : 'DD MMM YYYY');
}

function ageFrom(dob: any, fallback: any): number | null {
  const s = text(dob);
  if (s) {
    const m = moment(s, ['YYYY-MM-DD', 'DD-MM-YYYY', moment.ISO_8601]);
    if (m.isValid()) {
      const years = moment().diff(m, 'years');
      if (years >= 0 && years < 130) return years;
    }
  }
  const n = Number(fallback);
  return fallback !== null && fallback !== undefined && fallback !== '' && Number.isFinite(n) && n > 0 ? n : null;
}

function count(v: any): string | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : text(v);
}

function joinParts(...parts: any[]): string | null {
  const items = parts.map(text).filter((x): x is string => !!x);
  return items.length ? items.join(', ') : null;
}

function phone(code: any, no: any): string | null {
  const n = text(no);
  if (!n) return null;
  const c = text(code);
  return c && !n.startsWith('+') ? `+${c.replace(/^\+/, '')} ${n}` : n;
}

function range(from: any, to: any, suffix = ''): string | null {
  const a = text(from);
  const b = text(to);
  if (a && b) return `${a} – ${b}${suffix}`;
  if (a) return `From ${a}${suffix}`;
  if (b) return `Up to ${b}${suffix}`;
  return null;
}

function field(label: string, value: any, extra: Partial<MemberField> = {}): MemberField {
  return { label, value: typeof value === 'string' || value === null ? value : text(value), ...extra };
}

function chipsField(label: string, v: any, emptyText: string | null = null): MemberField {
  const chips = list(v);
  return { label, value: chips.length ? chips.join(', ') : emptyText, chips: chips.length ? chips : undefined, wide: chips.length > 3 };
}

function photoTone(status: string): Tone {
  if (status === 'approved') return 'green';
  if (status === 'reject' || status === 'rejected') return 'red';
  return 'amber';
}

function usageTone(state: string): Tone {
  switch (state) {
    case 'available':
      return 'green';
    case 'low':
      return 'amber';
    case 'exhausted':
      return 'red';
    case 'unlimited':
      return 'violet';
    default:
      return 'slate';
  }
}

/**
 * Photos in the order they were uploaded: by row id (auto-increment, so upload order, also for
 * migrated rows that share one import date), then by upload date, then as the API listed them.
 */
export function photoUploadOrder<T extends { id?: any; created_At?: any; uploadedAt?: any }>(rows: T[]): T[] {
  const num = (v: any) => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v));
  const time = (v: any) => {
    const t = v ? new Date(v).getTime() : NaN;
    return isNaN(t) ? null : t;
  };
  const cmp = (a: number | null, b: number | null) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a - b);
  return rows
    .map((row, i) => ({ row, i }))
    .sort(
      (a, b) =>
        cmp(num(a.row.id), num(b.row.id)) ||
        cmp(time(a.row.uploadedAt ?? a.row.created_At), time(b.row.uploadedAt ?? b.row.created_At)) ||
        a.i - b.i
    )
    .map((x) => x.row);
}

export function buildMemberView(res: any, urls: ViewUrls): MemberView {
  const m = res.member || {};
  const acc = res.account || {};
  const rel = res.religion || {};
  const loc = res.location || {};
  const fam = res.family || {};
  const phy = res.physical || {};
  const life = res.lifestyle || {};
  const edu = res.education || {};
  const hor = res.horoscope || {};
  const sections = (res.completion && res.completion.sections) || {};

  const gender = text(m.user_gender);
  const g = (gender || '').toLowerCase();
  const defaultAvatar =
    g === 'female' ? 'assets/images/avatar-female.svg' : g === 'male' ? 'assets/images/avatar-male.svg' : 'assets/images/default-avatar.svg';
  const profileFile = text(m.user_profile_image);
  const hasRealPhoto = !!profileFile && !NO_PHOTO.test(profileFile);

  const name = [text(m.user_fname), text(m.user_lname)].filter(Boolean).join(' ') || text(m.user_full_name) || 'Unnamed member';
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
  const age = ageFrom(m.user_dob, m.user_age);

  // ---- status badges (colours as elsewhere in the admin: green ok, amber waiting, red blocked)
  const badges: Badge[] = [];
  const userStatus = text(m.user_status);
  if (userStatus) {
    badges.push({
      label: userStatus === 'Approved' ? 'Approved' : `${userStatus} Approval`,
      tone: userStatus === 'Approved' ? 'green' : 'amber',
      icon: userStatus === 'Approved' ? 'fa-solid fa-circle-check' : 'fa-solid fa-hourglass-half',
    });
  }
  const accStatus = text(acc.status);
  if (accStatus) {
    const active = accStatus.toLowerCase() === 'active';
    badges.push({ label: active ? 'Account Active' : `Account ${accStatus[0].toUpperCase()}${accStatus.slice(1)}`, tone: active ? 'green' : 'red', icon: active ? 'fa-solid fa-user-check' : 'fa-solid fa-user-lock' });
  }
  badges.push(
    Number(m.user_mail_varification) === 1
      ? { label: 'Email Verified', tone: 'blue', icon: 'fa-solid fa-envelope-circle-check' }
      : { label: 'Email Not Verified', tone: 'slate', icon: 'fa-regular fa-envelope' }
  );
  badges.push(
    Number(m.user_phone_varification) === 1
      ? { label: 'Phone Verified', tone: 'blue', icon: 'fa-solid fa-phone' }
      : { label: 'Phone Not Verified', tone: 'slate', icon: 'fa-solid fa-phone-slash' }
  );
  if (Number(m.marriage_status) === 1) badges.push({ label: 'Married', tone: 'pink', icon: 'fa-solid fa-ring' });
  if (Number(m.spotlight) === 1) badges.push({ label: 'Spotlight', tone: 'gold', icon: 'fa-solid fa-star' });

  // ---- completion / approval banner (same rules the page always used)
  const completion = res.completion || { percent: 0, completed: 0, total: 0, sections: {} };
  const sectionNames: { [k: string]: string } = {
    basic: 'Basic details', religion: 'Religion', education: 'Education & career', family: 'Family', location: 'Location',
    physical: 'Physical details', about: 'About me', lifestyle: 'Habits & hobbies', horoscope: 'Horoscope', photos: 'Photos',
    partnerPreference: 'Partner preference',
  };
  const missing = Object.keys(sections).filter((k) => !sections[k]).map((k) => sectionNames[k] || k);
  const isComplete = completion.total > 0 && completion.completed === completion.total;
  const planActive = Number(m.user_membership_plan_active) === 1;
  const canApprove = !planActive && (isComplete || userStatus === 'Pending');

  const location = joinParts(loc.user_city, loc.user_state, loc.user_country);
  const plan = res.membership && res.membership.membership;

  const headline = [
    age !== null ? `${age} yrs` : null,
    gender,
    text(phy.height_label)?.replace(/ \(.*\)$/, '') || null,
    text(m.user_marital_status),
  ].filter((x): x is string => !!x);

  const facts = [
    { icon: 'fa-solid fa-om', label: 'Religion / Caste', value: joinParts(rel.user_religion, rel.user_caste) },
    { icon: 'fa-solid fa-location-dot', label: 'Location', value: location },
    { icon: 'fa-solid fa-briefcase', label: 'Occupation', value: text(edu.user_occupation) || text(edu.user_deg) },
    { icon: 'fa-solid fa-graduation-cap', label: 'Education', value: text(edu.user_highest_education) },
    { icon: 'fa-solid fa-crown', label: 'Membership', value: plan && plan.name ? `${plan.name}${plan.status === 'expired' ? ' (expired)' : ''}` : text(m.user_membership_plan_type) },
  ];

  // ---- detail sections
  const married = !!text(m.user_marital_status) && text(m.user_marital_status) !== 'Single';
  const personal: MemberField[] = [
    field('Full Name', name),
    field('Profile Created By', text(m.user_profileType)),
    field('Date of Birth', formatDate(m.user_dob)),
    field('Age', age !== null ? `${age} years` : null),
    field('Gender', gender),
    field('Marital Status', text(m.user_marital_status)),
    ...(married ? [field('Children', count(m.user_child))] : []),
    field('Mother Tongue', text(m.user_mother_toungh)),
    field('Height', text(phy.height_label)),
    field('Weight', text(phy.user_weight) ? `${text(phy.user_weight)} kg` : null),
    field('Body Type', text(phy.user_body_type)),
    field('Complexion', text(phy.user_complextion)),
    field('Physical Status', text(phy.user_physical_status)),
  ];

  const contact: MemberField[] = [
    field('Mobile Number', phone(m.country_code, text(acc.phone) || m.user_phone_no)),
    field('WhatsApp Number', phone(m.whats_app_c_code, m.user_whatsapp_no)),
    field('Email Address', text(m.user_email) || text(acc.email)),
    field('Country', text(loc.user_country)),
    field('State', text(loc.user_state)),
    field('City', text(loc.user_city)),
    field('Current Address', text(loc.user_Address), { wide: true }),
    field(
      'Permanent Address',
      text(loc.user_current_and_permanent_address_same) === 'Yes'
        ? 'Same as current address'
        : joinParts(loc.user_Permanent_Address, loc.user_Permanent_city, loc.user_Permanent_state, loc.user_Permanent_country),
      { wide: true }
    ),
  ];

  const hasHoroscope = text(hor.user_horoscope);
  const religion: MemberField[] = [
    field('Religion', text(rel.user_religion)),
    field('Caste', text(rel.user_caste)),
    field('Sub-caste', text(rel.user_subcaste)),
    field('Gotra', text(hor.user_gotra)),
    field('Rashi', text(hor.zodiac_label) || text(hor.user_zodiacs)),
    field('Nakshatra', text(hor.user_nakhyatra)),
    field('Manglik', hasHoroscope === 'No' ? null : text(hor.user_mangalik)),
    field('Horoscope Available', hasHoroscope),
    field('Time of Birth', text(hor.user_dateoftime)),
    field('Place of Birth', text(hor.user_dateofplace)),
  ];

  const career: MemberField[] = [
    field('Highest Education', text(edu.user_highest_education)),
    field('Additional Qualification', text(edu.user_additional_education)),
    field('Occupation', text(edu.user_occupation)),
    field('Designation', text(edu.user_deg)),
    field('Employed In', text(edu.user_employed_In)),
    field('Annual Income', text(edu.annual_income_label)),
    field('Work Location', text(edu.user_occupation_location)),
    field('Organization / Details', text(edu.user_occupation_details), { wide: true }),
  ];

  const family: MemberField[] = [
    field("Father's Name", text(fam.user_father_name)),
    field("Father's Occupation", text(fam.user_father_occupation)),
    field("Mother's Name", text(fam.user_mother_name)),
    field("Mother's Occupation", text(fam.user_mothers_occupation)),
    field('Brothers (Married / Unmarried)', count(fam.user_no_of_married_brother) !== null || count(fam.user_no_of_unmarried_brother) !== null
      ? `${count(fam.user_no_of_married_brother) ?? '–'} / ${count(fam.user_no_of_unmarried_brother) ?? '–'}` : null),
    field('Sisters (Married / Unmarried)', count(fam.user_no_of_married_sister) !== null || count(fam.user_no_of_unmarried_sister) !== null
      ? `${count(fam.user_no_of_married_sister) ?? '–'} / ${count(fam.user_no_of_unmarried_sister) ?? '–'}` : null),
    field('Family Type', text(fam.user_family_type)),
    field('Family Status', text(fam.user_family_status)),
    field('Family Values', text(fam.user_family_value)),
  ];

  const lifestyle: MemberField[] = [
    field('Food Habits', text(life.user_diet)),
    field('Smoking', text(life.user_smoking)),
    field('Drinking', text(life.user_drinking)),
    chipsField('Hobbies & Interests', life.user_like),
  ];

  const sectionsList: MemberSection[] = [
    { key: 'personal', title: 'Personal Information', icon: 'fa-solid fa-user', tone: 'brand', complete: !!(sections.basic && sections.physical), fields: personal },
    { key: 'contact', title: 'Contact & Location', icon: 'fa-solid fa-address-book', tone: 'blue', complete: !!sections.location, fields: contact },
    { key: 'religion', title: 'Religion & Horoscope', icon: 'fa-solid fa-om', tone: 'gold', complete: !!(sections.religion && sections.horoscope), fields: religion },
    { key: 'career', title: 'Education & Career', icon: 'fa-solid fa-graduation-cap', tone: 'violet', complete: !!sections.education, fields: career },
    { key: 'family', title: 'Family Information', icon: 'fa-solid fa-people-roof', tone: 'pink', complete: !!sections.family, fields: family },
    { key: 'lifestyle', title: 'Lifestyle', icon: 'fa-solid fa-mug-hot', tone: 'sky', complete: !!sections.lifestyle, fields: lifestyle },
  ];

  // ---- partner preference (an empty list there means "no preference", not missing data)
  const p = res.partnerPreference;
  const any = 'Any';
  const partner: MemberField[] | null = p
    ? [
        field('Age', range(p.from_user_age, p.to_user_age, ' yrs') || any),
        field('Height', range(p.min_height_label, p.max_height_label) || any),
        chipsField('Marital Status', p.user_marital_status, any),
        chipsField('Religion', p.user_religion, any),
        chipsField('Caste', p.user_cast, any),
        chipsField('Mother Tongue', p.user_mother_toungh, any),
        chipsField('Education', p.user_highest_education, any),
        chipsField('Occupation', p.user_occupation, any),
        chipsField('Designation', p.user_deg, any),
        chipsField('Employed In', p.user_employed_In, any),
        field('Annual Income', range(p.min_income_label, p.max_income_label) || any),
        chipsField('Country', p.user_country, any),
        chipsField('State', p.user_state, any),
        chipsField('City', p.user_city, any),
        chipsField('Complexion', p.user_complextion, any),
        chipsField('Body Type', p.user_body_type, any),
        chipsField('Family Values', p.user_family_value, any),
        chipsField('Family Status', p.user_family_status, any),
        chipsField('Rashi', p.user_zodiacs, any),
        chipsField('Nakshatra', p.user_nakshatra, any),
        chipsField('Gotra', p.user_gotra, any),
        field('Manglik', text(p.user_mangalik) || any),
      ]
    : null;

  // ---- photos and documents
  const photos: MemberPhoto[] = (res.photos || []).map((ph: any) => {
    const status = String(ph.status || 'pending').toLowerCase();
    return {
      id: ph.id === null || ph.id === undefined || ph.id === '' || isNaN(Number(ph.id)) ? null : Number(ph.id),
      url: urls.imageUrl + ph.file,
      file: ph.file,
      status,
      statusLabel: status === 'approved' ? 'Approved' : status === 'reject' || status === 'rejected' ? 'Rejected' : 'Pending',
      tone: photoTone(status),
      isProfilePhoto: !!ph.isProfilePhoto,
      uploadedAt: formatDate(ph.uploadedAt, true),
    };
  });
  // first uploaded photo, read before the gallery is re-sorted (upload date and file are untouched)
  const uploadOrder = photoUploadOrder<any>(res.photos || []);
  // the current profile picture first
  photos.sort((a, b) => Number(b.isProfilePhoto) - Number(a.isProfilePhoto));
  const mainPhotos: { url: string; index: number }[] = [];
  for (const ph of uploadOrder) {
    const file = text(ph.file);
    if (!file || NO_PHOTO.test(file) || mainPhotos.some((x) => x.url === urls.imageUrl + file)) continue;
    mainPhotos.push({ url: urls.imageUrl + file, index: photos.findIndex((x) => x.file === ph.file) });
  }
  if (hasRealPhoto && !mainPhotos.some((x) => x.url === urls.imageUrl + profileFile)) {
    mainPhotos.push({ url: urls.imageUrl + profileFile, index: photos.findIndex((x) => x.file === profileFile) });
  }

  const docs = res.documents || {};
  const toDocs = (rows: any[], kind: MemberDocument['kind'], title: string, icon: string, base: string, approveRoute: string): MemberDocument[] =>
    (rows || []).map((d: any) => ({
      id: Number(d.id),
      kind,
      title,
      icon,
      url: base + d.file,
      file: d.file,
      isPdf: /\.pdf$/i.test(String(d.file || '')),
      approved: !!d.approved,
      rejected: !!d.rejected,
      approveRoute,
    }));
  const documents = [
    ...toDocs(docs.horoscope, 'horoscope', 'Horoscope', 'fa-solid fa-scroll', urls.horoscopeUrl, '/approve/Horoscopeapprovel-page'),
    ...toDocs(docs.idProof, 'idProof', 'Identity Proof', 'fa-solid fa-id-card', urls.idProofUrl, '/approve/idapprovel-page'),
    ...toDocs(docs.paymentSlip, 'paymentSlip', 'Payment Slip', 'fa-solid fa-receipt', urls.paymentSlipUrl, '/approve/salapprovel-page'),
  ];

  // ---- membership
  const ms = res.membership || {};
  const mp = ms.membership || { status: 'none' };
  const statusLabel = mp.status === 'active' ? 'Active' : mp.status === 'expired' ? 'Expired' : 'No Active Plan';
  const price =
    mp.amount === null || mp.amount === undefined ? null : mp.free || Number(mp.amount) === 0 ? 'Free' : `${mp.currency || '₹'} ${Number(mp.amount).toLocaleString('en-IN')}`;
  const usage: UsageRow[] = (ms.activities || []).map((a: any) => ({
    label: a.label,
    icon: a.icon,
    unlimited: !!a.unlimited,
    included: !!a.included,
    allocated: a.allocated,
    used: a.used,
    remaining: a.remaining,
    percentUsed: a.allocated ? Math.min(100, Math.round((Number(a.used) / Number(a.allocated)) * 100)) : 0,
    state: a.state,
    tone: usageTone(a.state),
    passive: !!a.passive,
  }));

  return {
    id: m.user_id,
    name,
    initials,
    photoUrl: mainPhotos.length ? mainPhotos[0].url : defaultAvatar,
    mainPhotos,
    defaultAvatar,
    hasRealPhoto,
    gender,
    age,
    headline,
    facts,
    badges,
    sourceSite: text(m.data_come_from),
    completion: { percent: completion.percent || 0, completed: completion.completed || 0, total: completion.total || 0, missing },
    registeredAt: formatDate(m.user_creation_date_time, true) || formatDate(acc.createdAt, true),
    lastLogin: formatDate(res.activity && res.activity.lastLogin, true),
    loginCount: (res.activity && res.activity.loginCount) || 0,
    canApprove,
    isComplete,
    planActive,
    sections: sectionsList,
    about: text(res.about && res.about.user_about),
    partner,
    photos,
    documents,
    membership: {
      status: mp.status,
      statusLabel,
      tone: mp.status === 'active' ? 'green' : mp.status === 'expired' ? 'red' : 'slate',
      name: mp.name || text(m.user_membership_plan_type),
      facts: [
        field('Plan', mp.name || text(m.user_membership_plan_type)),
        field('Price', price),
        field('Activated On', formatDate(mp.activatedAt, true)),
        field('Expires On', formatDate(mp.expiresAt, true)),
        field('Days Left', mp.status === 'active' ? String(mp.daysLeft ?? 0) : mp.status === 'expired' ? '0' : null),
        field('Activation Mode', text(mp.activationMode) ? String(mp.activationMode)[0].toUpperCase() + String(mp.activationMode).slice(1) : null),
      ],
      usage,
      history: (ms.history || []).map((h: any) => ({
        name: h.name || h.type || 'Plan',
        activatedAt: formatDate(h.activatedAt),
        expiresAt: formatDate(h.expiresAt),
        current: !!h.current,
      })),
    },
  };
}
