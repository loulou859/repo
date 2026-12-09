const GITHUB_DOMAIN_URL = "https://raw.githubusercontent.com/iokza/NoAds4Website/refs/heads/main/domains.json";
const FALLBACK_BASE_URL = "https://miaw.tv";

let cachedBaseUrl = null;
let lastFetchTime = 0;
const CACHE_TTL = 1000 * 60 * 30;

const BASE_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
  "Accept": "application/json, text/plain, */*",
  "Accept-Language": "fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7"
};

function normalizeMiawUrl(rawValue) {
  if (!rawValue || typeof rawValue !== "string") return "";
  const val = rawValue.trim().replace(/\/+$/, "");
  if (val.startsWith("http://") || val.startsWith("https://")) return val;
  if (val.includes(".")) return `https://${val}`;
  return `https://miaw.${val}`;
}

async function getBaseUrl() {
  const now = Date.now();
  if (cachedBaseUrl && (now - lastFetchTime) < CACHE_TTL) {
    return cachedBaseUrl;
  }

  try {
    const res = await fetch(GITHUB_DOMAIN_URL, {
      method: "GET",
      headers: { "Cache-Control": "no-cache" }
    });

    if (res.ok) {
      const json = await res.json();
      const normalized = normalizeMiawUrl(json.miaw);
      if (normalized) {
        cachedBaseUrl = normalized;
        lastFetchTime = now;
        return cachedBaseUrl;
      }
    }
  } catch (err) {
    console.log("[Miaw] Fallback domaine:", err.message);
  }

  return cachedBaseUrl || FALLBACK_BASE_URL;
}

/**
 * Résout l'URL MP4 finale via HEAD / Range GET (compatible React Native / Hermes)
 */
async function resolveBlinkUrl(targetUrl, baseUrl) {
  const headers = {
    ...BASE_HEADERS,
    "Referer": `${baseUrl}/`,
    "Origin": baseUrl
  };

  try {
    const response = await fetch(targetUrl, {
      method: "HEAD",
      headers,
      redirect: "follow"
    });
    if (response.url && response.url.includes(".mp4")) {
      return response.url;
    }
  } catch (_) {}

  const rangeRes = await fetch(targetUrl, {
    method: "GET",
    headers: { ...headers, "Range": "bytes=0-1" },
    redirect: "follow"
  });

  return rangeRes.url || targetUrl;
}

async function getStreams(tmdbId, mediaType, season = null, episode = null) {
  try {
    const baseUrl = await getBaseUrl();
    const headers = {
      ...BASE_HEADERS,
      "Referer": `${baseUrl}/`,
      "Origin": baseUrl
    };

    let watchApiUrl = "";
    if (mediaType === "movie") {
      watchApiUrl = `${baseUrl}/api/watch/movie/${tmdbId}`;
    } else if (mediaType === "tv" && season !== null && episode !== null) {
      watchApiUrl = `${baseUrl}/api/watch/tv/${tmdbId}/${season}/${episode}`;
    } else {
      return [];
    }

    const apiRes = await fetch(watchApiUrl, { method: "GET", headers });
    if (!apiRes.ok) return [];

    const json = await apiRes.json();
    // Extraction depuis json.data.players
    const players = (json && json.data && Array.isArray(json.data.players))
      ? json.data.players
      : [];

    if (players.length === 0) return [];

    const streams = [];
    const streamHeaders = {
      "User-Agent": BASE_HEADERS["User-Agent"],
      "Referer": `${baseUrl}/`
    };

    for (const player of players) {
      if (!player || !player.src) continue;

      const lang = (player.languageLabel || player.language || "VF").toUpperCase();
      const playerName = player.name || "Lecteur Miaw";
      const fullSrc = player.src.startsWith("http")
        ? player.src
        : `${baseUrl}${player.src.startsWith("/") ? "" : "/"}${player.src}`;

      // 1. Flux directs m3u8 (miwav, miaw2 / uqload proxy)
      if (fullSrc.includes(".m3u8")) {
        streams.push({
          name: `Miaw [${lang}]`,
          title: `${playerName} • HLS (1080p)`,
          url: fullSrc,
          quality: "1080p",
          headers: streamHeaders
        });
      }
      // 2. Flux MP4 principal (blink)
      else if (player.choiceKey === "blink" || fullSrc.includes("/api/blink/")) {
        try {
          const directMp4Url = await resolveBlinkUrl(fullSrc, baseUrl);
          streams.push({
            name: `Miaw [${lang}]`,
            title: `${playerName} • Direct MP4 (1080p)`,
            url: directMp4Url,
            quality: "1080p",
            headers: streamHeaders
          });
        } catch (err) {
          console.log(`[Miaw] Erreur blink (${lang}):`, err.message);
        }
      }
    }

    return streams;
  } catch (error) {
    console.log("[Miaw] Erreur globale:", error.message);
    return [];
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { getStreams };
}
