'use strict';

/**
 * Example for a child website backend (Node.js 18.18+, no packages): sends one event to ChoiceMarriage.
 * Copy it into the child website project and call sendEvent() from its outbox worker, never from Angular.
 *
 * Settings of the child website server (.env):
 *   CHOICEMARRIAGE_API_URL=https://www.choicemarriage.com/node-api/v1/integration
 *   CHOICEMARRIAGE_SITE_ID=gopalabibaha
 *   CHOICEMARRIAGE_API_KEY=<shown once in the ChoiceMarriage admin panel>
 */
const fs = require('fs');
const path = require('path');

/** Statuses after which the same event may be sent again later. */
const RETRY = new Set([408, 425, 429, 500, 502, 503, 504]);

/**
 * @param {object} event
 *   id       UUID, created once with the event and reused for every attempt
 *   version  whole number that grows with every change, for example Date.now() when the change was saved
 *   method   'POST' | 'PUT' | 'PATCH'
 *   path     for example `/users/${encodeURIComponent(userId)}/profile`
 *   json     request body, or the registration data when there are photos
 *   form     form fields of a file upload, for example { documentId: '301' }
 *   files    [{ field: 'file' | 'photos', path: '/absolute/path/file.jpg' }]
 * @returns {Promise<{state: 'done'|'retry'|'failed', status: number, code?: string, answer?: object, retryAfter?: number}>}
 */
async function sendEvent(event) {
  const headers = {
    'X-Sync-Site': process.env.CHOICEMARRIAGE_SITE_ID,
    Authorization: `Bearer ${process.env.CHOICEMARRIAGE_API_KEY}`,
    'X-Event-Id': event.id,
    'X-Record-Version': String(event.version),
  };
  let body;
  if (event.files && event.files.length) {
    body = new FormData(); // sets its own Content-Type
    if (event.json) body.append('payload', JSON.stringify(event.json));
    for (const [k, v] of Object.entries(event.form || {})) body.append(k, String(v));
    for (const f of event.files) body.append(f.field, new Blob([await fs.promises.readFile(f.path)]), path.basename(f.path));
  } else {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(event.json);
  }

  let res;
  try {
    res = await fetch(`${process.env.CHOICEMARRIAGE_API_URL}${event.path}`, { method: event.method, headers, body, redirect: 'error', signal: AbortSignal.timeout(30000) });
  } catch (e) {
    return { state: 'retry', status: 0, code: e.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK' };
  }
  const answer = await res.json().catch(() => null);
  if (res.ok && answer && answer.success) return { state: 'done', status: res.status, answer };
  const code = (answer && answer.error && answer.error.code) || `HTTP_${res.status}`;
  if (code === 'STALE_VERSION') return { state: 'done', status: res.status, code, answer }; // newer data is already there
  if (RETRY.has(res.status) || !answer) return { state: 'retry', status: res.status, code, answer, retryAfter: Number(res.headers.get('retry-after')) || undefined };
  return { state: 'failed', status: res.status, code, answer }; // needs a correction or a person
}

module.exports = { sendEvent };
