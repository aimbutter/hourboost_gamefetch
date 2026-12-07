export default async function handler(req, res) {
  const { input } = req.query;
  const apiKey = process.env.STEAM_API_KEY;

  if (!apiKey) {
    return res.status(500).json({ error: 'STEAM_API_KEY is not configured on the server.' });
  }

  if (!input) {
    return res.status(400).json({ error: 'Please provide a Steam ID, Vanity URL, or Profile Link.' });
  }

  try {
    let cleaned = input.trim().replace(/\/$/, '');
    const idMatch = cleaned.match(/steamcommunity\.com\/id\/([^/]+)/i);
    const profileMatch = cleaned.match(/steamcommunity\.com\/profiles\/(\d+)/i);

    let steamId = null;

    if (profileMatch) {
      steamId = profileMatch[1];
    } else if (/^\d{17}$/.test(cleaned)) {
      steamId = cleaned;
    } else {
      const vanityName = idMatch ? idMatch[1] : cleaned;
      const resolveUrl = `https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/?key=${apiKey}&vanityurl=${encodeURIComponent(vanityName)}`;
      const resolveRes = await fetch(resolveUrl);
      const resolveData = await resolveRes.json();

      if (resolveData.response?.success === 1) {
        steamId = resolveData.response.steamid;
      } else {
        return res.status(404).json({ error: 'Could not find a Steam account matching that input.' });
      }
    }

    // Fetch Player Summary & Owned Games in parallel
    const [profileRes, gamesRes] = await Promise.all([
      fetch(`https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${apiKey}&steamids=${steamId}`),
      fetch(`https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${apiKey}&steamid=${steamId}&include_appinfo=true&include_played_free_games=true`)
    ]);

    const profileData = await profileRes.json();
    const gamesData = await gamesRes.json();

    const player = profileData.response?.players?.[0] || null;

    if (!gamesData.response || !gamesData.response.games) {
      return res.status(403).json({
        error: 'No games returned. Make sure the Steam profile and "Game details" are set to Public.'
      });
    }

    const games = gamesData.response.games.map((g) => ({
      appid: g.appid,
      name: g.name || `Unknown App (${g.appid})`,
      playtime_minutes: g.playtime_forever || 0,
      playtime_hours: Math.round(((g.playtime_forever || 0) / 60) * 10) / 10,
      playtime_2weeks_hours: Math.round(((g.playtime_2weeks || 0) / 60) * 10) / 10,
      header_image: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${g.appid}/capsule_sm_120.jpg`
    }));

    return res.status(200).json({
      profile: player
        ? {
            steamId,
            personaName: player.personaname,
            avatar: player.avatarmedium,
            profileUrl: player.profileurl
          }
        : { steamId },
      gameCount: gamesData.response.game_count,
      totalHours: Math.round(games.reduce((acc, g) => acc + g.playtime_minutes, 0) / 60),
      games
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to communicate with Steam API.' });
  }
}
