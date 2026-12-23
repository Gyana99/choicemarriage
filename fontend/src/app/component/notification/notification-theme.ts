/**
 * Look of each notification type, keyed by the stored `notify_type` identifier (the types the app
 * creates — see CommonService.createNotification). Unknown types get the neutral theme.
 */
export interface NotificationTheme {
  label: string;
  icon: string;
  color: string;
  soft: string;
}

export const NOTIFICATION_THEMES: Record<string, NotificationTheme> = {
  PROFILE_VIEW_NOTIFICATION_OPERATION: { label: 'Profile viewed', icon: 'fa-regular fa-eye', color: '#2563EB', soft: '#EAF2FF' },
  LIKE_NOTIFICATION_OPERATION: { label: 'Profile liked', icon: 'fa-solid fa-heart', color: '#DB2777', soft: '#FCE7F3' },
  PROFILE_VIEW_FOR_PRIVATE_ACCOUNT_NOTIFICATION_OPERATION: { label: 'Profile view request', icon: 'fa-solid fa-user-lock', color: '#BE185D', soft: '#FCE7F0' },
  PROFILE_PRIVATE_ACCOUNT_ACCEPT_NOTIFICATION_OPERATION: { label: 'Request update', icon: 'fa-solid fa-user-check', color: '#047857', soft: '#DFF7ED' },
  PROFILE_INTEREST_ACCEPT_NOTIFICATION_OPERATION: { label: 'Interest accepted', icon: 'fa-solid fa-handshake', color: '#047857', soft: '#DFF7ED' },
  SEND_MESSAGE_NOTIFICATION_OPERATION: { label: 'New message', icon: 'fa-regular fa-comment-dots', color: '#4F46E5', soft: '#EEF0FF' },
  CONTACT_VIEW_NOTIFICATION_OPERATION: { label: 'Contact viewed', icon: 'fa-solid fa-phone', color: '#0F766E', soft: '#E0F5F2' },
  KUNDALI_REQUEST_NOTIFICATION_OPERATION: { label: 'Kundali request', icon: 'fa-solid fa-scroll', color: '#B45309', soft: '#FEF3C7' },
};

export const FALLBACK_NOTIFICATION_THEME: NotificationTheme = {
  label: 'Update',
  icon: 'fa-regular fa-bell',
  color: '#64748B',
  soft: '#F1F5F9',
};

export function notificationTheme(type: string | null | undefined): NotificationTheme {
  return (type && NOTIFICATION_THEMES[type]) || FALLBACK_NOTIFICATION_THEME;
}

/**
 * Stored notify_url values are absolute links built from the app URL of the device that created them
 * (often a different host). Only the path is used, and only if it is one of these internal routes.
 */
const SAFE_PATHS: RegExp[] = [
  /^\/chat(\/[A-Za-z0-9_-]{1,80})?$/,
  /^\/v1\/member-profile\/[A-Za-z0-9@._-]{1,60}$/,
  /^\/v1\/acceptance$/,
];

export function safeInternalPath(url: any): string | null {
  if (!url) return null;
  try {
    const u = new URL(String(url), window.location.origin);
    const path = u.pathname.replace(/\/{2,}/g, '/').replace(/\/$/, '');
    return SAFE_PATHS.some((re) => re.test(path)) ? path : null;
  } catch {
    return null;
  }
}
