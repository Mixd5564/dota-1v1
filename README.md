<div align="center">

<img src="src/ui/menu-river.png" alt="Dota 2 1v1 Мид" width="100%" />

# Dota 2 — 1v1 Мид

**3D-дуэли на центральной линии прямо в браузере и на Android**

[![Играть в браузере](https://img.shields.io/badge/Играть_в_браузере-dota--1v1.pages.dev-2ea44f?style=for-the-badge&logo=cloudflarepages&logoColor=white)](https://dota-1v1.pages.dev)
[![Скачать Android APK](https://img.shields.io/badge/Android_APK-GitHub_Releases-161b22?style=for-the-badge&logo=android&logoColor=3ddc84)](https://github.com/Mixd5564/dota-1v1/releases/latest)
![Версия](https://img.shields.io/badge/Версия-v5.0.0-c9a227?style=for-the-badge)

</div>

---

## Что есть в игре

* **Герои и 3D-анимации:** Shadow Fiend и Pudge с моделями `.glb`, скелетными анимациями, точными кастами и визуальными эффектами.
* **Оригинальный звук Dota 2:** 39 откалиброванных звуков героев, предметов и интерфейса + 3 независимых канала громкости (`Общая`, `Музыка`, `Эффекты`).
* **Режимы игры:** онлайн 1v1 с кроссплеем между ПК и телефонами, игра против ботов и песочница для тренировки механик.
* **Честные механики мида:** волны крипов, руны, цикл дня и ночи, туман войны, точные радиусы `Observer` / `Sentry`, предметы (`Clarity`, `Tango`, `Bottle` и др.), прокачка скиллов и защита от случайного закрытия вкладки по `Ctrl + W`.
* **Гибкая графика (`Low` / `Medium` / `High`):** 170+ FPS на ПК (High) и стабильные 60 FPS на телефонах (Low).
* **Мобильное управление:** плавающий джойстик, мультитач-скиллы, отмена кастов, разгруженный HUD с полосой HP/MP внизу и сворачиваемой карточкой статов.

---

## Управление

| Действие | ПК | Телефон |
|---|---|---|
| Передвижение / атака | ПКМ / `A` | Левый джойстик / кнопки `Атака`, `Ластхит`, `Денай` |
| Способности | `Q`, `W`, `E`, `D`, `R` | Правые кнопки скиллов (свайп для прицеливания/отмены) |
| Прокачка скиллов | `Ctrl + клавиша` (в полном экране) или `Alt + клавиша` | Тап по `+` над способностью |
| Предметы | `1–6` / горячие клавиши слотов | Нижняя панель предметов |
| Стоп / отмена | `S` | Кнопка `Стоп` |

---

## Стек

* **Фронтенд:** Vanilla JS (ES-модули), Vite, Three.js + Canvas 2D, Web Audio API
* **Сервер:** Node.js, WebSocket (`ws`)
* **Хостинг:** Cloudflare Pages (статика) + Render (игровой сервер)
* **Тестирование:** 528 автотестов (`node --test`) и браузерный тач/FPS-аудит

---

## Локальный запуск

```bash
npm install
npm run dev
```

Для онлайна запустите `npm start` во втором терминале.

## Раздельный хостинг

- Cloudflare Pages собирает клиент командой `npm run build` и публикует каталог `dist`. Для этого проекта на `pages.dev` по умолчанию используется бэкенд Render. Адрес можно переопределить при сборке через `VITE_SERVER_URL`.
- Render использует `render.yaml` и обслуживает WebSocket, `/health` и веб-клиент. `MIN_ANDROID_VERSION` задаёт минимум для Android, а `MIN_ONLINE_VERSION` — для Windows. По умолчанию используются `androidVersion` и `version` из `package.json` соответственно.
- Для Electron или другой оболочки на `file://` запросы из WebView требуют разрешённого сервером origin либо нативного транспорта.

## Сборка Android

Для локальной сборки нужны Node 22, JDK 21 и Android SDK 36. Пакет приложения — `com.mixd.dota1v1`. Gradle и Vite берут версию Android из `androidVersion` в `package.json`. Чтобы переопределить её локально, задайте одно значение `ANDROID_APP_VERSION` перед сборкой веб-ассетов и APK.

```powershell
npm ci
npm run build:android-web
Set-Location android
.\gradlew.bat assembleDebug
```

GitHub Actions публикует подписанный APK как последний релиз при отправке тега `android-v<версия>` или ручном запуске **Build Android APK**. По умолчанию тег определяется по `androidVersion`, например `android-v1.0.0`. Кнопка «Скачать» открывает страницу релиза в системном браузере.

Если установлен прежний APK 5.0.0 с `versionCode = 50000`, для перехода на 1.0.0 (`versionCode = 10000`) потребуется удалить прежнее приложение.

Добавьте в Actions secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` и `ANDROID_KEY_PASSWORD`. Храните исходный ключ подписи вне репозитория и подписывайте им все следующие выпуски. Android проверяет подпись при обновлении установленного приложения.
