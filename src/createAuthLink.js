import { config } from './config.js';
import {
  ensureContactAuthField,
  ensureContactInviteLinkField,
  ensureContactInvitation,
} from './bitrixClient.js';

const contactId = Number(process.argv[2]);

if (!contactId) {
  console.error('Usage: npm run create:auth-link -- <contactId>');
  process.exit(1);
}

await ensureContactAuthField();
await ensureContactInviteLinkField();

const result = await ensureContactInvitation(contactId);

console.log(JSON.stringify({
  contactId,
  authFieldName: config.contactAuthField,
  inviteLinkFieldName: config.contactInviteLinkField,
  created: result.created,
  url: result.inviteUrl,
}, null, 2));
