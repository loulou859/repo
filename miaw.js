// =============================================================
// Provider : Miaw.tv (VF/VOSTFR/VO français)
// Version : 1.0.0
// Architecture ES5 / Promises compatible Nuvio Mobile & Desktop
// =============================================================

var DOMAINS_URL = 'https://raw.githubusercontent.com/iokza/NoAds4Website/refs/heads/main/domains.json';
var MIAW_BASE = 'https://miaw.tv';
var MIAW_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
var TMDB_KEY = '2dca580c2a14b55200e784d157207b4d';

var _cachedBaseUrl = null;

function normalizeMiawDomain(raw) {
  if (!raw || typeof raw !== 'string') return 'https://miaw.tv';
  var val = raw.trim().replace(/\/+$/, '');
  if (val.indexOf('http://') === 0 || val.indexOf('https://') === 0) return val;
  if (val.indexOf('.') !== -1) return 'https://' + val;
  return 'https://miaw.' + val;
}

function detectBaseUrl() {
  if (_cachedBaseUrl) return Promise.resolve(_cachedBaseUrl);

  return fetch(DOMAINS_URL)
    .then(function(res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })
    .then(function(data) {
      var raw = data['miaw'];
      if (!raw) throw new Error('Clé "miaw" absente du domains.json');
      _cachedBaseUrl = normalizeMiawDomain(raw);
      console.log('[Miaw] Domaine récupéré:', _cachedBaseUrl);
      return _cachedBaseUrl;
    })
    .catch(function(err) {
      console.warn('[Miaw] domains.json échoué:', err.message, '— fallback https://miaw.tv');
      _cachedBaseUrl = MIAW_BASE;
      return _cachedBaseUrl;
    });
}

function getHeaders(baseUrl) {
  return {
    'User-Agent': MIAW_UA,
    'Referer': baseUrl + '/',
    'Origin': baseUrl,
    'Accept': 'application/json, text/plain, */*'
  };
}

function getTmdbMetadata(tmdbId, type) {
  var url = 'https://api.themoviedb.org/3/' + (type === 'tv' ? 'tv' : 'movie') + '/' + tmdbId + '?api_key=' + TMDB_KEY + '&language=fr-FR';

  return fetch(url)
    .then(function(res) { return res.json(); })
    .then(function(data) {
      return {
        name: data.title || data.name || 'Miaw',
        year: (data.release_date || data.first_air_date || '').split('-')[0],
        duration: data.runtime ? data.runtime + ' min' : ''
      };
    })
    .catch(function() {
      return { name: 'Miaw', year: '', duration: '' };
    });
}

function getEpisodeInfo(tmdbId, season, episode) {
  if (!tmdbId || !season || !episode) return Promise.resolve(null);

  var url = 'https://api.themoviedb.org/3/tv/' + tmdbId + '/season/' + season + '/episode/' + episode + '?api_key=' + TMDB_KEY + '&language=fr-FR';

  return fetch(url)
    .then(function(res) { return res.json(); })
    .then(function(data) {
      return {
        name: data.name || null,
        duration: data.runtime ? data.runtime + ' min' : null
      };
    })
    .catch(function() { return null; });
}

function parseLangInfo(lang) {
  if (!lang) return { icon: '🇫🇷', label: 'VF', priority: 1 };
  var l = String(lang).toUpperCase();

  if (l.indexOf('VOSTFR') !== -1 || l.indexOf('VOST') !== -1) {
    return { icon: '🔡', label: 'VOSTFR', priority: 2 };
  }
  if (l.indexOf('VF') !== -1 || l === 'FR') {
    return { icon: '🇫🇷', label: 'VF', priority: 1 };
  }
  if (l.indexOf('VO') !== -1 || l === 'EN') {
    return { icon: '🇬🇧', label: 'VO', priority: 3 };
  }
  return { icon: '🌍', label: l, priority: 4 };
}

function resolveBlinkUrl(targetUrl, baseUrl) {
  var headers = {
    'User-Agent': MIAW_UA,
    'Referer': baseUrl + '/',
    'Range': 'bytes=0-1'
  };

  return fetch(targetUrl, {
    method: 'GET',
    headers: headers
  })
    .then(function(res) {
      if (res && res.url && res.url.indexOf('.mp4') !== -1) {
        return res.url;
      }
      return targetUrl;
    })
    .catch(function(err) {
      console.warn('[Miaw] Échec résolution blink:', err.message);
      return null;
    });
}

