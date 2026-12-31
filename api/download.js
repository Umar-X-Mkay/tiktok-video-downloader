// Direct-download proxy: streams media with Content-Disposition: attachment
// so one click saves the file instead of opening it in a player page.
// GET /api/download?url=<media url>&filename=<name.mp4>
// Allowlisted to TikTok/TikWM CDN hosts only (no open proxy / SSRF).

const { Readable } = require("stream");

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const ALLOWED_SUFFIXES = [
  ".tiktokcdn.com",
  ".tiktokcdn-us.com",
  ".tiktokcdn-eu.com",
  ".akamaized.net",
  ".byteoversea.com",
  ".ibytedtos.com",
  ".tikwm.com",
  ".musical.ly",
];

function isAllowed(hostname) {
  const h = String(hostname || "").toLowerCase();
  return ALLOWED_SUFFIXES.some((s) => h === s.slice(1) || h.endsWith(s));
}

function safeFilename(name) {
  const clean = String(name || "tiktok-download")
    .replace(/[^\w.@-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
  return clean || "tiktok-download";
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS") return res.status(204).end();

  const rawUrl = (req.query && req.query.url) || "";
  const filename = safeFilename((req.query && req.query.filename) || "");

  let target;
  try {
    target = new URL(rawUrl);
  } catch {
    return res.status(400).json({ ok: false, error: "Invalid download URL." });
  }
  if (target.protocol !== "https:" || !isAllowed(target.hostname)) {
    return res
      .status(403)
      .json({ ok: false, error: "This download host is not allowed." });
  }

  try {
    const upstream = await fetch(target.toString(), {
      headers: { "User-Agent": UA, Referer: "https://www.tiktok.com/" },
      redirect: "follow",
    });
    if (!upstream.ok || !upstream.body) {
      return res
        .status(502)
        .json({ ok: false, error: "The file link has expired. Fetch the post again and retry." });
    }
    // Re-check the final host after redirects.
    try {
      const finalHost = new URL(upstream.url).hostname;
      if (!isAllowed(finalHost)) {
        return res.status(403).json({ ok: false, error: "Redirected to a host that is not allowed." });
      }
    } catch { /* keep streaming if URL parse fails */ }

    res.statusCode = 200;
    res.setHeader(
      "Content-Type",
      upstream.headers.get("content-type") || "application/octet-stream"
    );
    const len = upstream.headers.get("content-length");
    if (len) res.setHeader("Content-Length", len);
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="' + filename + '"'
    );
    res.setHeader("Cache-Control", "no-store");

    Readable.fromWeb(upstream.body).pipe(res);
  } catch (e) {
    if (!res.headersSent) {
      return res
        .status(502)
        .json({ ok: false, error: "Download failed. Please retry." });
    }
    res.end();
  }
};
