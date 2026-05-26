import crypto from 'node:crypto';
import { config } from './config.js';

const DEAL_ENTITY_TYPE_ID = 2;
const AUTH_FIELD_PREFIX = 'UF_CRM_';
const BITRIX_RETRY_ATTEMPTS = 3;
const BITRIX_RETRY_DELAY_MS = 800;

export class BitrixError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'BitrixError';
    this.details = details;
  }
}

function wait(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function callBitrixPayload(method, params = {}) {
  const url = new URL(method, getWebhookUrl());

  for (let attempt = 1; attempt <= BITRIX_RETRY_ATTEMPTS; attempt += 1) {
    let response;

    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(params),
      });
    } catch (error) {
      if (attempt < BITRIX_RETRY_ATTEMPTS) {
        await wait(BITRIX_RETRY_DELAY_MS * attempt);
        continue;
      }

      throw new BitrixError('Bitrix24 is not reachable. Check internet access and webhook URL.', {
        cause: error.cause?.code || error.code || error.message,
      });
    }

    const payload = await response.json().catch(() => null);

    if (!response.ok || !payload) {
      if (response.status >= 500 && attempt < BITRIX_RETRY_ATTEMPTS) {
        await wait(BITRIX_RETRY_DELAY_MS * attempt);
        continue;
      }

      throw new BitrixError('Bitrix24 returned an invalid response.', {
        status: response.status,
        payload,
      });
    }

    if (payload.error) {
      throw new BitrixError(payload.error_description || payload.error, payload);
    }

    return payload;
  }

  throw new BitrixError('Bitrix24 request failed.');
}

function getWebhookUrl() {
  if (!config.bitrixWebhookUrl) {
    throw new BitrixError('Bitrix24 webhook URL is not configured.');
  }

  return config.bitrixWebhookUrl.endsWith('/')
    ? config.bitrixWebhookUrl
    : `${config.bitrixWebhookUrl}/`;
}

function getBitrixOrigin() {
  return new URL(getWebhookUrl()).origin;
}

export async function callBitrix(method, params = {}) {
  const payload = await callBitrixPayload(method, params);
  return payload.result;
}

export async function findContactByAuthToken(token) {
  const normalizedToken = String(token || '').trim();

  if (!normalizedToken) {
    return null;
  }

  const result = await callBitrix('crm.contact.list', {
    filter: {
      [config.contactAuthField]: normalizedToken,
    },
    select: [
      'ID',
      'NAME',
      'SECOND_NAME',
      'LAST_NAME',
      'EMAIL',
      'PHONE',
      'DATE_CREATE',
      'DATE_MODIFY',
      config.contactAuthField,
    ],
    order: {
      ID: 'DESC',
    },
    limit: 1,
  });

  return Array.isArray(result) ? result[0] || null : null;
}

export async function getContact(contactId) {
  return callBitrix('crm.contact.get', {
    id: Number(contactId),
  });
}

export async function checkBitrixConnection() {
  await callBitrix('profile');
  return true;
}

function buildMultifield(currentItems, value, defaultType) {
  const trimmed = String(value || '').trim();

  if (!trimmed) {
    return [];
  }

  const current = Array.isArray(currentItems) ? currentItems[0] : null;
  const item = {
    VALUE: trimmed,
    VALUE_TYPE: current?.VALUE_TYPE || defaultType,
  };

  if (current?.ID) {
    item.ID = current.ID;
  }

  return [item];
}

export async function updateContact(contactId, fields) {
  const current = await getContact(contactId);
  const updateFields = {
    NAME: String(fields.firstName || '').trim(),
    SECOND_NAME: String(fields.secondName || '').trim(),
    LAST_NAME: String(fields.lastName || '').trim(),
    EMAIL: buildMultifield(current.EMAIL, fields.email, 'WORK'),
    PHONE: buildMultifield(current.PHONE, fields.phone, 'MOBILE'),
  };

  await callBitrix('crm.contact.update', {
    id: Number(contactId),
    fields: updateFields,
    params: {
      REGISTER_SONET_EVENT: 'N',
      REGISTER_HISTORY_EVENT: 'Y',
    },
  });

  return getContact(contactId);
}

export async function listContactAuthFields() {
  return callBitrix('crm.contact.userfield.list', {
    filter: {
      FIELD_NAME: config.contactAuthField,
    },
  });
}

async function listContactUserFieldsByName(fieldName) {
  return callBitrix('crm.contact.userfield.list', {
    filter: {
      FIELD_NAME: fieldName,
    },
  });
}

async function updateContactUserField(fieldId, fields) {
  return callBitrix('crm.contact.userfield.update', {
    id: Number(fieldId),
    fields,
  });
}

