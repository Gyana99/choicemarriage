'use strict';

const { renderEmail, siteUrl, brandName } = require('./base.template');

module.exports = ({ name, profileId }) => {
  const brand = brandName();
  return renderEmail({
  subject: `Welcome to ${brand} – Registration Successful`,
  title: 'Registration successful',
  preheader: `Your registration is complete. Your Profile ID is ${profileId}.`,
  name,
  before: [`Welcome to ${brand}!`, 'Your registration has been completed successfully.'],
  highlight: { label: 'Your Profile ID', value: profileId },
  after: ['Complete your matrimonial profile and start searching for your perfect life partner.'],
  button: { label: 'Complete Your Profile', url: siteUrl('v1/setup/profile') },
  reason: `You received this e-mail because this address was used to register on ${brand}.`,
});
};
