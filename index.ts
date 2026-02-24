import { S3Client } from 'bun';

const endpoint = 'http://localhost:4821';
const bucket = 'mybucket';

const client = new S3Client({
  accessKeyId: 'test',
  secretAccessKey: 'test',
  endpoint,
  bucket
});

const key = 'hello.txt';
const body = 'Hello from Bun to Shoal!';

console.log(`PUT ${key} -> ${endpoint}/${bucket}/`);
await client.write(key, body);
console.log('PUT OK');

console.log(`GET ${key}`);
const result = await client.file(key).text();
console.log('GET OK:', result);

if (result === body) {
  console.log('roundtrip OK');
} else {
  console.error('MISMATCH!', { expected: body, got: result });
  process.exit(1);
}
