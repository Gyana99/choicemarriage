'use strict';

const { renderEmail, siteUrl, brandName } = require('./base.template');

/** Privacy: public profile id only, and never the text of the message. */
module.exports = ({ name, senderProfileId }) => {
  const brand = brandName();
  return renderEmail({
  subject: `You Have a New Message – ${brand}`,
  title: 'You have a new message',
  preheader: `You have received a new message on ${brand}.`,
  name,
  before: [`You have received a new message on ${brand}.`],
  highlight: { label: 'Sender Profile ID', value: senderProfileId },
  after: ['Please log in to your account to read and reply to the message.'],
  button: { label: 'Open Messages', url: siteUrl('chat') },
  reason: `You received this e-mail because you have a ${brand} profile.`,
});
};
