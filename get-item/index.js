import zlib from 'zlib';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';

const { BACKET: Bucket } = process.env;

const logger = console;
const Key = 'history';
const [,, endpoint] = [
  'https://lo-stack.jsx.jp',
  'https://lo-stack.x.jsx.jp',
  'http://lo-stack.x.jsx.jp:4566',
];
const client = new S3Client({
  endpoint,
  forcePathStyle: true,
  region: 'ap-northeast-1',
  credentials: {
    accessKeyId: 'test',
    secretAccessKey: 'test',
  },
});

const run = async () => {
  const getHistory = async () => {
    const { Body } = await client.send(new GetObjectCommand({ Bucket, Key }));
    const body = Buffer.from(await Body.transformToByteArray());
    return JSON.parse(zlib.gunzipSync(body).toString());
  };
  const history = await getHistory()
  .catch(e => {
    logger.warn(e.message);
    return [];
  });

  const isNumber = v => Number.parseFloat(v) === v * 1;
  const filtered = history
  .filter(entry => isNumber(entry.personal) && entry.personal === 0)
  .filter(entry =>
    isNumber(entry.impact) && entry.impact > 2 &&
    isNumber(entry.urgency) && entry.urgency > 2 &&
    isNumber(entry.certainty) && entry.certainty > 2 &&
    isNumber(entry.novelty) && entry.novelty > 2,
  );
  // .slice(-30);

  logger.info(JSON.stringify(filtered, null, 2));
};

run().catch(logger.error);
