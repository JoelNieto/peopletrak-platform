import {
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { AppConfig } from '../config';

/**
 * Where uploaded files live (#27): Cloudflare R2 in production, SeaweedFS in
 * development, memory in the tests. Files never go to the browser straight
 * from the bucket: the API checks access and sends the bytes.
 */
export interface ObjectStorage {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** The object's bytes, or null when it does not exist. */
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
}

/** Nest token: an `ObjectStorage`, or null when no bucket is configured. */
export const OBJECT_STORAGE = Symbol('OBJECT_STORAGE');

/** The S3 calls this needs; an interface so the tests can stand in for it. */
export interface S3Sender {
  send(command: unknown): Promise<unknown>;
}

export class S3ObjectStorage implements ObjectStorage {
  constructor(
    private readonly client: S3Sender,
    private readonly bucket: string,
  ) {}

  async put(key: string, bytes: Uint8Array, contentType: string) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: bytes,
        ContentType: contentType,
      }),
    );
  }

  async get(key: string): Promise<Uint8Array | null> {
    try {
      const res = (await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      )) as { Body?: { transformToByteArray(): Promise<Uint8Array> } };
      return res.Body ? await res.Body.transformToByteArray() : null;
    } catch (err) {
      if (
        err instanceof NoSuchKey ||
        (err as { name?: string }).name === 'NoSuchKey'
      )
        return null;
      throw err;
    }
  }

  async delete(key: string) {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }
}

/** The configured storage, or null when S3_BUCKET is not set. */
export function storageFromConfig(config: AppConfig): ObjectStorage | null {
  if (!config.S3_BUCKET) return null;
  const client = new S3Client({
    region: config.S3_REGION,
    endpoint: config.S3_ENDPOINT,
    forcePathStyle: config.S3_FORCE_PATH_STYLE,
    // R2 and SeaweedFS reject the SDK's default CRC32 checksum headers on
    // some requests; send them only where S3 requires them.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: {
      accessKeyId: config.S3_ACCESS_KEY_ID ?? '',
      secretAccessKey: config.S3_SECRET_ACCESS_KEY ?? '',
    },
  });
  return new S3ObjectStorage(client, config.S3_BUCKET);
}

/** In-memory storage for the tests. */
export class MemoryObjectStorage implements ObjectStorage {
  readonly objects = new Map<
    string,
    { bytes: Uint8Array; contentType: string }
  >();

  async put(key: string, bytes: Uint8Array, contentType: string) {
    this.objects.set(key, { bytes, contentType });
  }

  async get(key: string) {
    return this.objects.get(key)?.bytes ?? null;
  }

  async delete(key: string) {
    this.objects.delete(key);
  }
}
