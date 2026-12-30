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

function safeLoadDataset(dataPath) {
  if (!fs.existsSync(dataPath)) {
    return { dataset: null, invalid: false };
  }
  try {
    const dataset = loadDatasetFromPath(dataPath);
    if (!isValidDataset(dataset)) {
      return { dataset: null, invalid: true };
    }
    return { dataset, invalid: false };
  } catch {
    return { dataset: null, invalid: true };
  }
}

export function createApp({ dataPath, publicBaseUrl }) {
  const app = express();
  app.disable('x-powered-by');

  app.get('/healthz', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/search', (req, res) => {
    const { dataset, invalid } = safeLoadDataset(dataPath);
    if (!dataset) {
      return res.status(500).json({
        error: invalid
          ? 'Dataset is unreadable or invalid JSON. Run `make scrape` to rebuild it.'
          : 'Dataset not found. Run `make scrape` first.'
      });
    }
    const runtimeDataset = withRuntimeFeedUrl(dataset, publicBaseUrl);

    const mediaType = normalize(queryParam(req.query.mediaType));
    if (mediaType && mediaType !== 'podcast') {
      return res.json({ matches: [] });
    }

    const query = queryParam(req.query.query).trim() || queryParam(req.query.title).trim();
    const author = queryParam(req.query.author).trim();

    const haystack = [
      runtimeDataset.podcast.title,
      runtimeDataset.podcast.subtitle,
      runtimeDataset.podcast.author,
      ...runtimeDataset.podcast.tags,
      ...runtimeDataset.podcast.genres,
      ...runtimeDataset.episodes.map((episode) => episode.title)
    ];

    const titleScore = query ? matchScore(query, haystack) : 0;
    const authorScore = author ? matchScore(author, [runtimeDataset.podcast.author]) : 0;
    const score = Math.max(titleScore, authorScore);
    if (score <= 0) {
      return res.json({ matches: [] });
    }

    return res.json({ matches: [toAbsMatch(runtimeDataset)] });
  });

  app.get('/podcast/norm-macdonald-live', (_req, res) => {
    const { dataset, invalid } = safeLoadDataset(dataPath);
    if (!dataset) {
      return res.status(500).json({
        error: invalid
          ? 'Dataset is unreadable or invalid JSON. Run `make scrape` to rebuild it.'
          : 'Dataset not found. Run `make scrape` first.'
      });
    }

    return res.json(withRuntimeFeedUrl(dataset, publicBaseUrl));
  });

  app.get('/rss/norm-macdonald-live.xml', (_req, res) => {
    const { dataset, invalid } = safeLoadDataset(dataPath);
    if (!dataset) {
      const msg = invalid
        ? 'Dataset is unreadable or invalid JSON. Run make scrape to rebuild it.'
        : 'Dataset not found. Run make scrape first.';
      return res.status(500).type('application/xml').send(`<error>${msg}</error>`);
    }

    const runtimeDataset = withRuntimeFeedUrl(dataset, publicBaseUrl);
    return res.type('application/xml').send(buildRss(runtimeDataset));
  });

  return app;
}
