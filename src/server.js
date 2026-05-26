import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  BitrixError,
  checkBitrixConnection,
  findContactByAuthToken,
  getContactPhotoUrl,
  getContact,
  getOrder,
  getOrderRows,
  ensureContactInvitation,
  listDealStages,
  listOrdersByContact,
  normalizeContact,
  normalizeOrder,
  normalizeProductRow,
  updateContact,
} from './bitrixClient.js';
import { config } from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '..', 'public');

const mimeTypes = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
]);

class HttpError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.details = details;
  }
}

function sendJson(response, status, payload) {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(payload));
}

async function sendRemoteFile(response, sourceUrl) {
  const remoteResponse = await fetch(sourceUrl, {
    headers: {
      Accept: 'image/*,*/*;q=0.8',
    },
  });

  if (!remoteResponse.ok) {
    sendJson(response, 404, { error: 'Contact photo is not available.' });
    return;
  }

  const contentType = remoteResponse.headers.get('content-type') || 'image/jpeg';
  const body = Buffer.from(await remoteResponse.arrayBuffer());

  if (!contentType.startsWith('image/')) {
    sendJson(response, 404, {
      error: 'Contact photo requires Bitrix24 user session or OAuth access token.',
    });
    return;
  }


  response.statusCode = 200;
  response.setHeader('Content-Type', contentType);
  response.setHeader('Cache-Control', 'private, max-age=300');
  response.end(body);
}

function sendError(response, error) {
  const status = error instanceof HttpError
    ? error.status
    : error instanceof BitrixError
      ? 502
      : 500;

  sendJson(response, status, {
    error: error.message || 'Unexpected server error',
    details: error.details || null,
  });
}

async function readRequestJson(request) {
  if (request.body && typeof request.body === 'object' && !Buffer.isBuffer(request.body)) {
    return request.body;
  }

  const text = await readRequestText(request);

  if (!text) {
    return {};
  }

  return JSON.parse(text);
}

async function readRequestText(request) {
  if (typeof request.body === 'string') {
    return request.body;
  }

  if (Buffer.isBuffer(request.body)) {
    return request.body.toString('utf8');
  }

  if (request.body && typeof request.body === 'object') {
    return JSON.stringify(request.body);
  }

  if (!request[Symbol.asyncIterator]) {
    return '';
  }

  const chunks = [];

  for await (const chunk of request) {
    chunks.push(chunk);
  }

  if (!chunks.length) {
    return '';
  }

  return Buffer.concat(chunks).toString('utf8');
}

function parseUrlEncoded(text) {
  const params = new URLSearchParams(text);
  const payload = {};

  for (const [key, value] of params.entries()) {
    payload[key] = value;
  }

  return payload;
}

async function readRequestPayload(request) {
  if (request.body && typeof request.body === 'object' && !Buffer.isBuffer(request.body)) {
    return request.body;
  }

  const text = await readRequestText(request);

  if (!text) {
    return {};
  }

  const contentType = request.headers['content-type'] || '';

  if (contentType.includes('application/json')) {
    return JSON.parse(text);
  }

  if (contentType.includes('application/x-www-form-urlencoded')) {
    return parseUrlEncoded(text);
  }

  try {
    return JSON.parse(text);
  } catch {
    return parseUrlEncoded(text);
  }
}

function getContactIdFromEventPayload(payload) {
  const candidates = [
    payload.contactId,
    payload.ID,
    payload.id,
    payload['data[FIELDS][ID]'],
    payload['data[ID]'],
    payload.data?.FIELDS?.ID,
    payload.data?.ID,
  ];

  const contactId = candidates.find((value) => value && !Number.isNaN(Number(value)));

  return contactId ? Number(contactId) : null;
}

function getContactIdFromRequest(requestUrl) {
  const contactId = requestUrl.searchParams.get('contactId');

  if (!contactId || Number.isNaN(Number(contactId))) {
    throw new HttpError(400, 'contactId is required.');
  }

  return Number(contactId);
}

