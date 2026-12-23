'use strict';

const { renderEmail, siteUrl, brandName } = require('./base.template');

/** Privacy: the visitor is shown by public profile id only. */
module.exports = ({ name, senderProfileId }) => {
  const brand = brandName();
  return renderEmail({
  subject: `Someone Viewed Your Profile – ${brand}`,
  title: 'Someone viewed your profile',
  preheader: 'Someone recently viewed your matrimonial profile.',
  name,
  before: ['Someone recently viewed your matrimonial profile.'],
  highlight: { label: 'Visitor Profile ID', value: senderProfileId },
  after: ['Log in to your account to discover more.'],
  button: { label: 'View Profile Activity', url: siteUrl('v1/activity/who_view_my_profile_list') },
  reason: `You received this e-mail because you have a ${brand} profile.`,
});
};
