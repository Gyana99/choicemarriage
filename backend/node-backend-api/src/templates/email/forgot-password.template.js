'use strict';

const { renderEmail, siteUrl, brandName } = require('./base.template');

module.exports = ({ name, token, expiryMinutes }) => {
  const brand = brandName();
  return renderEmail({
  subject: `Reset Your ${brand} Password`,
  title: 'Reset your password',
  preheader: `Use this link within ${expiryMinutes} minutes to choose a new password.`,
  name,
  before: [`We received a request to reset your ${brand} account password.`, 'Please click the button below to reset your password.'],
  button: { label: 'Reset Password', url: siteUrl(`auth/reset_link/${encodeURIComponent(token)}`) },
  closing: [`This link will expire after ${expiryMinutes} minutes.`, 'If you did not request a password reset, please ignore this email.'],
  showLink: true,
  reason: 'You received this e-mail because a password reset was requested for your account.',
});
};
