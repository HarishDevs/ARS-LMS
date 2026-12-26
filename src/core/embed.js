'use strict';
/** Turn a YouTube or Vimeo page address into its privacy-friendly player address; anything else is refused. */
function embedUrl(link) {
  let u;
  try { u = new URL(String(link || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^www\./, '');
  const parts = u.pathname.split('/').filter(Boolean);
  let id = null;
  if (host === 'youtu.be') id = parts[0];
  else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') id = u.searchParams.get('v') || (['embed', 'shorts', 'live'].includes(parts[0]) ? parts[1] : null);
  else if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const n = parts.find((p) => /^\d{6,12}$/.test(p));
    return n ? 'https://player.vimeo.com/video/' + n : null;
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? 'https://www.youtube-nocookie.com/embed/' + id : null;
}
module.exports = { embedUrl };
