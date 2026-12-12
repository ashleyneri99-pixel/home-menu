import { createClient } from "npm:@supabase/supabase-js@2.90.1";

function required(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw new Error("Missing environment variable " + name);
  return value;
}

const project = required("SUPABASE_URL");
const botToken = required("TELEGRAM_BOT_TOKEN");
const botName = required("TELEGRAM_BOT_USERNAME").replace(/^@/, "");
const webhookSecret = required("TELEGRAM_WEBHOOK_SECRET");
const site = new URL(required("SITE_URL"));
const adminKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
  JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default;
if (!adminKey || site.protocol !== "https:" || !/^[a-z0-9_]{5,32}$/i.test(botName) ||
    !/^[A-Za-z0-9_-]{32,256}$/.test(webhookSecret)) {
  throw new Error("Check the Telegram Edge Function configuration");
}

const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
const db = createClient(project, adminKey, { auth });
const cors = {
  "Access-Control-Allow-Origin": site.origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
  Vary: "Origin",
};
const moscow = "Europe/Moscow";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const encoder = new TextEncoder();
const miniApp = new URL(site);
miniApp.searchParams.set("telegram", "1");
const todayApp = new URL(miniApp);
todayApp.searchParams.set("view", "today");

class UserError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function json(data: unknown, status = 200) {
  return Response.json(data, { headers: cors, status });
}

function unwrap<T>(result: { data: T; error: { code?: string } | null }): T {
  if (result.error) {
    if (result.error.code === "23505") {
      throw new UserError("Этот Telegram уже подключён к другому профилю. Сначала отключи его там.", 409);
    }
    throw new Error("Database operation failed: " + (result.error.code || "unknown"));
  }
  return result.data;
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

async function hmac(key: Uint8Array<ArrayBuffer>, data: string) {
  const secret = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", secret, encoder.encode(data)));
}

async function signedTelegramId(raw: unknown) {
  if (typeof raw !== "string" || raw.length > 12000) return null;
  const fields = [...new URLSearchParams(raw)];
  if (new Set(fields.map(([key]) => key)).size !== fields.length) return null;
  const params = new Map(fields);
  const hash = params.get("hash"), authDate = params.get("auth_date");
  if (!hash || !/^[a-f0-9]{64}$/.test(hash) || !authDate || !/^\d{1,12}$/.test(authDate)) return null;
  const age = Math.floor(Date.now() / 1000) - Number(authDate);
  if (age < -30 || age > 600) return null;
  const data = fields.filter(([key]) => key !== "hash")
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, value]) => key + "=" + value).join("\n");
  const key = await hmac(encoder.encode("WebAppData"), botToken);
  const actual = Array.from(await hmac(key, data), byte => byte.toString(16).padStart(2, "0")).join("");
  if (!safeEqual(actual, hash)) return null;
  try {
    const id = JSON.parse(params.get("user") || "null")?.id;
    return Number.isSafeInteger(id) && id > 0 ? id as number : null;
  } catch {
    return null;
  }
}

function checkedZone(zone: unknown) {
  if (typeof zone !== "string" || zone.length > 80) throw new UserError("Выбери часовой пояс.");
  try {
    return new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    throw new UserError("Не удалось распознать часовой пояс.");
  }
}

async function login(initData: unknown) {
  const id = await signedTelegramId(initData);
  if (!id) throw new UserError("Открой мини-приложение заново из чата с ботом.", 401);
  const connection = unwrap(await db.from("telegram_connections").select("owner_id").eq("telegram_id", id).maybeSingle());
  if (!connection) throw new UserError("Сначала подключи Telegram в профиле на обычном сайте.", 403);
  const account = await db.auth.admin.getUserById(connection.owner_id);
  const user = account.data.user;
  if (account.error || !user?.email || !user.email_confirmed_at) {
    throw new UserError("Войди на сайт по почте и проверь подключение Telegram.", 403);
  }
  const link = await db.auth.admin.generateLink({ type: "magiclink", email: user.email });
  if (link.error || !link.data.properties || link.data.user?.id !== connection.owner_id) {
    throw new Error("Unable to issue account session");
  }
  const publicKey = Deno.env.get("SUPABASE_ANON_KEY") ||
    JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default;
  if (!publicKey) throw new Error("Missing server auth configuration");
  const authClient = createClient(project, publicKey, { auth });
  const result = await authClient.auth.verifyOtp({ type: "email", token_hash: link.data.properties.hashed_token });
  if (result.error || !result.data.session || result.data.user?.id !== connection.owner_id) {
    throw new Error("Unable to verify account session");
  }
  return result.data.session;
}

