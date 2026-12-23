/**
 * Profile completion — same weights as NavBarComponent.borgerclicked() so the
 * header drawer and My Profile always show the same percentage (max 100):
 *   9 profile sections × 7  + partner preference × 6 + physical × 6
 *   + 1 when user_profile_status === 'Completed'
 *   + 6 each for: photos, horoscope upload, ID proof, income/payment slip.
 */
export interface CompletionUploads {
  photos: boolean;
  horoscope: boolean;
  idProof: boolean;
  paymentSlip: boolean;
}

export interface CompletionItem {
  /** Section anchor on the My Profile page, or a route for upload items. */
  key: string;
  label: string;
  done: boolean;
  route?: string;
}

const SECTIONS: { field: string; weight: number; key: string; label: string; route?: string }[] = [
  { field: 'user_info', weight: 7, key: 'basic', label: 'Basic information' },
  { field: 'user_religion', weight: 7, key: 'religion', label: 'Religion & community' },
  { field: 'user_education_occupations', weight: 7, key: 'education', label: 'Education & career' },
  { field: 'user_locations', weight: 7, key: 'location', label: 'Location' },
  { field: 'user_family', weight: 7, key: 'family', label: 'Family details' },
  { field: 'user_physical_details', weight: 6, key: 'physical', label: 'Physical details' },
  { field: 'user_diet_hobbies', weight: 7, key: 'lifestyle', label: 'Lifestyle' },
  { field: 'user_horoscope_deatils', weight: 7, key: 'horoscope', label: 'Horoscope details' },
  { field: 'user_about', weight: 7, key: 'about', label: 'About me' },
  { field: 'user_partnerpreference', weight: 6, key: 'preferences', label: 'Partner preferences', route: '/v1/my-preference' },
  { field: 'user_profile_images', weight: 7, key: 'photos', label: 'Profile photo' },
];

const hasData = (v: any) => !!v && typeof v === 'object' && Object.keys(v).length > 0;

export function computeProfileCompletion(profile: any, uploads: CompletionUploads) {
  let percent = 0;
  const items: CompletionItem[] = [];
  for (const s of SECTIONS) {
    const done = hasData(profile?.[s.field]);
    if (done) percent += s.weight;
    items.push({ key: s.key, label: s.label, done, route: s.route });
  }
  if (profile?.user_profile_status === 'Completed') percent += 1;

  const extra: [keyof CompletionUploads, string, string][] = [
    ['photos', 'Photos uploaded', '/v1/upload_photo'],
    ['horoscope', 'Horoscope uploaded', '/v1/upload-horoscope'],
    ['idProof', 'ID proof uploaded', '/v1/upload_id_proof'],
    ['paymentSlip', 'Income proof uploaded', '/v1/upload_payment_slip'],
  ];
  for (const [k, label, route] of extra) {
    if (uploads[k]) percent += 6;
    items.push({ key: 'upload-' + k, label, done: uploads[k], route });
  }
  return { percent: Math.min(100, percent), items, missing: items.filter((i) => !i.done) };
}

/** Completion bar colour: brand red at 0% blending through amber to green at 100% (My Profile + header drawer). */
export function completionColor(percent: number): string {
  const p = Math.max(0, Math.min(100, percent || 0)) / 100;
  // hue 352 (red) -> 38 (amber) -> 142 (green), via the short way round the wheel
  const hue = p < 0.5 ? (352 + p * 2 * 46) % 360 : 38 + (p - 0.5) * 2 * 104;
  const sat = 72 - p * 10;
  const light = 44 - p * 6;
  return `hsl(${Math.round(hue)}, ${Math.round(sat)}%, ${Math.round(light)}%)`;
}