async function ensureContactUserField({
  fieldName,
  label,
  userTypeId,
  showInList = 'Y',
  editInList = 'Y',
  showFilter = 'Y',
}) {
  const existing = await listContactUserFieldsByName(fieldName);

  if (Array.isArray(existing) && existing.length > 0) {
    await updateContactUserField(existing[0].ID, {
      EDIT_IN_LIST: editInList,
      SHOW_IN_LIST: showInList,
      SHOW_FILTER: showFilter,
      EDIT_FORM_LABEL: label,
      LIST_COLUMN_LABEL: label,
      LIST_FILTER_LABEL: label,
    });
    return existing[0];
  }

  const shortFieldName = fieldName.startsWith(AUTH_FIELD_PREFIX)
    ? fieldName.slice(AUTH_FIELD_PREFIX.length)
    : fieldName;

  await callBitrix('crm.contact.userfield.add', {
    fields: {
      FIELD_NAME: shortFieldName,
      USER_TYPE_ID: userTypeId,
      LABEL: label,
      MULTIPLE: 'N',
      MANDATORY: 'N',
      SHOW_FILTER: showFilter,
      SHOW_IN_LIST: showInList,
      EDIT_IN_LIST: editInList,
      IS_SEARCHABLE: 'N',
      SORT: 5000,
    },
  });

  const created = await listContactUserFieldsByName(fieldName);
  return Array.isArray(created) ? created[0] || null : null;
}

export async function ensureContactAuthField() {
  return ensureContactUserField({
    fieldName: config.contactAuthField,
    label: 'Токен входа в ЛК',
    userTypeId: 'string',
    showInList: 'Y',
    editInList: 'Y',
  });
}

export async function ensureContactInviteLinkField() {
  return ensureContactUserField({
    fieldName: config.contactInviteLinkField,
    label: 'Ссылка приглашения в ЛК',
    userTypeId: 'url',
    showInList: 'Y',
    editInList: 'Y',
  });
}

export async function listContactsForInvitations() {
  const contacts = [];
  let start = 0;

  while (start !== null) {
    const payload = await callBitrixPayload('crm.contact.list', {
      order: {
        ID: 'ASC',
      },
      select: [
        'ID',
        config.contactAuthField,
        config.contactInviteLinkField,
      ],
      start,
    });
    const result = Array.isArray(payload.result) ? payload.result : [];

    contacts.push(...result);
    start = typeof payload.next === 'number' ? payload.next : null;
  }

  return contacts;
}

export function buildInviteUrl(token) {
  const url = new URL(config.publicUrl);
  url.searchParams.set('auth', token);
  return url.toString();
}

export async function ensureContactInvitation(contactId) {
  const contact = await getContact(contactId);
  const currentToken = String(contact?.[config.contactAuthField] || '').trim();
  const currentInviteUrl = String(contact?.[config.contactInviteLinkField] || '').trim();

  if (currentToken) {
    const expectedInviteUrl = buildInviteUrl(currentToken);

    if (currentInviteUrl === expectedInviteUrl) {
      return {
        contact,
        token: currentToken,
        inviteUrl: currentInviteUrl,
        created: false,
      };
    }

    const updatedContact = await setContactAuthToken(contactId, currentToken, expectedInviteUrl);

    return {
      contact: updatedContact,
      token: currentToken,
      inviteUrl: expectedInviteUrl,
      created: false,
      updated: true,
    };
  }

  const token = crypto.randomBytes(32).toString('base64url');
  const inviteUrl = buildInviteUrl(token);
  const updatedContact = await setContactAuthToken(contactId, token, inviteUrl);

  return {
    contact: updatedContact,
    token,
    inviteUrl,
    created: true,
  };
}

export async function setContactAuthToken(contactId, token, inviteUrl = buildInviteUrl(token)) {
  await callBitrix('crm.contact.update', {
    id: Number(contactId),
    fields: {
      [config.contactAuthField]: token,
      [config.contactInviteLinkField]: inviteUrl,
    },
    params: {
      REGISTER_SONET_EVENT: 'N',
      REGISTER_HISTORY_EVENT: 'Y',
    },
  });

  return getContact(contactId);
}

export async function bindContactAddEvent() {
  if (!config.eventHandlerUrl) {
    throw new BitrixError('B24_EVENT_HANDLER_URL is not configured.');
  }

  const handlerUrl = new URL(config.eventHandlerUrl);

  if (config.eventSecret) {
    handlerUrl.searchParams.set('secret', config.eventSecret);
  }

  return callBitrix('event.bind', {
    event: 'ONCRMCONTACTADD',
    handler: handlerUrl.toString(),
  });
}

export async function addInviteLinkFieldToContactCard() {
  const configuration = await callBitrix('crm.contact.details.configuration.get', {
    scope: 'C',
  });

  if (!Array.isArray(configuration)) {
    return null;
  }

  const sections = configuration;
  const hasField = sections.some((section) => (
    Array.isArray(section.elements)
    && section.elements.some((element) => element.name === config.contactInviteLinkField)
  ));

  if (hasField) {
    return false;
  }

  let section = sections.find((item) => item.name === 'lk_invite');

  if (!section) {
    section = {
      name: 'lk_invite',
      title: 'Личный кабинет',
      type: 'section',
      elements: [],
    };
    sections.push(section);
  }

  section.elements.push({
    name: config.contactInviteLinkField,
    optionFlags: 1,
  });

  await callBitrix('crm.contact.details.configuration.set', {
    scope: 'C',
    data: sections,
  });

  return true;
}

