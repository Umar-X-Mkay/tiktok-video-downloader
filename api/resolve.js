// Resolve a TikTok post URL to no-watermark media via the public TikWM API.
// GET /api/resolve?url=<tiktok url>   or   POST /api/resolve { "url": "..." }

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function extractUrl(text) {
  if (!text) return "";
  const m = String(text).match(/https?:\/\/[^\s"'<>]+/i);
  return m ? m[0].replace(/[),.]+$/, "") : String(text).trim();
}

async function tikwmResolve(url) {
  const api =
    "https://www.tikwm.com/api/?url=" + encodeURIComponent(url) + "&hd=1";
  const res = await fetch(api, {
    headers: { "User-Agent": UA, Referer: "https://www.tikwm.com/" },
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("Resolver returned an unexpected response. Please retry.");
  }
  return json;
}

function normalize(d) {
  return {
    id: d.id || "",
    title: d.title || "",
    cover: d.cover || d.origin_cover || "",
    duration: d.duration || 0,
    play: d.play || "",
    hdplay: d.hdplay || "",
    size: d.size || 0,
    hd_size: d.hd_size || 0,
    music: d.music || "",
    music_info: d.music_info
      ? {
          title: d.music_info.title || "",
          author: d.music_info.author || "",
          cover: d.music_info.cover || "",
          play: d.music_info.play || d.music || "",
        }
      : null,
    images: Array.isArray(d.images) ? d.images : [],
    author: d.author
      ? {
          unique_id: d.author.unique_id || "",
          nickname: d.author.nickname || "",
          avatar: d.author.avatar || "",
        }
      : null,
    digg_count: d.digg_count || 0,
    comment_count: d.comment_count || 0,
    share_count: d.share_count || 0,
    play_count: d.play_count || 0,
    create_time: d.create_time || 0,
  };
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(204).end();

  let raw = "";
  if (req.method === "POST") {
    let body = req.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    raw = (body && body.url) || "";
  } else {
    raw = (req.query && req.query.url) || "";
  }

  const url = extractUrl(raw);
  if (!/tiktok\.com/i.test(url)) {
    return res.status(400).json({
      ok: false,
      error: "Please paste a valid TikTok link (video, photo, or short link).",
    });
  }

  try {
    let json = await tikwmResolve(url);
    // TikWM free tier is ~1 request/second per IP; retry once on limit.
    if (json.code !== 0 && /limit/i.test(json.msg || "")) {
      await sleep(1300);
      json = await tikwmResolve(url);
    }
    if (json.code !== 0 || !json.data) {
      const msg = json.msg || "Could not fetch this post.";
      return res.status(502).json({
        ok: false,
        error:
          /limit/i.test(msg)
            ? "The resolver is busy right now (rate limit). Wait a few seconds and tap Retry."
            : "Could not fetch this post. It may be private, deleted, or the link is wrong. (" + msg + ")",
      });
    }
    return res.status(200).json({ ok: true, data: normalize(json.data) });
  } catch (e) {
    return res.status(502).json({
      ok: false,
      error: "Network error while fetching this post. Please retry.",
    });
  }
};