function fetchWatchPlayers(baseUrl, tmdbId, mediaType, season, episode) {
  var watchUrl;
  if (mediaType === 'tv') {
    watchUrl = baseUrl + '/api/watch/tv/' + tmdbId + '/' + (season || 1) + '/' + (episode || 1);
  } else {
    watchUrl = baseUrl + '/api/watch/movie/' + tmdbId;
  }

  console.log('[Miaw] Fetch API:', watchUrl);

  return fetch(watchUrl, {
    method: 'GET',
    headers: getHeaders(baseUrl)
  })
    .then(function(res) {
      if (!res.ok) throw new Error('Watch HTTP ' + res.status);
      return res.json();
    })
    .then(function(json) {
      if (!json || !json.data || !Array.isArray(json.data.players)) {
        return [];
      }
      return json.data.players;
    });
}

function processPlayers(players, baseUrl, meta, season, episode, epInfo) {
  var tasks = [];

  for (var i = 0; i < players.length; i++) {
    (function(player) {
      if (!player || !player.src) return;

      var fullSrc = player.src.indexOf('http') === 0
        ? player.src
        : baseUrl + (player.src.indexOf('/') === 0 ? '' : '/') + player.src;

      var isM3u8 = fullSrc.indexOf('.m3u8') !== -1;
      var isBlink = player.choiceKey === 'blink' || fullSrc.indexOf('/api/blink/') !== -1;

      if (!isM3u8 && !isBlink) return;

      var langInfo = parseLangInfo(player.languageLabel || player.language);
      var serverName = player.name || 'Lecteur Miaw';

      var resolvePromise = isM3u8
        ? Promise.resolve(fullSrc)
        : resolveBlinkUrl(fullSrc, baseUrl);

      var task = resolvePromise.then(function(finalUrl) {
        if (!finalUrl) return null;

        var format = finalUrl.indexOf('.m3u8') !== -1 ? 'm3u8' : 'mp4';
        var quality = '1080p';

        var line1 = '🎬 ';
        if (season && episode) {
          var epTitle = epInfo && epInfo.name ? ' - ' + epInfo.name : '';
          line1 += 'S' + season + ' E' + episode + epTitle + ' | ' + meta.name;
        } else {
          line1 += meta.name + (meta.year ? ' (' + meta.year + ')' : '');
        }

        var specs = [
          '📺 ' + quality,
          langInfo.icon + ' ' + langInfo.label,
          '🎞️ ' + format.toUpperCase(),
          '📡 ' + serverName
        ];

        var duration = epInfo && epInfo.duration ? epInfo.duration : meta.duration;
        if (duration) specs.push('⏱️ ' + duration);

        return {
          name: 'Miaw - ' + langInfo.label + ' ' + quality,
          title: line1 + '\n' + specs.join(' | '),
          url: finalUrl,
          quality: quality,
          language: langInfo.label,
          lang: langInfo.label,
          format: format,
          provider: 'Miaw',
          priority: langInfo.priority,
          headers: {
            'User-Agent': MIAW_UA,
            'Referer': baseUrl + '/'
          }
        };
      });

      tasks.push(task);
    })(players[i]);
  }

  return Promise.all(tasks).then(function(results) {
    var valid = results.filter(function(item) { return item !== null; });
    valid.sort(function(a, b) {
      return (a.priority || 10) - (b.priority || 10);
    });
    return valid;
  });
}

function getStreams(tmdbId, mediaType, season, episode) {
  console.log('[Miaw] START tmdbId=' + tmdbId + ' type=' + mediaType + ' S' + season + 'E' + episode);

  var baseUrl;
  var meta;
  var epInfo;

  return Promise.all([
    detectBaseUrl(),
    getTmdbMetadata(tmdbId, mediaType),
    mediaType === 'tv' ? getEpisodeInfo(tmdbId, season, episode) : Promise.resolve(null)
  ])
    .then(function(results) {
      baseUrl = results[0];
      meta = results[1];
      epInfo = results[2];

      return fetchWatchPlayers(baseUrl, tmdbId, mediaType, season, episode);
    })
    .then(function(players) {
      console.log('[Miaw] ' + players.length + ' lecteurs bruts trouvés');
      return processPlayers(players, baseUrl, meta, season, episode, epInfo);
    })
    .then(function(streams) {
      console.log('[Miaw] ' + streams.length + ' sources finales');
      return streams;
    })
    .catch(function(err) {
      console.error('[Miaw] Erreur:', err.message || err);
      return [];
    });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getStreams: getStreams };
} else {
  global.getStreams = getStreams;
}
