import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { XMLParser } from 'fast-xml-parser';
import { createApp } from '../../src/app.js';
import { parsePort } from '../../src/server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dataPath = path.resolve(__dirname, '..', '..', 'data', 'norm-macdonald-live.json');

function buildTestApp() {
  return createApp({
    dataPath,
    publicBaseUrl: 'http://localhost:8042'
  });
}

describe('HTTP integration', () => {
  it('health endpoint returns ok', async () => {
    const app = buildTestApp();
    const res = await request(app).get('/healthz');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('search returns one podcast match for relevant query', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .get('/search')
      .query({ mediaType: 'podcast', query: 'norm macdonald live' });

    expect(res.status).toBe(200);
    expect(res.body.matches).toHaveLength(1);
    expect(res.body.matches[0].title).toBe('Norm Macdonald Live');
    expect(res.body.matches[0].feedUrl).toBe('http://localhost:8042/rss/norm-macdonald-live.xml');
    expect(res.body.matches[0].episodes).toHaveLength(39);
  });

  it('search supports title query parameter used by some metadata clients', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .get('/search')
      .query({ mediaType: 'podcast', title: 'norm macdonald live' });

    expect(res.status).toBe(200);
    expect(res.body.matches).toHaveLength(1);
    expect(res.body.matches[0].title).toBe('Norm Macdonald Live');
  });

  it('search returns no matches for wrong media type', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .get('/search')
      .query({ mediaType: 'book', query: 'norm macdonald live' });

    expect(res.status).toBe(200);
    expect(res.body.matches).toEqual([]);
  });

  it('podcast endpoint returns full metadata payload', async () => {
    const app = buildTestApp();
    const res = await request(app).get('/podcast/norm-macdonald-live');

    expect(res.status).toBe(200);
    expect(res.body.podcast.title).toBe('Norm Macdonald Live');
    expect(res.body.episodes).toHaveLength(39);

    const last = res.body.episodes[res.body.episodes.length - 1];
    expect(last.title).toBe('Jim Carrey');
  });

  it('rss endpoint serves well-formed XML with 39 items', async () => {
    const app = buildTestApp();
    const res = await request(app).get('/rss/norm-macdonald-live.xml');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/xml');

    const parser = new XMLParser({ ignoreAttributes: false });
    const parsed = parser.parse(res.text);

    expect(parsed.rss.channel.title).toBe('Norm Macdonald Live');
    expect(parsed.rss.channel.image.url).toBe('https://upload.wikimedia.org/wikipedia/en/2/22/Norm_Macdonald_Live.jpg');
    expect(parsed.rss.channel.item).toHaveLength(39);
  });

  it('returns explicit empty matches for unrelated query', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .get('/search')
      .query({ mediaType: 'podcast', query: 'zzzzzz-not-a-real-term' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ matches: [] });
  });

  it('omits X-Powered-By header and normalizes trailing slashes on publicBaseUrl', async () => {
    const app = createApp({
      dataPath,
      publicBaseUrl: 'http://localhost:8042///'
    });
    const res = await request(app)
      .get('/search')
      .query({ mediaType: 'podcast', query: 'norm' });

    expect(res.status).toBe(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.body.matches[0].feedUrl).toBe('http://localhost:8042/rss/norm-macdonald-live.xml');
  });

  it('returns empty matches for whitespace-only or object-shaped queries', async () => {
    const app = buildTestApp();
    const blank = await request(app).get('/search?mediaType=podcast&query=%20%20');
    expect(blank.status).toBe(200);
    expect(blank.body).toEqual({ matches: [] });

    const blankAuthor = await request(app).get('/search?mediaType=podcast&author=%20%20');
    expect(blankAuthor.status).toBe(200);
    expect(blankAuthor.body).toEqual({ matches: [] });

    const nested = await request(app).get('/search?mediaType=podcast&query[a]=norm');
    expect(nested.status).toBe(200);
    expect(nested.body).toEqual({ matches: [] });

    const dup = await request(app).get('/search?mediaType=podcast&mediaType=book&query=norm&query=extra');
    expect(dup.status).toBe(200);
    expect(dup.body.matches).toHaveLength(1);
  });

  it('caches parsed dataset per file stat, refreshes on file replacement, and serves RSS 304 via stable ETag', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-norm-cache-'));
    const tempPath = path.join(dir, 'dataset.json');
    const original = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
    fs.writeFileSync(tempPath, JSON.stringify(original), 'utf8');
    const readSpy = vi.spyOn(fs, 'readFileSync');
    try {
      const app = createApp({ dataPath: tempPath, publicBaseUrl: 'http://localhost:8042' });

      const rss1 = await request(app).get('/rss/norm-macdonald-live.xml');
      expect(rss1.status).toBe(200);
      expect(rss1.headers.etag).toBeTruthy();

      const rss2 = await request(app)
        .get('/rss/norm-macdonald-live.xml')
        .set('If-None-Match', rss1.headers.etag);
      expect(rss2.status).toBe(304);

      const pod = await request(app).get('/podcast/norm-macdonald-live');
      expect(pod.status).toBe(200);
      expect(readSpy).toHaveBeenCalledTimes(1);

      const updated = {
        ...original,
        generatedAt: '2026-12-31T12:00:00.000Z',
        podcast: { ...original.podcast, title: 'Norm Macdonald Live Updated' }
      };
      fs.writeFileSync(tempPath, JSON.stringify(updated), 'utf8');
      const future = new Date(Date.now() + 2000);
      fs.utimesSync(tempPath, future, future);

      const rss3 = await request(app)
        .get('/rss/norm-macdonald-live.xml')
        .set('If-None-Match', rss1.headers.etag);
      expect(rss3.status).toBe(200);
      expect(rss3.text).toContain('<title>Norm Macdonald Live Updated</title>');
      expect(readSpy).toHaveBeenCalledTimes(2);
    } finally {
      readSpy.mockRestore();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('falls back to title when query is whitespace-only', async () => {
    const app = buildTestApp();
    const res = await request(app).get('/search?mediaType=podcast&query=%20%20&title=norm');
    expect(res.status).toBe(200);
    expect(res.body.matches).toHaveLength(1);
    expect(res.body.matches[0].title).toBe('Norm Macdonald Live');
  });

  it('validates PORT strictly in parsePort', () => {
    expect(parsePort(undefined)).toBe(8042);
    expect(parsePort('')).toBe(8042);
    expect(parsePort('8042')).toBe(8042);
    expect(() => parsePort('0')).toThrow(RangeError);
    expect(() => parsePort('65536')).toThrow(RangeError);
    expect(() => parsePort('abc')).toThrow(RangeError);
    expect(() => parsePort('-5')).toThrow(RangeError);
  });
});

