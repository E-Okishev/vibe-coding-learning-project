import {
  ensureContactAuthField,
  ensureContactInviteLinkField,
  ensureContactInvitation,
  listContactsForInvitations,
} from './bitrixClient.js';

await ensureContactAuthField();
await ensureContactInviteLinkField();

const contacts = await listContactsForInvitations();
const stats = {
  total: contacts.length,
  created: 0,
  updated: 0,
  unchanged: 0,
  failed: 0,
};
const failures = [];

for (const contact of contacts) {
  try {
    const result = await ensureContactInvitation(contact.ID);

    if (result.created) {
      stats.created += 1;
    } else if (result.updated) {
      stats.updated += 1;
    } else {
      stats.unchanged += 1;
    }
  } catch (error) {
    stats.failed += 1;
    failures.push({
      contactId: contact.ID,
      error: error.message || 'Unknown error',
    });
  }
}

console.log(JSON.stringify({
  ...stats,
  failures,
}, null, 2));
