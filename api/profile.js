// Profile listing with layered strategies (datacenter IPs are often
// challenged by one source or another, so we try several):
//   1. TikWM /api/user/posts + /api/user/info
//   2. TikTok profile page HTML (header) + /api/post/item_list/ (videos)
//   3. TikTok creator embed page (recent video IDs) as a last resort
// The frontend also tries TikWM directly from the visitor's browser, which
// usually passes because it comes from a residential IP.
// GET /api/profile?unique_id=<handle>&cursor=<cursor>&count=<n>

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchText(url, headers) {
  const res = await fetch(url, {
    headers: Object.assign({ "User-Agent": UA }, headers || {}),
    redirect: "follow",
  });
  return { status: res.status, text: await res.text(), headers: res.headers };
}

function normalizeTikwmVideo(v) {
  return {
    id: v.video_id || v.id || "",
    title: v.title || "",
    cover: v.cover || v.origin_cover || "",
    duration: v.duration || 0,
    play: v.play || "",
    hdplay: v.hdplay || "",
    music: v.music || "",
    images: Array.isArray(v.images) ? v.images : [],
    digg_count: v.digg_count || 0,
    comment_count: v.comment_count || 0,
    share_count: v.share_count || 0,
    play_count: v.play_count || 0,
    create_time: v.create_time || 0,
  };
}

function normalizeItemListVideo(it) {
  const v = it.video || {};
  const stats = it.stats || it.statsV2 || {};
  return {
    id: it.id || "",
    title: it.desc || "",
    cover: v.cover || v.originCover || v.dynamicCover || "",
    duration: v.duration || 0,
    play: v.playAddr || v.downloadAddr || "",
    hdplay: "",
    music: (it.music && it.music.playUrl) || "",
    images:
      it.imagePost && Array.isArray(it.imagePost.images)
        ? it.imagePost.images
            .map((im) => im.imageURL && im.imageURL.urlList && im.imageURL.urlList[0])
            .filter(Boolean)
        : [],
    digg_count: Number(stats.diggCount || 0),
    comment_count: Number(stats.commentCount || 0),
    share_count: Number(stats.shareCount || 0),
    play_count: Number(stats.playCount || 0),
    create_time: Number(it.createTime || 0),
  };
}

async function tikwmPosts(uniqueId, cursor, count) {
  const url =
    "https://www.tikwm.com/api/user/posts?unique_id=" +
    encodeURIComponent(uniqueId) +
    "&count=" + count +
    "&cursor=" + encodeURIComponent(cursor) +
    "&web=1&hd=1";
  const { text } = await fetchText(url, { Referer: "https://www.tikwm.com/" });
  const json = JSON.parse(text); // throws if Cloudflare challenge HTML
  if (json.code !== 0 || !json.data || !Array.isArray(json.data.videos)) {
    throw new Error(json.msg || "tikwm posts failed");
  }
  return {
    videos: json.data.videos.map(normalizeTikwmVideo),
    cursor: String(json.data.cursor != null ? json.data.cursor : ""),
    hasMore: !!json.data.hasMore,
  };
}

async function tikwmInfo(uniqueId) {
  const url =
    "https://www.tikwm.com/api/user/info?unique_id=" + encodeURIComponent(uniqueId);
  const { text } = await fetchText(url, { Referer: "https://www.tikwm.com/" });
  const json = JSON.parse(text);
  if (json.code !== 0 || !json.data || !json.data.user) throw new Error("tikwm info failed");
  const u = json.data.user;
  const s = json.data.stats || {};
  return {
    unique_id: u.uniqueId || uniqueId,
    nickname: u.nickname || uniqueId,
    avatar: u.avatarLarger || u.avatarMedium || u.avatarThumb || "",
    signature: u.signature || "",
    verified: !!u.verified,
    follower_count: Number(s.followerCount || 0),
    following_count: Number(s.followingCount || 0),
    heart_count: Number(s.heartCount || s.heart || 0),
    video_count: Number(s.videoCount || 0),
    sec_uid: u.secUid || "",
  };
}