async function settings(ownerId: string) {
  const [linked, request] = await Promise.all([
    db.from("telegram_connections").select("account_label,timezone").eq("owner_id", ownerId).maybeSingle(),
    db.from("telegram_pairing").select("code,telegram_id,account_label").eq("owner_id", ownerId)
      .gt("expires_at", new Date().toISOString()).maybeSingle(),
  ]);
  const connection = unwrap(linked), pending = unwrap(request);
  return {
    connection: connection && { accountLabel: connection.account_label, timezone: connection.timezone },
    pending: pending && { code: pending.code, telegramId: pending.telegram_id, accountLabel: pending.account_label },
  };
}

async function website(request: Request, body: Record<string, unknown>) {
  if (body.action === "login") return json(await login(body.initData));
  const bearer = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!bearer) throw new UserError("Войди в профиль на сайте.", 401);
  const { data: { user }, error } = await db.auth.getUser(bearer);
  if (error || !user) throw new UserError("Войди в профиль на сайте ещё раз.", 401);
  const ownerId = user.id;
  switch (body.action) {
    case "status":
      break;
    case "begin": {
      const code = crypto.randomUUID();
      unwrap(await db.from("telegram_pairing").upsert({
        owner_id: ownerId, code, expires_at: new Date(Date.now() + 600000).toISOString(),
        telegram_id: null, account_label: null,
      }));
      return json({ ...await settings(ownerId), openUrl: "https://t.me/" + botName + "?start=link_" + code });
    }
    case "confirm": {
      if (typeof body.code !== "string" || !uuid.test(body.code) || !Number.isSafeInteger(body.telegramId)) {
        throw new UserError("Подключение устарело. Обнови статус.");
      }
      const connected = unwrap(await db.rpc("confirm_telegram_connection", {
        profile_id: ownerId, pairing_code: body.code, expected_telegram_id: body.telegramId,
        zone: checkedZone(body.timezone),
      }));
      if (!connected) throw new UserError("Подключение устарело. Обнови статус.", 409);
      break;
    }
    case "disconnect":
      unwrap(await db.rpc("disconnect_telegram", { profile_id: ownerId }));
      break;
    case "timezone":
      unwrap(await db.from("telegram_connections").update({ timezone: checkedZone(body.timezone) }).eq("owner_id", ownerId));
      break;
    default:
      throw new UserError("Неизвестная команда.");
  }
  return json(await settings(ownerId));
}

type MenuDay = {
  meals: { time: string; name: string; title: string; portions: number | null; side: string; location: string; cooked: boolean }[];
  batches: string[];
  events: string[];
};

function todayText(now: Date, day: string, timezone: string, days: Record<string, MenuDay>) {
  const title = new Intl.DateTimeFormat("ru-RU", { timeZone: timezone, weekday: "long", day: "numeric", month: "long" }).format(now);
  const plan = days[day];
  const lines = ["Меню на сегодня · " + title];
  if (!plan) return lines.join("") + "\n\nНа сегодня ничего не запланировано.";
  for (const meal of plan.meals) {
    const notes = [
      meal.portions ? meal.portions + " порц." : "",
      meal.location.toLowerCase(), meal.side ? "гарнир: " + meal.side : "",
      meal.cooked ? "приготовлено" : "",
    ].filter(Boolean);
    lines.push("", meal.time + " · " + meal.name, meal.title + (notes.length ? " · " + notes.join(" · ") : ""));
  }
  if (plan.batches.length) lines.push("", "Заготовки", ...plan.batches.map(batch => "• " + batch));
  if (plan.events.length) lines.push("", "События", ...plan.events.map(event => "• " + event));
  const text = lines.join("\n");
  return text.length <= 3900 ? text : text.slice(0, 3800) + "\n\nОстальное — в меню дня.";
}