async function handleApi(request, response, requestUrl) {
  if (request.method === 'GET' && requestUrl.pathname === '/api/health') {
    try {
      await checkBitrixConnection();
      sendJson(response, 200, { ok: true, bitrix: true });
    } catch (error) {
      sendJson(response, 503, {
        ok: false,
        bitrix: false,
        error: error.message || 'Bitrix24 is not reachable.',
      });
    }
    return;
  }

  const photoMatch = requestUrl.pathname.match(/^\/api\/contacts\/(\d+)\/photo$/);

  if (request.method === 'GET' && photoMatch) {
    const contact = await getContact(Number(photoMatch[1]));
    const photoUrl = getContactPhotoUrl(contact);

    if (!photoUrl) {
      sendJson(response, 404, { error: 'Contact photo is not available.' });
      return;
    }

    await sendRemoteFile(response, photoUrl);
    return;
  }

  if (request.method === 'POST' && requestUrl.pathname === '/api/bitrix/contact-created') {
    if (config.eventSecret && requestUrl.searchParams.get('secret') !== config.eventSecret) {
      sendJson(response, 403, { error: 'Invalid event secret.' });
      return;
    }

    const payload = await readRequestPayload(request);
    const contactId = getContactIdFromEventPayload(payload);

    if (!contactId) {
      sendJson(response, 400, { error: 'Contact ID is missing in event payload.' });
      return;
    }

    const result = await ensureContactInvitation(contactId);

    sendJson(response, 200, {
      ok: true,
      contactId,
      created: result.created,
    });
    return;
  }

  if (request.method === 'POST' && requestUrl.pathname === '/api/auth/link') {
    const body = await readRequestJson(request);
    const token = String(body.token || '').trim();

    if (!token) {
      sendJson(response, 400, { error: 'Токен входа не передан.' });
      return;
    }

    const contact = await findContactByAuthToken(token);

    if (!contact) {
      sendJson(response, 404, { error: 'Персональная ссылка не найдена или больше не действует.' });
      return;
    }

    sendJson(response, 200, { contact: normalizeContact(contact) });
    return;
  }

  if (request.method === 'GET' && requestUrl.pathname === '/api/me') {
    const contactId = getContactIdFromRequest(requestUrl);
    const contact = await getContact(contactId);

    sendJson(response, 200, { contact: normalizeContact(contact) });
    return;
  }

  if (request.method === 'PUT' && requestUrl.pathname === '/api/me') {
    const contactId = getContactIdFromRequest(requestUrl);
    const body = await readRequestJson(request);
    const firstName = String(body.firstName || '').trim();
    const email = String(body.email || '').trim();

    if (!firstName) {
      sendJson(response, 400, { error: 'Имя обязательно для заполнения.' });
      return;
    }

    if (!email) {
      sendJson(response, 400, { error: 'Email обязателен для заполнения.' });
      return;
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      sendJson(response, 400, { error: 'Укажите корректный email.' });
      return;
    }

    const contact = await updateContact(contactId, {
      firstName,
      secondName: body.secondName,
      lastName: body.lastName,
      email,
      phone: body.phone,
    });

    sendJson(response, 200, { contact: normalizeContact(contact) });
    return;
  }

  if (request.method === 'GET' && requestUrl.pathname === '/api/orders') {
    const contactId = getContactIdFromRequest(requestUrl);
    const [orders, stages] = await Promise.all([
      listOrdersByContact(contactId),
      listDealStages(),
    ]);
    const stagesById = new Map(stages.map((stage) => [stage.STATUS_ID, stage]));

    sendJson(response, 200, {
      orders: orders.map((order) => normalizeOrder(order, stagesById)),
    });
    return;
  }

  const orderMatch = requestUrl.pathname.match(/^\/api\/orders\/(\d+)$/);

  if (request.method === 'GET' && orderMatch) {
    const contactId = getContactIdFromRequest(requestUrl);
    const orderId = Number(orderMatch[1]);
    const [order, rows, stages] = await Promise.all([
      getOrder(orderId),
      getOrderRows(orderId),
      listDealStages(),
    ]);

    if (!order) {
      sendJson(response, 404, { error: 'Заказ не найден.' });
      return;
    }

    const allowedContactIds = new Set(
      [order.contactId, ...(order.contactIds || [])]
        .filter(Boolean)
        .map(Number),
    );

    if (allowedContactIds.size > 0 && !allowedContactIds.has(contactId)) {
      sendJson(response, 403, { error: 'Заказ не принадлежит текущему контакту.' });
      return;
    }

    const stagesById = new Map(stages.map((stage) => [stage.STATUS_ID, stage]));

    sendJson(response, 200, {
      order: normalizeOrder(order, stagesById),
      rows: rows.map(normalizeProductRow),
    });
    return;
  }

  sendJson(response, 404, { error: 'API endpoint not found.' });
}

async function serveStatic(request, response, requestUrl) {
  const relativePath = requestUrl.pathname === '/'
    ? 'index.html'
    : requestUrl.pathname.replace(/^\/+/, '');
  const normalizedPath = path.normalize(relativePath);

  if (normalizedPath.startsWith('..')) {
    response.statusCode = 403;
    response.end('Forbidden');
    return;
  }

  const filePath = path.join(publicDir, normalizedPath);
  const content = await fs.readFile(filePath);
  const contentType = mimeTypes.get(path.extname(filePath)) || 'application/octet-stream';

  response.statusCode = 200;
  response.setHeader('Content-Type', contentType);
  response.end(content);
}

export async function handleRequest(request, response) {
  const requestUrl = new URL(request.url, `http://${request.headers.host}`);

  try {
    if (requestUrl.pathname.startsWith('/api/')) {
      await handleApi(request, response, requestUrl);
      return;
    }

    await serveStatic(request, response, requestUrl);
  } catch (error) {
    if (error.code === 'ENOENT') {
      response.statusCode = 404;
      response.end('Not found');
      return;
    }

    sendError(response, error);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = http.createServer(handleRequest);

  server.listen(config.port, config.host, () => {
    console.log(`B24 LK is running at http://${config.host}:${config.port}`);
  });
}