export async function listOrdersByContact(contactId) {
  const result = await callBitrix('crm.item.list', {
    entityTypeId: DEAL_ENTITY_TYPE_ID,
    filter: {
      contactId: Number(contactId),
    },
    select: [
      'id',
      'title',
      'stageId',
      'stageSemanticId',
      'opportunity',
      'currencyId',
      'createdTime',
      'updatedTime',
      'contactId',
      'contactIds',
    ],
  });

  const items = result?.items || result?.result || [];

  return Array.isArray(items) ? items : [];
}

export async function getOrder(orderId) {
  const result = await callBitrix('crm.item.get', {
    entityTypeId: DEAL_ENTITY_TYPE_ID,
    id: Number(orderId),
  });

  return result?.item || null;
}

export async function getOrderRows(orderId) {
  const rows = await callBitrix('crm.deal.productrows.get', {
    id: Number(orderId),
  });

  return Array.isArray(rows) ? rows : [];
}

export async function listDealStages() {
  const result = await callBitrix('crm.status.list', {
    filter: {
      ENTITY_ID: 'DEAL_STAGE',
    },
    order: {
      SORT: 'ASC',
    },
    select: ['STATUS_ID', 'NAME', 'COLOR', 'EXTRA'],
  });

  return Array.isArray(result) ? result : [];
}

export function normalizeContact(contact) {
  if (!contact) {
    return null;
  }

  const fullName = [contact.LAST_NAME, contact.NAME, contact.SECOND_NAME]
    .filter(Boolean)
    .join(' ')
    .trim();

  return {
    id: Number(contact.ID),
    firstName: contact.NAME || '',
    secondName: contact.SECOND_NAME || '',
    lastName: contact.LAST_NAME || '',
    name: fullName || `Контакт #${contact.ID}`,
    email: contact.EMAIL?.[0]?.VALUE || '',
    phone: contact.PHONE?.[0]?.VALUE || '',
    hasPhoto: Boolean(contact.PHOTO),
    photoUrl: contact.PHOTO ? `/api/contacts/${contact.ID}/photo?v=${encodeURIComponent(contact.DATE_MODIFY || '')}` : '',
    createdAt: contact.DATE_CREATE,
    updatedAt: contact.DATE_MODIFY,
  };
}

export function getContactPhotoUrl(contact) {
  return normalizePhotoUrl(contact?.PHOTO);
}

function normalizePhotoUrl(photo) {
  if (!photo) {
    return '';
  }

  if (typeof photo === 'string') {
    if (photo.startsWith('http')) {
      return photo;
    }

    if (photo.startsWith('/')) {
      return `${getBitrixOrigin()}${photo}`;
    }

    return '';
  }

  if (Array.isArray(photo)) {
    return normalizePhotoUrl(photo[0]);
  }

  if (typeof photo === 'object') {
    const url = photo.downloadUrl
      || photo.download_url
      || photo.showUrl
      || photo.show_url
      || photo.url
      || photo.src
      || photo.VALUE
      || photo.value;

    return normalizePhotoUrl(url);
  }

  return '';
}

export function normalizeOrder(order, stagesById = new Map()) {
  const stageId = order.stageId || order.STAGE_ID || '';
  const stage = stagesById.get(stageId);

  return {
    id: Number(order.id || order.ID),
    title: order.title || order.TITLE || `Заказ #${order.id || order.ID}`,
    stageId,
    stageName: stage?.NAME || stage?.name || stageId || 'Без статуса',
    stageColor: stage?.COLOR || stage?.color || '#64748b',
    stageSemanticId: order.stageSemanticId || order.STAGE_SEMANTIC_ID || '',
    total: Number(order.opportunity || order.OPPORTUNITY || 0),
    currency: order.currencyId || order.CURRENCY_ID || 'RUB',
    createdAt: order.createdTime || order.DATE_CREATE,
    updatedAt: order.updatedTime || order.DATE_MODIFY,
  };
}

export function normalizeProductRow(row) {
  return {
    id: Number(row.ID || row.id),
    productId: Number(row.PRODUCT_ID || row.productId || 0),
    name: row.PRODUCT_NAME || row.productName || 'Товар',
    description: row.PRODUCT_DESCRIPTION || row.productDescription || '',
    price: Number(row.PRICE || row.price || 0),
    quantity: Number(row.QUANTITY || row.quantity || 0),
    discount: Number(row.DISCOUNT_SUM || row.discountSum || 0),
    measure: row.MEASURE_NAME || row.measureName || 'шт',
    total: Number(row.PRICE || row.price || 0) * Number(row.QUANTITY || row.quantity || 0),
  };
}