async function profileFromHtml(uniqueId) {
  const { status, text, headers } = await fetchText(
    "https://www.tiktok.com/@" + encodeURIComponent(uniqueId),
    { "Accept-Language": "en-US,en;q=0.9" }
  );
  if (status !== 200) throw new Error("profile page " + status);
  const m = text.match(
    /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/
  );
  if (!m) throw new Error("profile data not found");
  const data = JSON.parse(m[1]);
  const scope = data.__DEFAULT_SCOPE__ || {};
  const detail = scope["webapp.user-detail"] || {};
  const userInfo = detail.userInfo || {};
  const u = userInfo.user || {};
  const s = userInfo.stats || userInfo.statsV2 || {};
  if (!u.uniqueId) throw new Error("user not found");
  const ctx = scope["webapp.app-context"] || {};
  let cookie = "";
  try {
    const setCookies =
      typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
    cookie = setCookies.map((c) => c.split(";")[0]).join("; ");
  } catch { /* optional */ }
  return {
    profile: {
      unique_id: u.uniqueId,
      nickname: u.nickname || u.uniqueId,
      avatar: u.avatarLarger || u.avatarMedium || u.avatarThumb || "",
      signature: u.signature || "",
      verified: !!u.verified,
      follower_count: Number(s.followerCount || 0),
      following_count: Number(s.followingCount || 0),
      heart_count: Number(s.heartCount || s.heart || 0),
      video_count: Number(s.videoCount || 0),
      sec_uid: u.secUid || "",
    },
    wid: ctx.wid || "",
    cookie,
  };
}

async function itemList(secUid, cursor, count, wid, cookie, uniqueId) {
  const params = new URLSearchParams({
    WebIdLastTime: String(Math.floor(Date.now() / 1000)),
    aid: "1988",
    app_language: "en",
    app_name: "tiktok_web",
    browser_language: "en-US",
    browser_name: "Mozilla",
    browser_online: "true",
    browser_platform: "Win32",
    channel: "tiktok_web",
    cookie_enabled: "true",
    count: String(Math.min(count, 15)),
    coverFormat: "2",
    cursor: String(cursor || "0"),
    device_id: String(wid || "7380000000000000000"),
    device_platform: "web_pc",
    focus_state: "true",
    from_page: "user",
    history_len: "2",
    is_fullscreen: "false",
    is_page_visible: "true",
    language: "en",
    os: "windows",
    post_item_list_request_type: "0",
    priority_region: "",
    region: "US",
    root_referer: "https://www.tiktok.com/",
    screen_height: "1080",
    screen_width: "1920",
    secUid: secUid,
    tz_name: "America/New_York",
    webcast_language: "en",
  });
  const headers = { Referer: "https://www.tiktok.com/@" + uniqueId };
  if (cookie) headers.Cookie = cookie;
  const { text } = await fetchText(
    "https://www.tiktok.com/api/post/item_list/?" + params.toString(),
    headers
  );
  if (!text) throw new Error("item_list empty");
  const json = JSON.parse(text);
  if (!Array.isArray(json.itemList) || json.itemList.length === 0) {
    throw new Error("item_list no items");
  }
  return {
    videos: json.itemList.map(normalizeItemListVideo),
    cursor: String(json.cursor != null ? json.cursor : ""),
    hasMore: !!json.hasMore,
  };
}

// TikTok creator item-list: works unsigned, max 15 per page, cursor is the
// last item's createTime in milliseconds (1-item overlap, dedupe client-side).
async function creatorItemList(secUid, cursor, count, uniqueId) {
  const params = new URLSearchParams({
    aid: "1988",
    app_name: "tiktok_web",
    device_platform: "web_pc",
    secUid: secUid,
    cursor: String(cursor || "0"),
    count: String(Math.min(count, 15)),
    type: "1",
  });
  const { status, text } = await fetchText(
    "https://www.tiktok.com/api/creator/item_list/?" + params.toString(),
    { Referer: "https://www.tiktok.com/@" + uniqueId }
  );
  if (status !== 200 || !text) throw new Error("creator item_list " + status);
  const json = JSON.parse(text);
  if (!Array.isArray(json.itemList) || json.itemList.length === 0) {
    throw new Error("creator item_list no items");
  }
  const videos = json.itemList.map(normalizeItemListVideo);
  const last = json.itemList[json.itemList.length - 1];
  return {
    videos,
    cursor: last && last.createTime ? String(Number(last.createTime) * 1000) : "",
    hasMore: !!json.hasMorePrevious,
  };
}

