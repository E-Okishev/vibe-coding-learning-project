import { config } from './config.js';
import {
  addInviteLinkFieldToContactCard,
  ensureContactAuthField,
  ensureContactInviteLinkField,
} from './bitrixClient.js';

const authField = await ensureContactAuthField();
const inviteLinkField = await ensureContactInviteLinkField();
const cardUpdated = await addInviteLinkFieldToContactCard();

console.log(JSON.stringify({
  ok: Boolean(authField && inviteLinkField),
  authFieldName: config.contactAuthField,
  authFieldId: authField?.ID || null,
  inviteLinkFieldName: config.contactInviteLinkField,
  inviteLinkFieldId: inviteLinkField?.ID || null,
  contactCardUpdated: cardUpdated,
}, null, 2));
