const authPanel = document.querySelector('#authPanel');
const cabinet = document.querySelector('#cabinet');
const loginForm = document.querySelector('#loginForm');
const loginMessage = document.querySelector('#loginMessage');
const profileName = document.querySelector('#profileName');
const profileMeta = document.querySelector('#profileMeta');
const avatar = document.querySelector('#avatar');
const ordersList = document.querySelector('#ordersList');
const orderDetails = document.querySelector('#orderDetails');
const refreshButton = document.querySelector('#refreshButton');
const logoutButton = document.querySelector('#logoutButton');
const profileForm = document.querySelector('#profileForm');
const profileMessage = document.querySelector('#profileMessage');
const sectionButtons = document.querySelectorAll('[data-section-target]');
const profilePhotoLarge = document.querySelector('#profilePhotoLarge');

const contactStorageKey = 'b24_lk_contact';
let currentContact = loadContact();

function loadContact() {
  const raw = localStorage.getItem(contactStorageKey);

  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw);
  } catch {
    localStorage.removeItem(contactStorageKey);
    return null;
  }
}

function saveContact(contact) {
  currentContact = contact;
  localStorage.setItem(contactStorageKey, JSON.stringify(contact));
}

function clearContact() {
  currentContact = null;
  localStorage.removeItem(contactStorageKey);
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
    ...options,
  });
  const payload = await response.json();

  if (!response.ok) {
    throw new Error(payload.error || 'Ошибка запроса.');
  }

  return payload;
}

function formatMoney(value, currency = 'RUB') {
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(value || 0);
}

function formatDate(value) {
  if (!value) {
    return 'Дата не указана';
  }

  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date(value));
}

function setLoading(container, text = 'Загрузка...') {
  container.innerHTML = `<div class="loading-state">${text}</div>`;
}

function showAuth() {
  authPanel.classList.remove('hidden');
  cabinet.classList.add('hidden');
}

function showCabinet() {
  authPanel.classList.add('hidden');
  cabinet.classList.remove('hidden');
}

function renderProfile(contact) {
  profileName.textContent = contact.name;
  profileMeta.textContent = contact.email || contact.phone || `ID ${contact.id}`;
  renderAvatar(avatar, contact);
  renderAvatar(profilePhotoLarge, contact);
  profileForm.elements.lastName.value = contact.lastName || '';
  profileForm.elements.firstName.value = contact.firstName || '';
  profileForm.elements.secondName.value = contact.secondName || '';
  profileForm.elements.email.value = contact.email || '';
  profileForm.elements.phone.value = contact.phone || '';
}

function renderAvatar(container, contact) {
  const initial = contact.name.trim().slice(0, 1).toUpperCase() || '?';

  if (contact.photoUrl) {
    container.textContent = '';
    const image = document.createElement('img');
    image.src = contact.photoUrl;
    image.alt = '';
    image.addEventListener('error', () => {
      container.textContent = initial;
    });
    container.append(image);
    return;
  }

  container.textContent = initial;
}

function showSection(sectionId) {
  document.querySelector('#ordersSection').classList.toggle('hidden', sectionId !== 'ordersSection');
  document.querySelector('#profileSection').classList.toggle('hidden', sectionId !== 'profileSection');

  sectionButtons.forEach((button) => {
    button.classList.toggle('active', button.dataset.sectionTarget === sectionId);
  });
}

function renderOrders(orders) {
  if (!orders.length) {
    ordersList.innerHTML = '<div class="empty-state">Заказов пока нет.</div>';
    orderDetails.innerHTML = '<div class="empty-state">Когда появятся сделки в Bitrix24, они отобразятся здесь.</div>';
    return;
  }

  ordersList.innerHTML = orders.map((order) => `
    <button class="order-card" type="button" data-order-id="${order.id}">
      <div class="order-topline">
        <div>
          <p class="order-title">${escapeHtml(order.title)}</p>
          <p class="order-date">${formatDate(order.createdAt)}</p>
        </div>
        <span class="status">${escapeHtml(order.stageName)}</span>
      </div>
      <p class="order-total">${formatMoney(order.total, order.currency)}</p>
    </button>
  `).join('');

  ordersList.querySelectorAll('.order-card').forEach((button) => {
    button.addEventListener('click', () => {
      ordersList.querySelectorAll('.order-card').forEach((item) => item.classList.remove('active'));
      button.classList.add('active');
      loadOrder(button.dataset.orderId);
    });
  });

  ordersList.querySelector('.order-card')?.click();
}

