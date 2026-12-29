# Своя Игра — Онлайн (YAGNI-версия для Dokploy)

Лёгкая, безопасная, одноконтейнерная онлайн-версия «Своей Игры» с поддержкой пакетов **`.siq`** и **серий игр**.

## Что внутри
- **1 контейнер (`node:24-alpine`)** — Fastify раздаёт собранный React-клиент, REST API, WebSocket (`Socket.IO`) и распакованные медиафайлы.
- **SQLite (`node:sqlite`)** — встроенная БД без отдельного контейнера, хранится в `/data/app.db`.
- **Медиафайлы** — хранятся на Docker Volume в `/data/media/`.
- **Игровые комнаты** — в памяти сервера с реконнектом по секретному токену в `localStorage`.
- **Серии игр** — можно объединять `.siq`-пакеты в серии и вести общий счёт (`Σ`) с переходом к следующей игре в 1 клик.
- **Безопасность**:
  - защита от Zip-Slip (`../`, абсолютные пути, null-байты);
  - лимиты на количество файлов, размер одного файла и общий размер распаковки (защита от Zip-Bomb);
  - белый список расширений медиа (`jpg/jpeg/png/gif/webp`, `mp3/ogg/wav/m4a`, `mp4/webm/mov` — SVG/HTML/JS отбрасываются);
  - переименование извлечённых медиа в UUID;
  - `processEntities: false` в XML-парсере (защита от XXE);
  - `timingSafeEqual` + `HttpOnly` HMAC-cookie для пароля загрузки;
  - авторитетный сервер для кнопки с анти-фальстартом (1.5с) и rate-limit;
  - заголовки безопасности (`@fastify/helmet`) и `X-Content-Type-Options: nosniff` на `/media/*`.

## Локальный запуск
```bash
npm install
npm run dev
```
- Фронтенд: http://localhost:5173
- Бэкенд: http://localhost:3000

## Проверки
```bash
npm run typecheck
npm test
npm run build
```

## Деплой в Dokploy (5 минут)
1. Создай **Application** (из Git-репозитория) с **Build Type: Dockerfile**.
2. В разделе **Environment** задай:
   ```env
   NODE_ENV=production
   PORT=3000
   DATA_DIR=/data
   UPLOAD_PASSWORD=твой_надежный_пароль
   SESSION_SECRET=случайная_строка_минимум_32_символа
   MAX_UPLOAD_MB=100
   ```
3. В разделе **Mounts / Volumes** добавь persistent volume:
   - Mount Path: `/data`
4. В разделе **Domains** привяжи свой домен к порту `3000` (SSL/HTTPS и WebSocket Dokploy/Traefik настроят автоматически).
5. Нажми **Deploy**.

### Бэкап
Весь стейт приложения (база `app.db` + все загруженные медиа `media/`) лежит в одном volume `/data`.
