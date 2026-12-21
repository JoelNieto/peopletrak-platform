import {
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import type { AppConfig } from '../config';
import {
  MemoryObjectStorage,
  S3ObjectStorage,
  type S3Sender,
  storageFromConfig,
} from './object-storage';

function fakeClient(answer: (command: unknown) => unknown): {
  client: S3Sender;
  sent: unknown[];
} {
  const sent: unknown[] = [];
  return {
    sent,
    client: {
      send: async (command) => {
        sent.push(command);
        return answer(command);
      },
    },
  };
}

describe('S3ObjectStorage', () => {
  it('puts, reads and deletes objects in its bucket', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const { client, sent } = fakeClient((c) =>
      c instanceof GetObjectCommand
        ? { Body: { transformToByteArray: async () => bytes } }
        : {},
    );
    const storage = new S3ObjectStorage(client, 'peopletrak-files');

    await storage.put('org/logo.png', bytes, 'image/png');
    expect(await storage.get('org/logo.png')).toBe(bytes);
    await storage.delete('org/logo.png');

    expect(sent[0]).toBeInstanceOf(PutObjectCommand);
    expect((sent[0] as PutObjectCommand).input).toEqual({
      Bucket: 'peopletrak-files',
      Key: 'org/logo.png',
      Body: bytes,
      ContentType: 'image/png',
    });
    expect((sent[1] as GetObjectCommand).input).toEqual({
      Bucket: 'peopletrak-files',
      Key: 'org/logo.png',
    });
    expect(sent[2]).toBeInstanceOf(DeleteObjectCommand);
    expect((sent[2] as DeleteObjectCommand).input).toEqual({
      Bucket: 'peopletrak-files',
      Key: 'org/logo.png',
    });
  });

  it('reads a missing object as null, and passes other errors on', async () => {
    const missing = new S3ObjectStorage(
      fakeClient(() => {
        throw new NoSuchKey({ message: 'missing', $metadata: {} });
      }).client,
      'b',
    );
    expect(await missing.get('k')).toBeNull();

    // SeaweedFS's error may come as a plain object named NoSuchKey.
    const plain = new S3ObjectStorage(
      fakeClient(() => {
        throw Object.assign(new Error('missing'), { name: 'NoSuchKey' });
      }).client,
      'b',
    );
    expect(await plain.get('k')).toBeNull();

    const empty = new S3ObjectStorage(fakeClient(() => ({})).client, 'b');
    expect(await empty.get('k')).toBeNull();

    const down = new S3ObjectStorage(
      fakeClient(() => {
        throw new Error('ECONNREFUSED');
      }).client,
      'b',
    );
    await expect(down.get('k')).rejects.toThrow('ECONNREFUSED');
  });
});

describe('storageFromConfig', () => {
  const base = {
    S3_REGION: 'auto',
    S3_FORCE_PATH_STYLE: true,
  } as AppConfig;

  it('is null without a bucket', () => {
    expect(storageFromConfig(base)).toBeNull();
  });

  it('builds S3 storage for the configured bucket', () => {
    expect(
      storageFromConfig({
        ...base,
        S3_ENDPOINT: 'http://localhost:8334',
        S3_BUCKET: 'peopletrak-files',
        S3_ACCESS_KEY_ID: 'peopletrak',
        S3_SECRET_ACCESS_KEY: 'secret',
      }),
    ).toBeInstanceOf(S3ObjectStorage);
  });
});

describe('MemoryObjectStorage', () => {
  it('keeps objects until deleted', async () => {
    const storage = new MemoryObjectStorage();
    await storage.put('k', new Uint8Array([7]), 'image/png');
    expect(await storage.get('k')).toEqual(new Uint8Array([7]));
    await storage.delete('k');
    expect(await storage.get('k')).toBeNull();
  });
});
