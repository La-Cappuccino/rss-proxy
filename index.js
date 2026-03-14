/**
 * RSS Proxy Service for WorldMonitor
 * 
 * Endpoints:
 * - GET /rss?url=<rss_feed_url> - Fetch and proxy RSS feed
 * - GET /health - Health check
 * 
 * Deploy on Coolify or any Node.js host
 */

import express from 'express';
import cors from 'cors';

const app = express();
const PORT = process.env.PORT || 3000;

// Enable CORS for all origins (WorldMonitor needs this)
app.use(cors());

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// RSS Proxy endpoint
app.get('/rss', async (req, res) => {
  const feedUrl = req.query.url;
  
  if (!feedUrl) {
    return res.status(400).json({ error: 'Missing url parameter' });
  }

  try {
    const controller = new AbortController();
    const timeout = feedUrl.includes('news.google.com') ? 20000 : 12000;
    const timer = setTimeout(() => controller.abort(), timeout);

    console.log(`[rss-proxy] Fetching: ${feedUrl}`);

    const response = await fetch(feedUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'application/rss+xml, application/xml, text/xml, */*',
      },
      redirect: 'follow',
    });
    clearTimeout(timer);

    const data = await response.text();
    
    res.status(response.status);
    res.setHeader('Content-Type', 'application/xml');
    res.setHeader('Cache-Control', 'public, max-age=300'); // 5 min cache
    res.send(data);
    
    console.log(`[rss-proxy] OK: ${feedUrl} (${data.length} bytes)`);
  } catch (error) {
    console.error(`[rss-proxy] Error: ${feedUrl}`, error.message);
    
    if (error.name === 'AbortError') {
      return res.status(504).json({ error: 'Feed timeout' });
    }
    
    res.status(502).json({ error: 'Failed to fetch feed', details: error.message });
  }
});

// Batch endpoint for multiple feeds
app.post('/rss/batch', express.json(), async (req, res) => {
  const { urls } = req.body;
  
  if (!urls || !Array.isArray(urls)) {
    return res.status(400).json({ error: 'Missing urls array' });
  }

  const results = await Promise.allSettled(
    urls.map(async (url) => {
      const response = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Accept': 'application/rss+xml, application/xml, text/xml, */*',
        },
        signal: AbortSignal.timeout(10000),
      });
      return { url, data: await response.text() };
    })
  );

  res.json({
    success: results.filter(r => r.status === 'fulfilled').length,
    failed: results.filter(r => r.status === 'rejected').length,
    results: results.map((r, i) => ({
      url: urls[i],
      status: r.status,
      data: r.status === 'fulfilled' ? r.value.data : null,
      error: r.status === 'rejected' ? r.reason.message : null,
    })),
  });
});

app.listen(PORT, () => {
  console.log(`RSS Proxy running on port ${PORT}`);
  console.log(`Health: http://localhost:${PORT}/health`);
  console.log(`RSS:    http://localhost:${PORT}/rss?url=<feed_url>`);
});
