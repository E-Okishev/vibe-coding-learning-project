import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(projectRoot, '.env');
const vercelPublicUrl = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '';

if (fs.existsSync(envPath)) {
  const content = fs.readFileSync(envPath, 'utf8');

  for (const line of content.split('\n')) {
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const separatorIndex = trimmed.indexOf('=');

    if (separatorIndex === -1) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    const value = trimmed.slice(separatorIndex + 1).trim();

    if (key && !process.env[key]) {
      process.env[key] = value.replace(/^["']|["']$/g, '');
    }
  }
}

export const config = {
  port: Number(process.env.PORT || 4173),
  host: process.env.HOST || '127.0.0.1',
  bitrixWebhookUrl: process.env.B24_WEBHOOK_URL || '',
  contactAuthField: process.env.B24_CONTACT_AUTH_FIELD || 'UF_CRM_LK_TOKEN',
  contactInviteLinkField: process.env.B24_CONTACT_INVITE_LINK_FIELD || 'UF_CRM_LK_INVITE_URL',
  publicUrl: process.env.LK_PUBLIC_URL || vercelPublicUrl || `http://${process.env.HOST || '127.0.0.1'}:${process.env.PORT || 4173}`,
  eventHandlerUrl: process.env.B24_EVENT_HANDLER_URL || '',
  eventSecret: process.env.B24_EVENT_SECRET || '',
};
