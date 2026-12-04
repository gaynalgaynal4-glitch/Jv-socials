const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "public, max-age=300, s-maxage=300",
    "access-control-allow-origin": "*"
  }
});

async function fetchJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Upstream returned ${r.status}`);
  return r.json();
}

async function telegramChat(token, chat) {
  const data = await fetchJson(`https://api.telegram.org/bot${token}/getChat?chat_id=${encodeURIComponent(chat)}`);
  if (!data.ok) throw new Error(data.description || "Telegram getChat failed");
  const c = data.result;
  let avatar = null;
  if (c.photo?.small_file_id) {
    try {
      const file = await fetchJson(`https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(c.photo.small_file_id)}`);
      if (file.ok && file.result.file_path) {
        const imageRes = await fetch(`https://api.telegram.org/file/bot${token}/${file.result.file_path}`);
        if (imageRes.ok) {
          const type = imageRes.headers.get("content-type") || "image/jpeg";
          const bytes = Buffer.from(await imageRes.arrayBuffer());
          avatar = `data:${type};base64,${bytes.toString("base64")}`;
        }
      }
    } catch { /* profile image is optional */ }
  }
  return {
    displayName: c.title || c.first_name || c.username || chat,
    avatar,
    members: Number.isFinite(c.members_count) ? c.members_count : undefined,
    status: "Telegram public channel"
  };
}

async function tiktokProfile(token) {
  if (!token) return { status: "TikTok authorization required" };
  const url = "https://open.tiktokapis.com/v2/user/info/?fields=display_name,avatar_url,follower_count";
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const body = await r.json();
  if (!r.ok || body.error?.code && body.error.code !== "ok") {
    return { status: "TikTok token/API access needs setup" };
  }
  const u = body.data?.user || {};
  return {
    displayName: u.display_name,
    avatar: u.avatar_url,
    followers: Number.isFinite(u.follower_count) ? u.follower_count : undefined,
    status: "TikTok profile connected"
  };
}

export default async () => {
  const profiles = {
    youtube: { status: "YouTube API key required" },
    tiktok1: await tiktokProfile(process.env.TIKTOK_ACCESS_TOKEN_1),
    tiktok2: await tiktokProfile(process.env.TIKTOK_ACCESS_TOKEN_2),
    telegram_channel: { status: "Telegram bot token required" },
    telegram_admin: { status: "Telegram Bot API cannot look up a user's photo by username alone" },
    instagram: { status: "Personal Instagram accounts are not supported by the Instagram Graph API" }
  };

  if (process.env.YOUTUBE_API_KEY) {
    try {
      const u = new URL("https://www.googleapis.com/youtube/v3/channels");
      u.search = new URLSearchParams({
        part: "snippet,statistics",
        forHandle: "jv-60fps",
        key: process.env.YOUTUBE_API_KEY
      });
      const body = await fetchJson(u);
      const c = body.items?.[0];
      if (c) profiles.youtube = {
        displayName: c.snippet?.title,
        avatar: c.snippet?.thumbnails?.high?.url || c.snippet?.thumbnails?.medium?.url,
        subscribers: Number(c.statistics?.subscriberCount),
        status: "YouTube profile connected"
      };
      else profiles.youtube.status = "YouTube channel not found";
    } catch { profiles.youtube.status = "YouTube API request failed"; }
  }

  if (process.env.TELEGRAM_BOT_TOKEN) {
    try {
      profiles.telegram_channel = await telegramChat(process.env.TELEGRAM_BOT_TOKEN, "@jv_60fps");
    } catch { profiles.telegram_channel = { status: "Add the bot to the channel as an administrator" }; }
  }

  if (process.env.INSTAGRAM_AVATAR_URL) {
    profiles.instagram.avatar = process.env.INSTAGRAM_AVATAR_URL;
    profiles.instagram.status = "Personal account · avatar supplied manually; live stats unavailable";
  }

  return json({ ok: true, updatedAt: new Date().toISOString(), profiles });
};
