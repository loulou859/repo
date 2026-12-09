function processPlayers(players, baseUrl, meta, season, episode, epInfo) {
  var bestByLang = {};

  // Sélection du meilleur lecteur par langue (blink > miwav > miaw2)
  for (var i = 0; i < players.length; i++) {
    var p = players[i];
    if (!p || !p.src) continue;

    var fullSrc = p.src.indexOf('http') === 0
      ? p.src
      : baseUrl + (p.src.indexOf('/') === 0 ? '' : '/') + p.src;

    var rank = 0;
    if (p.choiceKey === 'blink' || fullSrc.indexOf('/api/blink/') !== -1) rank = 3;
    else if (p.choiceKey === 'miwav') rank = 2;
    else if (fullSrc.indexOf('.m3u8') !== -1) rank = 1;

    if (rank === 0) continue;

    var langInfo = parseLangInfo(p.languageLabel || p.language);
    var langKey = langInfo.label;

    if (!bestByLang[langKey] || rank > bestByLang[langKey].rank) {
      bestByLang[langKey] = { player: p, fullSrc: fullSrc, rank: rank, langInfo: langInfo };
    }
  }

  var selectedKeys = Object.keys(bestByLang);
  var tasks = [];

  for (var k = 0; k < selectedKeys.length; k++) {
    (function(entry) {
      var isM3u8 = entry.fullSrc.indexOf('.m3u8') !== -1;
      var resolvePromise = isM3u8
        ? Promise.resolve(entry.fullSrc)
        : resolveBlinkUrl(entry.fullSrc, baseUrl);

      var task = resolvePromise.then(function(finalUrl) {
        if (!finalUrl) return null;

        var format = finalUrl.indexOf('.m3u8') !== -1 ? 'm3u8' : 'mp4';
        var quality = '1080p';
        var langInfo = entry.langInfo;
        var serverName = entry.player.name || 'Lecteur Miaw';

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
    })(bestByLang[selectedKeys[k]]);
  }

  return Promise.all(tasks).then(function(results) {
    var valid = results.filter(function(item) { return item !== null; });
    valid.sort(function(a, b) {
      return (a.priority || 10) - (b.priority || 10);
    });
    return valid;
  });
}
