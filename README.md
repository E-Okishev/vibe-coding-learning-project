# B24 Buyer Cabinet

Личный кабинет покупателя интернет-магазина на данных Bitrix24.

## Что уже есть

- Авторизация по персональной ссылке с токеном из контакта Bitrix24.
- Контакт используется как пользователь ЛК.
- Сделки Bitrix24 используются как заказы.
- Товарные позиции сделки используются как состав заказа.
- Серверный прокси скрывает вебхук Bitrix24 от браузера.

## Запуск

```bash
cp .env.example .env
```

В `.env` укажите входящий вебхук Bitrix24 с правами CRM:

```bash
B24_WEBHOOK_URL=https://your-domain.bitrix24.ru/rest/1/webhook-code/
B24_CONTACT_AUTH_FIELD=UF_CRM_LK_TOKEN
B24_CONTACT_INVITE_LINK_FIELD=UF_CRM_LK_INVITE_URL
LK_PUBLIC_URL=http://127.0.0.1:4173
B24_EVENT_HANDLER_URL=https://your-public-domain.example/api/bitrix/contact-created
```

Запустите приложение:

```bash
npm run dev
```

Откройте:

```text
http://127.0.0.1:4173
```

## Деплой на Vercel

Проект готов для Vercel: статические файлы лежат в `public`, а серверные REST endpoint'ы обрабатываются функцией `api/[...path].js`.

В настройках Vercel добавьте Environment Variables:

```bash
B24_WEBHOOK_URL=https://your-domain.bitrix24.ru/rest/1/webhook-code/
B24_CONTACT_AUTH_FIELD=UF_CRM_LK_TOKEN
B24_CONTACT_INVITE_LINK_FIELD=UF_CRM_LK_INVITE_URL
LK_PUBLIC_URL=https://your-vercel-app.vercel.app
B24_EVENT_HANDLER_URL=https://your-vercel-app.vercel.app/api/bitrix/contact-created
B24_EVENT_SECRET=long-random-string
```

После первого деплоя обновите `LK_PUBLIC_URL` и `B24_EVENT_HANDLER_URL` на фактический URL Vercel, затем выполните:

```bash
npm run bind:contact-add
```

## Авторизация по ссылке

Один раз создайте пользовательское поле контакта для токена входа:

```bash
npm run setup:auth-field
```

Команда создает два поля контакта:

- `UF_CRM_LK_TOKEN` - секретный токен входа.
- `UF_CRM_LK_INVITE_URL` - ссылка приглашения в ЛК.

Если Битрикс24 вернет конфигурацию общей карточки контакта, команда также добавит поле ссылки в раздел `Личный кабинет`.

Создайте персональную ссылку для контакта Bitrix24:

```bash
npm run create:auth-link -- 123
```

Где `123` - ID контакта. Скрипт запишет новый токен в поле `B24_CONTACT_AUTH_FIELD` и выведет URL вида:
Также скрипт запишет эту ссылку в поле `B24_CONTACT_INVITE_LINK_FIELD` в карточке контакта.

```text
http://127.0.0.1:4173/?auth=...
```

## Автоматическая ссылка для нового контакта

Для автоматической генерации токена при создании контакта нужен публичный HTTPS-адрес, доступный Битрикс24. Локальный `127.0.0.1` Битрикс24 вызвать не сможет.

1. Опубликуйте ЛК на сервере или через туннель.
2. Укажите публичные URL в `.env`:

```bash
LK_PUBLIC_URL=https://your-public-domain.example
B24_EVENT_HANDLER_URL=https://your-public-domain.example/api/bitrix/contact-created
B24_EVENT_SECRET=long-random-string
```

3. Привяжите событие создания контакта:

```bash
npm run bind:contact-add
```

После этого при событии `ONCRMCONTACTADD` сервер создаст токен и заполнит поле `UF_CRM_LK_INVITE_URL`.

## Используемые REST API Bitrix24

- `crm.contact.list` - поиск контакта по токену авторизации.
- `crm.contact.get` - профиль контакта.
- `crm.contact.update` - редактирование профиля и запись токена входа.
- `crm.contact.userfield.list` - проверка поля токена входа.
- `crm.contact.userfield.add` - создание полей токена и ссылки приглашения.
- `crm.contact.userfield.update` - разрешение редактирования полей в Битрикс24.
- `crm.contact.details.configuration.get` - чтение карточки контакта.
- `crm.contact.details.configuration.set` - добавление поля ссылки в карточку контакта.
- `event.bind` - подписка на событие `ONCRMCONTACTADD`.
- `crm.item.list` - список сделок как заказов, `entityTypeId = 2`.
- `crm.item.get` - карточка сделки-заказа.
- `crm.deal.productrows.get` - товары в сделке.
- `crm.status.list` - названия и семантика стадий сделок.
- `rest.batch` - задел для пакетной загрузки товарных строк.
