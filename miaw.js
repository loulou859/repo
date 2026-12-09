/**
 * Provider miaw.tv pour Nuvio / Stremio JS Addon
 * - Récupère le domaine actif dynamiquement depuis GitHub (avec cache)
 * - Résout directement les endpoints /api/watch/ et la chaîne de redirection blink/falzey
 */

// URL raw de ton fichier de configuration sur GitHub
const GITHUB_DOMAIN_URL = "https://raw.githubusercontent.com/TON_PSEUDO/TON_REPO/main/domains.json";
const FALLBACK_BASE_URL = "https://miaw.tv";

// Cache en mémoire pour éviter de requêter GitHub à chaque recherche
let cachedBaseUrl = null;
let lastFetchTime = 0;
const CACHE_TTL = 1000 * 60 * 30; // 30 minutes

const BASE_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
  "Accept": "application/json, text/plain, */*",
  "Accept-Language": "fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7"
};

/**
 * Récupère l'URL de base à jour depuis GitHub (supporte un JSON ou du texte brut)
 */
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
      const text = (await res.text()).trim();
      let resolvedDomain = "";

      // Si le fichier GitHub est un JSON (ex: { "miaw": "https://miaw.tv" })
      if (text.startsWith("{")) {
        const json = JSON.parse(text);
        resolvedDomain = json.miaw || json.url || json.domain || "";
      } else {
        // Si c'est un simple fichier .txt contenant juste l'URL
        resolvedDomain = text.split("\n")[0].trim();
      }

      if (resolvedDomain.startsWith("http")) {
        // Nettoyage du slash final éventuel
        cachedBaseUrl = resolvedDomain.replace(/\/+$/, "");
        lastFetchTime = now;
        return cachedBaseUrl;
      }
    }
  } catch (err) {
    console.warn("[Miaw] Impossible de récupérer le domaine sur GitHub, utilisation du fallback:", err.message);
  }

  return cachedBaseUrl || FALLBACK_BASE_URL;
}

/**
 * Construit les en-têtes dynamiques avec le bon Referer et Origin
 */
function buildHeaders(baseUrl) {
  return {
    ...BASE_HEADERS,
    "Referer": `${baseUrl}/`,
    "Origin": baseUrl
  };
}

/**
 * Suit manuellement les redirections 301/302 pour récupérer l'URL MP4 signée (?ff=...)
 */
async function resolveBlinkUrl(relativePath, baseUrl) {
  let currentUrl = relativePath.startsWith("http")
    ? relativePath
    : `${baseUrl}${relativePath}`;

  let maxRedirects = 6;
  const headers = buildHeaders(baseUrl);

  while (maxRedirects > 0) {
    const response = await fetch(currentUrl, {
      method: "GET",
      headers,
      redirect: "manual"
    });

    const status = response.status;

    if (status >= 300 && status < 400) {
      const location = response.headers.get("location");
      if (!location) break;

      currentUrl = location.startsWith("http")
        ? location
        : new URL(location, currentUrl).toString();

      maxRedirects--;
    } else if (status === 200 || status === 206) {
      return currentUrl;
    } else {
      throw new Error(`Échec résolution blink (HTTP ${status}) sur ${currentUrl}`);
    }
  }

  return currentUrl;
}

/**
 * Point d'entrée principal appelé par le lecteur (Nuvio)
 */
async function getStreams(tmdbId, mediaType, season = null, episode = null) {
  try {
    const baseUrl = await getBaseUrl();
    const headers = buildHeaders(baseUrl);

    let watchApiUrl = "";
    if (mediaType === "movie") {
      watchApiUrl = `${baseUrl}/api/watch/movie/${tmdbId}`;
    } else if (mediaType === "tv" && season !== null && episode !== null) {
      watchApiUrl = `${baseUrl}/api/watch/tv/${tmdbId}/${season}/${episode}`;
    } else {
      return [];
    }

    const apiRes = await fetch(watchApiUrl, {
      method: "GET",
      headers
    });

    if (!apiRes.ok) {
      console.error(`[Miaw] Erreur API ${apiRes.status} sur ${baseUrl}`);
      return [];
    }

    const data = await apiRes.json();
    const sources = data.sources || data.players || data || [];

    if (!Array.isArray(sources) || sources.length === 0) {
      return [];
    }

    const streams = [];

    for (const source of sources) {
      const rawUrl = source.url || source.src || source.link || "";
      const lang = (source.lang || source.language || "VF").toUpperCase();
      const label = source.name || source.label || source.host || "Lecteur Miaw";

      if (rawUrl.includes("/api/blink/")) {
        try {
          const directMp4Url = await resolveBlinkUrl(rawUrl, baseUrl);

          streams.push({
            name: `Miaw [${lang}]`,
            title: `${label} • Direct MP4 (1080p)`,
            url: directMp4Url,
            quality: "1080p",
            type: "mp4",
            headers: {
              "User-Agent": BASE_HEADERS["User-Agent"],
              "Referer": `${baseUrl}/`
            }
          });
        } catch (err) {
          console.warn(`[Miaw] Impossible de résoudre ${rawUrl}:`, err.message);
        }
      }
    }

    return streams;

  } catch (error) {
    console.error("[Miaw] Erreur globale:", error);
    return [];
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { getStreams };
}