async function send(chatId: number, text: string, url = miniApp, label = "Открыть К столу") {
  const response = await fetch("https://api.telegram.org/bot" + botToken + "/sendMessage", {
    method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ chat_id: chatId, text, reply_markup: { inline_keyboard: [[{ text: label, web_app: { url: url.href } }]] } }),
  });
  const result = await response.json().catch(() => null);
  if (response.status === 403) return;
  if (!response.ok || !result?.ok) throw new Error("Telegram sendMessage failed (" + response.status + ")");
}

async function webhook(update: Record<string, unknown>) {
  const message = update.message as {
    chat?: { id: number; type: string };
    from?: { id: number; username?: string; first_name?: string };
    text?: string;
  } | undefined;
  const chat = message?.chat, from = message?.from;
  if (!chat || chat.type !== "private" || !from || !Number.isSafeInteger(from.id) || chat.id !== from.id ||
      typeof message?.text !== "string") return;
  const [raw, argument] = message.text.trim().split(/\s+/, 2);
  const command = raw.toLowerCase().split("@")[0];
  if (command === "/start" && argument?.startsWith("link_") && uuid.test(argument.slice(5))) {
    const label = from.username ? "@" + from.username : (from.first_name || "Telegram").slice(0, 60) + " · ID " + from.id;
    const claimed = unwrap(await db.from("telegram_pairing").update({ telegram_id: from.id, account_label: label })
      .eq("code", argument.slice(5)).gt("expires_at", new Date().toISOString())
      .or("telegram_id.is.null,telegram_id.eq." + from.id).select("code").maybeSingle());
    await send(chat.id, claimed ? "Вернись на сайт. В разделе «Профиль → Telegram» обнови статус и подтверди подключение аккаунта." :
      "Ссылка истекла или уже использована. Запроси новую в профиле на сайте.");
    return;
  }
  if (command === "/today" || command === "сегодня") {
    const connection = unwrap(await db.from("telegram_connections").select("owner_id,timezone").eq("telegram_id", from.id).maybeSingle());
    if (!connection) {
      await send(chat.id, "Сначала подключи профиль в разделе «Профиль → Telegram» на обычном сайте «К столу».");
      return;
    }
    const row = unwrap(await db.from("menu_sync").select("telegram_days").eq("owner_id", connection.owner_id).maybeSingle());
    const now = new Date(), zone = connection.timezone || moscow;
    const day = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    const menuUrl = new URL(todayApp);
    menuUrl.searchParams.set("date", day);
    const text = !row?.telegram_days ? "Открой «К столу» под своим профилем и дождись синхронизации, затем снова отправь /today." :
      todayText(now, day, zone, row.telegram_days);
    await send(chat.id, text, menuUrl, "Открыть меню дня");
    return;
  }
  if (command === "/start" || command === "/help" || command === "/menu") {
    await send(chat.id, "В «К столу» можно менять меню и рецепты, планировать праздники, заготовки и закупки.\n\n/today — посмотреть, что запланировано на сегодня. Чтобы подключить команду, открой «Профиль → Telegram» на сайте.");
  }
}

Deno.serve(async request => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: cors });
  }
  if (request.method !== "POST") return json({ error: "Используй POST." }, 405);
  const fromBot = request.headers.get("X-Telegram-Bot-Api-Secret-Token");
  try {
    if (fromBot !== null) {
      if (!safeEqual(fromBot, webhookSecret)) throw new UserError("Запрос отклонён.", 403);
      await webhook(await request.json());
      return json({ ok: true });
    }
    if (request.headers.get("origin") !== site.origin) throw new UserError("Запрос отклонён.", 403);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new UserError("Не удалось прочитать запрос.");
    return await website(request, body);
  } catch (error) {
    if (error instanceof UserError) return json({ error: error.message }, error.status);
    console.error(error instanceof Error ? error.message.replaceAll(botToken, "[redacted]") : "Telegram request failed");
    return json({ error: "Telegram временно недоступен. Попробуй чуть позже." }, 500);
  }
});
