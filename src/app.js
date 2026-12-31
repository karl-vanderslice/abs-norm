import fs from 'node:fs';
import express from 'express';
import { loadDatasetFromPath } from './dataset.js';
import { buildRss, matchScore, normalize, toAbsMatch } from './metadata.js';

function withRuntimeFeedUrl(dataset, publicBaseUrl) {
  const base = (publicBaseUrl || '').toString().replace(/\/+$/, '');
  const feedUrl = `${base}/rss/norm-macdonald-live.xml`;
  return {
    ...dataset,
    podcast: {
      ...dataset.podcast,
      feedUrl
    }
  };
}

function queryParam(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return '';
}

function isValidDataset(dataset) {
  return Boolean(
    dataset &&
      typeof dataset === 'object' &&
      !Array.isArray(dataset) &&
      dataset.podcast &&
      typeof dataset.podcast === 'object' &&
      !Array.isArray(dataset.podcast) &&
      Array.isArray(dataset.podcast.tags) &&
      Array.isArray(dataset.podcast.genres) &&
      Array.isArray(dataset.episodes)
  );
}

function createDatasetCache(dataPath, publicBaseUrl) {
  let cached = null;

  return () => {
    let stat;
    try {
      stat = fs.statSync(dataPath);
    } catch (err) {
      cached = null;
      return { entry: null, invalid: err?.code !== 'ENOENT' };
    }

    const stamp = `${stat.mtimeMs}:${stat.size}:${stat.ino}`;
    if (cached && cached.stamp === stamp) {
      return { entry: cached, invalid: false };
    }

    try {
      const dataset = loadDatasetFromPath(dataPath);
      if (!isValidDataset(dataset)) {
        cached = null;
        return { entry: null, invalid: true };
      }
      const runtimeDataset = withRuntimeFeedUrl(dataset, publicBaseUrl);
      const haystack = [
        runtimeDataset.podcast.title,
        runtimeDataset.podcast.subtitle,
        runtimeDataset.podcast.author,
        ...runtimeDataset.podcast.tags,
        ...runtimeDataset.podcast.genres,
        ...runtimeDataset.episodes.map((episode) => episode.title)
      ];
      cached = {
        stamp,
        runtimeDataset,
        haystack,
        absMatch: toAbsMatch(runtimeDataset),
        rssXml: buildRss(runtimeDataset)
      };
      return { entry: cached, invalid: false };
    } catch {
      cached = null;
      return { entry: null, invalid: true };
    }
  };
}

export function createApp({ dataPath, publicBaseUrl }) {
  const app = express();
  app.disable('x-powered-by');
  const getDataset = createDatasetCache(dataPath, publicBaseUrl);

  app.get('/healthz', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/search', (req, res) => {
    const { entry, invalid } = getDataset();
    if (!entry) {
      return res.status(500).json({
        error: invalid
          ? 'Dataset is unreadable or invalid JSON. Run `make scrape` to rebuild it.'
          : 'Dataset not found. Run `make scrape` first.'
      });
    }

    const mediaType = normalize(queryParam(req.query.mediaType));
    if (mediaType && mediaType !== 'podcast') {
      return res.json({ matches: [] });
    }

    const query = queryParam(req.query.query).trim() || queryParam(req.query.title).trim();
    const author = queryParam(req.query.author).trim();

    const titleScore = query ? matchScore(query, entry.haystack) : 0;
    const authorScore = author ? matchScore(author, [entry.runtimeDataset.podcast.author]) : 0;
    const score = Math.max(titleScore, authorScore);
    if (score <= 0) {
      return res.json({ matches: [] });
    }

    return res.json({ matches: [entry.absMatch] });
  });

  app.get('/podcast/norm-macdonald-live', (_req, res) => {
    const { entry, invalid } = getDataset();
    if (!entry) {
      return res.status(500).json({
        error: invalid
          ? 'Dataset is unreadable or invalid JSON. Run `make scrape` to rebuild it.'
          : 'Dataset not found. Run `make scrape` first.'
      });
    }

    return res.json(entry.runtimeDataset);
  });

  app.get('/rss/norm-macdonald-live.xml', (_req, res) => {
    const { entry, invalid } = getDataset();
    if (!entry) {
      const msg = invalid
        ? 'Dataset is unreadable or invalid JSON. Run make scrape to rebuild it.'
        : 'Dataset not found. Run make scrape first.';
      return res.status(500).type('application/xml').send(`<error>${msg}</error>`);
    }

    return res.type('application/xml').send(entry.rssXml);
  });

  return app;
}
