const TENOR = "https://tenor.googleapis.com/v2";
const TENOR_KEY = process.env.TENOR_KEY;

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Tenor API error");
  return res.json();
}

export async function searchGif(query) {
  if (!TENOR_KEY) return null;
  try {
    const url = `${TENOR}/search?q=${encodeURIComponent(
      query
    )}&key=${TENOR_KEY}&limit=1&media_filter=gif`;
    const json = await fetchJson(url);
    const gif =
      json?.results?.[0]?.media_formats?.gif?.url || json?.results?.[0]?.url;
    return gif || null;
  } catch (e) {
    console.error("[GIF search ERROR]", e);
    return null;
  }
}

export async function randomGif(category) {
  if (!TENOR_KEY) return null;
  try {
    const url = `${TENOR}/search?q=${encodeURIComponent(
      category
    )}&key=${TENOR_KEY}&limit=20&media_filter=gif&random=true`;
    const json = await fetchJson(url);
    const items = json?.results || [];
    if (!items.length) return null;
    const pick = items[Math.floor(Math.random() * items.length)];
    return pick?.media_formats?.gif?.url || pick?.url || null;
  } catch (e) {
    console.error("[GIF random ERROR]", e);
    return null;
  }
}