describe('HTTP integration with corrupt dataset', () => {
  it('returns clean 500 JSON and XML responses when dataset JSON is malformed', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-norm-corrupt-'));
    const badPath = path.join(dir, 'corrupt.json');
    fs.writeFileSync(badPath, '{not-valid-json', 'utf8');
    try {
      const app = createApp({ dataPath: badPath, publicBaseUrl: 'http://localhost:8042' });
      const s = await request(app).get('/search').query({ query: 'norm' });
      expect(s.status).toBe(500);
      expect(s.body.error).toContain('invalid JSON');

      const p = await request(app).get('/podcast/norm-macdonald-live');
      expect(p.status).toBe(500);
      expect(p.body.error).toContain('invalid JSON');

      const r = await request(app).get('/rss/norm-macdonald-live.xml');
      expect(r.status).toBe(500);
      expect(r.headers['content-type']).toContain('application/xml');
      expect(r.text).toContain('<error>');
      expect(r.text).toContain('invalid JSON');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  it('returns clean 500 JSON and XML responses when dataset JSON has invalid shape', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-norm-shape-'));
    try {
      for (const payload of ['null', '{}', '{"podcast":null,"episodes":[]}', '{"podcast":{"tags":[],"genres":[]},"episodes":"bad"}']) {
        const badPath = path.join(dir, 'shape.json');
        fs.writeFileSync(badPath, payload, 'utf8');
        const app = createApp({ dataPath: badPath, publicBaseUrl: 'http://localhost:8042' });

        const s = await request(app).get('/search').query({ query: 'norm' });
        expect(s.status).toBe(500);
        expect(s.body.error).toContain('invalid JSON');

        const p = await request(app).get('/podcast/norm-macdonald-live');
        expect(p.status).toBe(500);
        expect(p.body.error).toContain('invalid JSON');

        const r = await request(app).get('/rss/norm-macdonald-live.xml');
        expect(r.status).toBe(500);
        expect(r.headers['content-type']).toContain('application/xml');
        expect(r.text).toContain('invalid JSON');
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('HTTP integration without dataset', () => {
  function buildMissingDatasetApp() {
    return createApp({
      dataPath: '/tmp/definitely-missing-abs-norm.json',
      publicBaseUrl: 'http://localhost:8042'
    });
  }

  it('search returns 500 when dataset is missing', async () => {
    const app = buildMissingDatasetApp();
    const res = await request(app).get('/search').query({ mediaType: 'podcast', query: 'norm' });

    expect(res.status).toBe(500);
    expect(res.body.error).toContain('Dataset not found');
  });

  it('podcast endpoint returns 500 when dataset is missing', async () => {
    const app = buildMissingDatasetApp();
    const res = await request(app).get('/podcast/norm-macdonald-live');

    expect(res.status).toBe(500);
    expect(res.body.error).toContain('Dataset not found');
  });

  it('rss endpoint returns 500 when dataset is missing', async () => {
    const app = buildMissingDatasetApp();
    const res = await request(app).get('/rss/norm-macdonald-live.xml');

    expect(res.status).toBe(500);
    expect(res.text).toContain('Dataset not found');
  });
});
