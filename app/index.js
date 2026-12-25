import zlib from 'zlib';
import dayjs from 'dayjs';
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { logger } from '@jobscale/create-logger';
import { formatTimestamp } from '@jobscale/timestamp';
import { aiCalc } from './llm.js';
import { newsFetch as rssNewsFetch } from './site/rss.js';
import { newsFetch as yahooNewsFetch } from './site/yahoo.js';
import { newsFetch as nikkeiNewsFetch } from './site/nikkei.js';
import { newsFetch as asahiNewsFetch } from './site/asahi.js';

const { ENV, XDG_SESSION_DESKTOP: DESKTOP, BUCKET: Bucket } = process.env;

if (!process.env.AWS_REGION) process.env.AWS_REGION = 'ap-northeast-1';

const Key = 'history';
const defaultEndpoint = DESKTOP === 'cinnamon' ? 'http://lo-stack.x.jsx.jp:4566' : 'https://lo-stack.x.jsx.jp';
const [endpoint] = [
  undefined,
  defaultEndpoint,
  'http://lo-stack.x.jsx.jp:4566',
  'https://lo-stack.x.jsx.jp',
];
const config = {
  // logger,
  endpoint,
  forcePathStyle: true,
  credentials: {
    accessKeyId: 'test',
    secretAccessKey: 'test',
  },
};
const s3 = new S3Client({
  maxAttempts: 10,
  ...ENV === 'test' ? config : {},
});

export class App {
  rss() {
    return rssNewsFetch()
    .then(async anchorList => {
      for (const anchor of anchorList) {
        if (dayjs().minute() >= 58) break;
        const [score, title] = await this.filterItem(anchor.title, anchor.media);
        if (title) {
          const block = [`<${anchor.href}|${title}>`, '```', score, '```'].join('\n');
          return [{ text: title, block }];
        }
      }
      return [];
    });
  }

  yahoo() {
    return yahooNewsFetch()
    .then(async anchorList => {
      for (const anchor of anchorList) {
        if (dayjs().minute() >= 58) break;
        const [score, title] = await this.filterItem(anchor.title, anchor.media);
        if (title) {
          const block = [`<${anchor.href}|${title}>`, '```', score, '```'].join('\n');
          return [{ text: title, block }];
        }
      }
      return [];
    });
  }

  nikkei() {
    return nikkeiNewsFetch()
    .then(async anchorList => {
      for (const anchor of anchorList) {
        if (dayjs().minute() >= 58) break;
        const [score, title] = await this.filterItem(anchor.title, anchor.media);
        if (title) {
          const block = [`<${anchor.href}|${title}>`, '```', score, '```'].join('\n');
          return [{ text: title, block }];
        }
      }
      return [];
    });
  }

  asahi() {
    return asahiNewsFetch()
    .then(async anchorList => {
      for (const anchor of anchorList) {
        if (dayjs().minute() >= 58) break;
        const [score, title] = await this.filterItem(anchor.title, anchor.media);
        if (title) {
          const block = [`<${anchor.href}|${title}>`, '```', score, '```'].join('\n');
          return [{ text: title, block }];
        }
      }
      return [];
    });
  }

  refreshHistory() {
    this.history = undefined;
    return this.loadHistory();
  }

  async loadHistory() {
    if (this.history) return this.history;
    const { Body } = await s3.send(new GetObjectCommand({ Bucket, Key }))
    .catch(e => {
      if (e.name !== 'NoSuchKey') throw e;
      return {};
    });
    if (!Body) {
      this.history = [];
      return this.history;
    }
    const body = Buffer.from(await Body.transformToByteArray());
    this.history = JSON.parse(zlib.gunzipSync(body).toString());
    return this.history;
  }

  async filterItem(Title, media) {
    const timestamp = formatTimestamp();
    const LIMIT = formatTimestamp({ ts: dayjs().subtract(90, 'day') });
    const history = (await this.loadHistory()).filter(v => v.timestamp >= LIMIT);
    this.history = history;
    if (history.some(v => v.Title === Title)) return [];
    const ai = { headline: true };
    const titles = history.filter(v => v.newsworthiness).map(v => v.Title);
    ai.duplicate = this.hasDuplicate(Title, titles, 0.6);
    if (ai.duplicate) ai.headline = false;
    if (ai.headline) Object.assign(ai, await aiCalc(Title));
    if ((ai.score ?? 0) < 4) ai.headline = false;
    const news = {
      Title, ...ai, timestamp,
    };
    logger.info({ news });
    history.push(JSON.parse(JSON.stringify(news)));
    const detail = JSON.stringify({
      ...ai,
      duplicate: undefined,
      headline: undefined,
      media,
    }, null, 2);
    await s3.send(new PutObjectCommand({
      Bucket,
      Key,
      Body: zlib.gzipSync(JSON.stringify(history)),
      ContentType: 'application/json',
      ContentEncoding: 'gzip',
    }))
    .catch(e => {
      this.history = undefined;
      throw e;
    });

    if (!ai.headline) return [detail];
    return [detail, Title];
  }

  hasDuplicate(target, titles, threshold = 0.5) {
    for (const title of titles) {
      const isDuplicate = this.similarity(title, target) >= threshold;
      if (isDuplicate) return true;
    }
    return false;
  }

  similarity(a, b) {
    const setA = [...a];
    const setB = [...b];
    let match = 0;
    for (const ch of setA) {
      const index = setB.indexOf(ch);
      if (index !== -1) {
        match += 1;
        setB.splice(index, 1); // 一度一致した文字は使わない
      }
    }
    const maxLength = Math.max(setA.length, b.length);
    return match / maxLength; // 一致率
  }
}

export const app = new App();
export default { App, app };