async function embedIds(uniqueId) {
  const { status, text } = await fetchText(
    "https://www.tiktok.com/embed/@" + encodeURIComponent(uniqueId),
    { "Accept-Language": "en-US,en;q=0.9" }
  );
  if (status !== 200) throw new Error("embed " + status);
  const ids = [];
  const seen = new Set();
  const re = /\/video\/(\d{15,})/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (!seen.has(m[1])) { seen.add(m[1]); ids.push(m[1]); }
  }
  if (!ids.length) throw new Error("embed no ids");
  return ids.map((id) => ({
    id, title: "", cover: "", duration: 0, play: "", hdplay: "", music: "",
    images: [], digg_count: 0, comment_count: 0, share_count: 0,
    play_count: 0, create_time: 0,
  }));
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS");
  if (req.method === "OPTIONS") return res.status(204).end();

  const uniqueId = String((req.query && req.query.unique_id) || "")
    .replace(/^@/, "")
    .trim();
  const cursor = String((req.query && req.query.cursor) || "0");
  const count = Math.max(1, Math.min(35, Number((req.query && req.query.count) || 15)));

  if (!/^[A-Za-z0-9._]{1,64}$/.test(uniqueId)) {
    return res.status(400).json({ ok: false, error: "Please enter a valid TikTok @username." });
  }

  const errors = [];
  let profile = null;
  let page = null;
  let source = "";
  const firstPage = cursor === "0" || cursor === "";
  let secUid = String((req.query && req.query.sec_uid) || "");

  // Header (first page) + secUid: TikTok profile HTML is the reliable route.
  let htmlCtx = null;
  if (firstPage || !secUid) {
    try {
      htmlCtx = await profileFromHtml(uniqueId);
      profile = htmlCtx.profile;
      secUid = secUid || htmlCtx.profile.sec_uid || "";
    } catch (e) { errors.push("profile-html: " + e.message); }
  }

  // Strategy 1: TikTok creator item-list (verified working unsigned).
  if (secUid) {
    try {
      page = await creatorItemList(secUid, cursor, count, uniqueId);
      source = "tiktok-creator-item-list";
    } catch (e) { errors.push("creator-item-list: " + e.message); }
  }

  // Strategy 2: TikWM posts / info.
  if (!page) {
    try {
      page = await tikwmPosts(uniqueId, cursor, count);
      source = "tikwm";
    } catch (e) { errors.push("tikwm-posts: " + e.message); }
  }
  if (firstPage && !profile) {
    try {
      profile = await tikwmInfo(uniqueId);
    } catch (e) { errors.push("tikwm-info: " + e.message); }
  }

  // Strategy 3: signed-style post item_list attempt.
  if (!page && secUid) {
    try {
      await sleep(300);
      page = await itemList(
        secUid, cursor, count,
        htmlCtx ? htmlCtx.wid : "", htmlCtx ? htmlCtx.cookie : "", uniqueId
      );
      source = "tiktok-item-list";
    } catch (e) { errors.push("item-list: " + e.message); }
  }

  // Strategy 3: creator embed IDs (first page only, no pagination).
  if (!page && (cursor === "0" || cursor === "")) {
    try {
      const videos = await embedIds(uniqueId);
      page = { videos, cursor: "", hasMore: false };
      source = "tiktok-embed";
    } catch (e) { errors.push("embed: " + e.message); }
  }

  if (!profile && !page) {
    return res.status(502).json({
      ok: false,
      error:
        "Could not load this profile. Check the username is correct and public, then retry.",
      detail: errors,
    });
  }

  return res.status(200).json({
    ok: true,
    profile,
    sec_uid: secUid,
    videos: page ? page.videos : [],
    cursor: page ? page.cursor : "",
    hasMore: page ? page.hasMore : false,
    source,
    partial: !page,
    detail: errors,
  });
};
