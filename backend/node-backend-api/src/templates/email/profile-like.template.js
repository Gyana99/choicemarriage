'use strict';

const { renderEmail, siteUrl, brandName } = require('./base.template');

/** Privacy: the sender is shown by public profile id only. */
module.exports = ({ name, senderProfileId }) => {
  const brand = brandName();
  return renderEmail({
  subject: `Someone Liked Your Profile – ${brand}`,
  title: 'Someone liked your profile',
  preheader: 'Someone has shown interest in your matrimonial profile.',
  name,
  before: ['Good news! Someone has shown interest in your matrimonial profile.'],
  highlight: { label: 'Profile ID', value: senderProfileId },
  after: [`Log in to your ${brand} account to view more information.`],
  button: { label: 'Login to Your Account', url: siteUrl('notification') },
  reason: `You received this e-mail because you have a ${brand} profile.`,
});
};
