/**
 * The nine approval queues of Admin → Approve and how each one is shown. One shared page
 * (ApprovalQueueComponent) reads this; the server side is /admin/approvals (approvalsController.js).
 */
export type ApprovalKind = 'user' | 'photo' | 'idProof' | 'horoscope' | 'sal' | 'gender' | 'email' | 'mobile' | 'whatsapp';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';
export type ApprovalGroup = 'user' | 'photo' | 'doc' | 'change';

export interface ApprovalKindConfig {
  kind: ApprovalKind;
  group: ApprovalGroup;
  route: string;
  title: string;
  /** Short name used in sentences ("this ID proof"). */
  noun: string;
  description: string;
  icon: string;
  tone: string;
  /** Section of the home page. */
  section: 'member' | 'content' | 'change';
  /** Labels of the three states for this queue. */
  labels: Record<ApprovalStatus, string>;
  /** Document folder under storage/ (doc kinds). */
  folder?: string;
  /** Endpoint of "upload for a member" (doc kinds). */
  upload?: 'idProofUplode' | 'horoscopeUplode' | 'paymentSlipUplode';
  /** Kind name for /admin/reviewDocument (doc kinds). */
  docKind?: 'idProof' | 'horoscope' | 'paymentSlip';
  /** Name of the value in the change e-mail (change kinds). */
  mailType?: string;
  valueLabel?: string;
  hasCode?: boolean;
  searchHint: string;
  /** Table of the record in the central sync log (queues shared with the central platform). */
  syncTable?: string;
}

const STATES = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };
const DOC_STATES = { pending: 'Pending review', approved: 'Verified', rejected: 'Rejected' };

export const APPROVAL_KINDS: Record<ApprovalKind, ApprovalKindConfig> = {
  user: {
    syncTable: 'user_info',
    kind: 'user', group: 'user', route: '/approve/userapprove-page', section: 'member',
    title: 'User Approval', noun: 'member profile', icon: 'fa-solid fa-user-check', tone: 'brand',
    description: 'New members waiting for approval. Approving activates the account with the default membership plan.',
    labels: { pending: 'Waiting', approved: 'Approved', rejected: 'Rejected' },
    searchHint: 'Search ID, name, email or phone',
  },
  photo: {
    syncTable: 'user_profile_images',
    kind: 'photo', group: 'photo', route: '/approve/profileimagepprove-page', section: 'member',
    title: 'Profile Image Approval', noun: 'photo', icon: 'fa-solid fa-image-portrait', tone: 'violet',
    description: 'Photos uploaded by members. Only approved photos are shown on the website.',
    labels: STATES, searchHint: 'Search ID, name, email or phone',
  },
  idProof: {
    syncTable: 'use_id_upload',
    kind: 'idProof', group: 'doc', route: '/approve/idapprovel-page', section: 'member',
    title: 'ID Proof Approval', noun: 'ID proof', icon: 'fa-solid fa-id-card', tone: 'blue',
    description: 'Identity documents uploaded to verify a profile. They are never shown to other members.',
    labels: DOC_STATES, folder: 'idproof', upload: 'idProofUplode', docKind: 'idProof',
    searchHint: 'Search ID, name, email or phone',
  },
  horoscope: {
    syncTable: 'use_horoscope_upload',
    kind: 'horoscope', group: 'doc', route: '/approve/Horoscopeapprovel-page', section: 'member',
    title: 'Horoscope Approval', noun: 'horoscope', icon: 'fa-solid fa-moon', tone: 'amber',
    description: 'Horoscope (kundli) documents. A verified horoscope can be viewed by members as their plan allows.',
    labels: DOC_STATES, folder: 'horoscope', upload: 'horoscopeUplode', docKind: 'horoscope',
    searchHint: 'Search ID, name, email or phone',
  },
  sal: {
    kind: 'sal', group: 'doc', route: '/approve/salapprovel-page', section: 'content',
    title: 'SAL Approval', noun: 'SAL document', icon: 'fa-solid fa-file-invoice', tone: 'teal',
    description: 'Documents of the "SAL" upload (stored as the payment / salary slip of the member). Verify or reject each one.',
    labels: DOC_STATES, folder: 'paymentslip', upload: 'paymentSlipUplode', docKind: 'paymentSlip',
    searchHint: 'Search ID, name, email or phone',
  },
  gender: {
    syncTable: 'gender_update',
    kind: 'gender', group: 'change', route: '/approve/genderchange-page', section: 'change',
    title: 'Gender Change', noun: 'gender change', icon: 'fa-solid fa-venus-mars', tone: 'pink',
    description: 'Members asking to correct their gender. Approving updates the profile; rejecting keeps the current gender.',
    labels: STATES, mailType: 'Gender', valueLabel: 'Gender', searchHint: 'Search ID, name, email or phone',
  },
  email: {
    syncTable: 'email_id_update',
    kind: 'email', group: 'change', route: '/approve/emailidchange-page', section: 'change',
    title: 'Email ID Change', noun: 'email change', icon: 'fa-solid fa-envelope-circle-check', tone: 'blue',
    description: 'New login email addresses. The current address stays in use until the change is approved.',
    labels: STATES, mailType: 'Email Id', valueLabel: 'Email', searchHint: 'Search ID, name, current or new email',
  },
  mobile: {
    syncTable: 'mobile_no_update',
    kind: 'mobile', group: 'change', route: '/approve/mobilechange-page', section: 'change',
    title: 'Mobile Number Change', noun: 'mobile number change', icon: 'fa-solid fa-mobile-screen', tone: 'green',
    description: 'New login mobile numbers. Rejecting keeps the current number; approving also changes the login.',
    labels: STATES, mailType: 'Mobile Number', valueLabel: 'Mobile', hasCode: true, searchHint: 'Search ID, name, current or new number',
  },
  whatsapp: {
    syncTable: 'whatsapp_no_update',
    kind: 'whatsapp', group: 'change', route: '/approve/whatsappchange-page', section: 'change',
    title: 'WhatsApp Number Change', noun: 'WhatsApp number change', icon: 'fa-brands fa-whatsapp', tone: 'teal',
    description: 'New WhatsApp numbers. The registered mobile number (login) is not changed by these requests.',
    labels: STATES, mailType: 'WhatsApp Number', valueLabel: 'WhatsApp', hasCode: true, searchHint: 'Search ID, name, current or new number',
  },
};

export interface ApprovalRow {
  id: number;
  user_id: string;
  name: string | null;
  gender: string | null;
  photo: string | null;
  phone: string | null;
  phone_code: string | null;
  email: string | null;
  dob: string | null;
  age: number | null;
  member_status: string | null;
  profile_exists: boolean;
  status: ApprovalStatus;
  created_at: string | null;
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  // user
  completed?: boolean;
  marital_status?: string | null;
  created_by?: string | null;
  plan_active?: number | null;
  privacy?: string | null;
  // photo / doc
  file?: string | null;
  is_profile?: boolean;
  member_pending?: number;
  // change
  old_value?: string | null;
  new_value?: string | null;
  new_code?: string | null;
  current_value?: string | null;
  current_code?: string | null;
}

export interface ApprovalCounts {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
}
