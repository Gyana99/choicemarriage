#!/usr/bin/env node
'use strict';

/**
 * Website registry of the central sync. Run ON THE CENTRAL PLATFORM's server (its .env points at
 * the central database, which has 20261223_central_sync_receiver.sql):
 *
 *   node scripts/central-sync-site.js list
 *   node scripts/central-sync-site.js add <site-id> "<name>" [--domain=x] [--admin-domain=x] [--api=url] [--legacy=src1,src2] [--events=A,B]
 *   node scripts/central-sync-site.js rotate <site-id>             new API key (the old one stops at once)
 *   node scripts/central-sync-site.js domain <site-id> <domain>    informational only
 *   node scripts/central-sync-site.js enable|disable <site-id>     whole website on / off
 *   node scripts/central-sync-site.js sync-on|sync-off <site-id>   accept events or not
 *   node scripts/central-sync-site.js failed <site-id>             the latest refused, conflicting or failed events
 *   node scripts/central-sync-site.js member <site-id> <user-id>   the latest events of one member
 *
 * add and rotate print the API key ONCE; only its SHA-256 is stored. Put it in that website's
 * CENTRAL_API_KEY. Nothing else needs changing for a new website.
 */
const db = require('../src/config/database');
const receiver = require('../src/services/centralSync/receiver');

const [cmd, siteId, ...rest] = process.argv.slice(2);
const flags = Object.fromEntries(rest.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s).slice(0, 2)));
const words = rest.filter((a) => !a.startsWith('--'));

async function set(sql, params) {
  const r = await db.query(sql, params);
  if (!r.affectedRows) throw new Error(`unknown site ${siteId}`);
  console.log('done');
}

async function main() {
  switch (cmd) {
    case 'list': {
      const rows = await db.query(
        `SELECT s.site_id, s.name, s.domain, s.status, s.sync_enabled, s.allowed_events,
                (SELECT COUNT(*) FROM sync_member_map m WHERE m.site_id = s.site_id) AS members,
                (SELECT MAX(received_at) FROM sync_inbox i WHERE i.site_id = s.site_id) AS last_event
           FROM sync_site s ORDER BY s.site_id`
      );
      console.table(rows);
      return;
    }
    case 'add': {
      const key = await receiver.registerSite(db, {
        siteId, name: words[0], domain: flags.domain || null, adminDomain: flags['admin-domain'] || null,
        apiBaseUrl: flags.api || null, legacySources: flags.legacy || null, allowedEvents: flags.events || null,
      });
      console.log(`Website "${siteId}" added.\nCENTRAL_SYNC_SITE_ID=${siteId}\nCENTRAL_API_KEY=${key}\n(the key is shown only now)`);
      return;
    }
    case 'rotate':
      console.log(`CENTRAL_API_KEY=${await receiver.rotateKey(db, siteId)}\n(the key is shown only now; the old key no longer works)`);
      return;
    case 'domain':
      return set('UPDATE sync_site SET domain = ? WHERE site_id = ?', [words[0] || null, siteId]);
    case 'enable':
    case 'disable':
      return set('UPDATE sync_site SET status = ? WHERE site_id = ?', [cmd === 'enable' ? 'active' : 'disabled', siteId]);
    case 'sync-on':
    case 'sync-off':
      return set('UPDATE sync_site SET sync_enabled = ? WHERE site_id = ?', [cmd === 'sync-on' ? 1 : 0, siteId]);
    case 'failed':
    case 'member': {
      const rows = await db.query(
        `SELECT event_id, event_type, source_member_id, source_record_id, result, http_status, error_code, message, attempts, received_at FROM sync_inbox
          WHERE site_id = ? AND ${cmd === 'failed' ? "result NOT IN ('applied', 'unchanged', 'stale')" : 'source_member_id = ?'} ORDER BY received_at DESC LIMIT 100`,
        cmd === 'failed' ? [siteId] : [siteId, words[0] || '']
      );
      if (rows.length) console.table(rows);
      else console.log('nothing found');
      return;
    }
    default:
      console.log('Usage: see the comment at the top of scripts/central-sync-site.js');
      process.exitCode = 1;
  }
}

main()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => db.close());
