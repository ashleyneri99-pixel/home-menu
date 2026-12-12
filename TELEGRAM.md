# Как запустить «К столу» в Telegram

Кнопка **«Открыть К столу»** запускает весь сайт внутри Telegram. В мини-приложении доступны меню, рецепты, покупки, заготовки, запасы, праздники и настройки. Изменения сохраняются в том же облачном профиле и появляются на других устройствах после синхронизации.

В личном чате с ботом команда **`/today`** показывает план на сегодня. В ответе видны часы, блюда, порции, гарниры, запланированные заготовки и события. Кнопка под ответом открывает этот же день в мини-приложении. Для редактирования нажми кнопку и работай с меню как на сайте.

## 1. Создай бота

1. Открой [@BotFather](https://t.me/BotFather) и отправь `/newbot`.
2. Введи название **«К столу»**. Затем придумай свободное имя, которое заканчивается на `bot`, например `k_stolu_menu_bot`. Если имя занято, выбери другое.
3. Сохрани токен из ответа BotFather. Он понадобится в Supabase и в PowerShell. Храни его у себя, не отправляй в чат и не добавляй в GitHub.
4. Отправь BotFather `/setcommands`, выбери бота и вставь список команд:

   ```text
   today - Меню на сегодня
   menu - Открыть К столу
   help - Как пользоваться ботом
   ```

## 2. Подключи мини-приложение

1. У BotFather отправь `/setmenubutton` и выбери бота.
2. Укажи адрес `https://ashleyneri99-pixel.github.io/home-menu/?telegram=1` и подпись **«Открыть К столу»**.
3. По желанию добавь кнопку запуска ещё и в профиль бота. В `/mybots` выбери своего бота, затем **Bot Settings → Configure Mini App → Enable Mini App** и укажи тот же адрес.

После этого сайт уже открывается из чата. Следующие шаги включают вход через привязанный Telegram и команды в чате.

## 3. Подготовь Supabase

Используй существующий проект «К столу» с идентификатором `mqfjudupqpcayjkoernk`.

1. Открой [SQL Editor проекта](https://supabase.com/dashboard/project/mqfjudupqpcayjkoernk/sql/new). Вставь и выполни содержимое [telegram-setup.sql](telegram-setup.sql). Этот скрипт добавляет настройки Telegram и отдельное поле для сводки дня. Существующее меню остаётся в той же таблице.
2. В разделе **Edge Functions → Secrets** создай четыре значения:

| Название | Значение |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Токен, выданный BotFather |
| `TELEGRAM_BOT_USERNAME` | Имя бота без `@`, например `k_stolu_menu_bot` |
| `TELEGRAM_WEBHOOK_SECRET` | Случайная строка. Создай её в PowerShell командой ниже и сохрани для шага 5 |
| `SITE_URL` | `https://ashleyneri99-pixel.github.io/home-menu/` |

Для создания случайной строки открой PowerShell и выполни:

```powershell
[Convert]::ToHexString([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
```

Эта команда рассчитана на PowerShell 7. В Windows PowerShell 5.1 можно взять два GUID подряд:

```powershell
[guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
```

## 4. Размести функцию

1. Установи [Node.js LTS](https://nodejs.org/en/download). Чтобы скачать код, открой страницу ветки проекта на GitHub, нажми **Code → Download ZIP** и распакуй архив.
2. Открой PowerShell в распакованной папке, где лежат `index.html` и `telegram-function.ts`.
3. Выполни команды по очереди. При входе Supabase CLI откроет браузер для авторизации.

```powershell
npx supabase login
npx supabase init
New-Item -ItemType Directory -Force -Path .\supabase\functions\telegram
Copy-Item .\telegram-function.ts .\supabase\functions\telegram\index.ts
npx supabase functions deploy telegram --project-ref mqfjudupqpcayjkoernk --no-verify-jwt
```

Флаг `--no-verify-jwt` нужен для входящих сообщений от Telegram. Функция проверяет секрет вебхука, подпись Telegram для входа из мини-приложения и действующую сессию сайта для управления привязкой.

## 5. Передай Telegram адрес функции

В PowerShell выполни блок ниже. Введи токен BotFather и **ту же** случайную строку, которую добавила в `TELEGRAM_WEBHOOK_SECRET`. Ввод скрыт. Ответ Telegram должен содержать `ok: true`.

```powershell
$menuBotToken = [System.Net.NetworkCredential]::new('', (Read-Host 'Токен от BotFather' -AsSecureString)).Password
$menuHookSecret = [System.Net.NetworkCredential]::new('', (Read-Host 'Значение TELEGRAM_WEBHOOK_SECRET' -AsSecureString)).Password
$menuHook = @{
  url = 'https://mqfjudupqpcayjkoernk.supabase.co/functions/v1/telegram'
  secret_token = $menuHookSecret
  allowed_updates = @('message')
} | ConvertTo-Json -Compress

try {
  Invoke-RestMethod -Uri "https://api.telegram.org/bot${menuBotToken}/setWebhook" `
    -Method Post -ContentType 'application/json' -Body $menuHook
} catch {
  Write-Host 'Telegram не принял настройки. Проверь токен, секрет и подключение.'
} finally {
  Remove-Variable menuBotToken, menuHookSecret, menuHook -ErrorAction SilentlyContinue
}
```

## 6. Привяжи свой профиль

1. Открой [«К столу» в обычном браузере](https://ashleyneri99-pixel.github.io/home-menu/) и войди по почте.
2. Открой **Профиль → Telegram → Получить ссылку для подключения**.
3. Перейди по ссылке и нажми **«Старт»** в боте. Вернись на сайт, нажми **«Обновить статус»** и проверь, что показан твой Telegram. Нажми **«Подключить этот аккаунт»**.
4. Для команды «сегодня» по умолчанию используется Москва. Часовой пояс можно поменять там же.
5. Дождись надписи **«Синхронизировано»** и отправь боту `/today`. Затем открой мини-приложение и нажми **«Войти через Telegram»** в профиле. Убедись, что видишь свой план.

Если бот просит синхронизировать меню, открой сайт под тем же профилем и нажми **«Обновить сейчас»**. Бот показывает последнюю облачную версию. Правки, сделанные офлайн, появятся после синхронизации.

Чтобы отключить привязку, открой **Профиль → Telegram → Отключить Telegram**. Если мини-приложение уже открыто на устройстве под твоим профилем, выйди из него через **«Профиль → Выйти»**.

## Справка

- [Telegram Mini Apps и BotFather](https://core.telegram.org/bots/webapps)
- [Telegram Bot API, метод setWebhook](https://core.telegram.org/bots/api#setwebhook)
- [Размещение Supabase Edge Functions](https://supabase.com/docs/guides/functions/deploy)
- [Секреты Supabase Edge Functions](https://supabase.com/docs/guides/functions/secrets)