function renderOrderDetails(order, rows) {
  const productsHtml = rows.length
    ? rows.map((row) => `
      <article class="product-row">
        <div>
          <p class="product-name">${escapeHtml(row.name)}</p>
          <p class="product-meta">${row.quantity} ${escapeHtml(row.measure)} x ${formatMoney(row.price, order.currency)}</p>
        </div>
        <p class="product-price">${formatMoney(row.total, order.currency)}</p>
      </article>
    `).join('')
    : '<div class="empty-state">В сделке нет товарных позиций.</div>';

  orderDetails.innerHTML = `
    <header class="details-header">
      <div>
        <p class="eyebrow">Заказ #${order.id}</p>
        <h3>${escapeHtml(order.title)}</h3>
        <p class="order-date">${formatDate(order.createdAt)}</p>
      </div>
      <div>
        <span class="status">${escapeHtml(order.stageName)}</span>
        <p class="product-price">${formatMoney(order.total, order.currency)}</p>
      </div>
    </header>
    <div class="product-list">${productsHtml}</div>
  `;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

async function loadOrders() {
  if (!currentContact) {
    showAuth();
    return;
  }

  showCabinet();
  await refreshCurrentContact();
  setLoading(ordersList, 'Загружаем заказы из Bitrix24...');
  orderDetails.innerHTML = '<div class="empty-state">Выберите заказ, чтобы увидеть товары.</div>';

  const payload = await requestJson(`/api/orders?contactId=${currentContact.id}`);
  renderOrders(payload.orders);
}

async function loadOrder(orderId) {
  setLoading(orderDetails, 'Загружаем состав заказа...');
  const payload = await requestJson(`/api/orders/${orderId}?contactId=${currentContact.id}`);
  renderOrderDetails(payload.order, payload.rows);
}

async function refreshCurrentContact() {
  const payload = await requestJson(`/api/me?contactId=${currentContact.id}`);
  saveContact(payload.contact);
  renderProfile(payload.contact);
}

async function loginByToken(token) {
  const payload = await requestJson('/api/auth/link', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });

  saveContact(payload.contact);
  history.replaceState({}, '', window.location.pathname);
  await loadOrders();
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  loginMessage.textContent = '';

  const formData = new FormData(loginForm);
  const token = String(formData.get('authToken') || '').trim();

  try {
    await loginByToken(token);
  } catch (error) {
    loginMessage.textContent = error.message;
  }
});

refreshButton.addEventListener('click', () => {
  loadOrders().catch((error) => {
    orderDetails.innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
  });
});

logoutButton.addEventListener('click', () => {
  clearContact();
  showAuth();
});

sectionButtons.forEach((button) => {
  button.addEventListener('click', () => {
    showSection(button.dataset.sectionTarget);

    if (button.dataset.sectionTarget === 'profileSection' && currentContact) {
      refreshCurrentContact().catch((error) => {
        profileMessage.textContent = error.message;
      });
    }
  });
});

profileForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  profileMessage.textContent = '';
  profileMessage.classList.remove('success');

  const formData = new FormData(profileForm);

  try {
    const payload = await requestJson(`/api/me?contactId=${currentContact.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        lastName: formData.get('lastName'),
        firstName: formData.get('firstName'),
        secondName: formData.get('secondName'),
        email: formData.get('email'),
        phone: formData.get('phone'),
      }),
    });

    saveContact(payload.contact);
    renderProfile(payload.contact);
    profileMessage.textContent = 'Данные сохранены в Bitrix24.';
    profileMessage.classList.add('success');
  } catch (error) {
    profileMessage.textContent = error.message;
  }
});

if (currentContact) {
  loadOrders().catch((error) => {
    clearContact();
    showAuth();
    loginMessage.textContent = error.message;
  });
} else {
  const token = new URLSearchParams(window.location.search).get('auth');

  if (token) {
    loginMessage.textContent = 'Входим по персональной ссылке...';
    loginByToken(token).catch((error) => {
      clearContact();
      showAuth();
      loginMessage.textContent = error.message;
    });
  }
}
