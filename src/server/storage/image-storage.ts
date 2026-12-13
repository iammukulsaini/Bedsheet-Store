import "server-only";

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export type StorageMode = "s3" | "local";

export interface UploadImageInput {
  buffer: Buffer;
  key: string;
  mimeType: string;
}

export interface UploadedImageResult {
  key: string;
  url: string;
  provider: StorageMode;
}

export interface ImageStorageAdapter {
  readonly mode: StorageMode;
  uploadImage(input: UploadImageInput): Promise<UploadedImageResult>;
  deleteImage(key: string): Promise<void>;
}

interface S3Config {
  bucket: string;
  region: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl: string;
}

function readS3Config(): S3Config | null {
  const bucket = process.env.STORAGE_BUCKET?.trim();
  const endpoint = process.env.STORAGE_ENDPOINT?.trim();
  const accessKeyId = process.env.STORAGE_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.STORAGE_SECRET_ACCESS_KEY?.trim();
  const publicBaseUrl = process.env.STORAGE_PUBLIC_BASE_URL?.trim();
  const region = process.env.STORAGE_REGION?.trim() || "auto";

  if (!bucket || !endpoint || !accessKeyId || !secretAccessKey || !publicBaseUrl) {
    return null;
  }

  return {
    bucket,
    region,
    endpoint: endpoint.replace(/\/+$/, ""),
    accessKeyId,
    secretAccessKey,
    publicBaseUrl: publicBaseUrl.replace(/\/+$/, ""),
  };
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data).digest();
}

function encodeS3Path(key: string): string {
  return key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

/**
 * Signs an S3/R2 request using AWS Signature Version 4 so Cloudflare R2,
 * AWS S3, and S3-compatible stores work without extra SDK dependencies.
 */
function buildSignedS3Request(
  config: S3Config,
  method: "PUT" | "DELETE",
  key: string,
  payload: Buffer,
  contentType?: string
) {
  const endpointUrl = new URL(config.endpoint);
  const encodedKey = encodeS3Path(key);
  const basePath = endpointUrl.pathname.replace(/\/+$/, "");
  const canonicalUri = `${basePath}/${encodeURIComponent(config.bucket)}/${encodedKey}`;
  const targetUrl = `${endpointUrl.origin}${canonicalUri}`;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(payload);

  const headersToSign: Record<string, string> = {
    host: endpointUrl.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };

  if (contentType) {
    headersToSign["content-type"] = contentType;
  }

  const sortedHeaderKeys = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((header) => `${header}:${headersToSign[header]}\n`)
    .join("");
  const signedHeaders = sortedHeaderKeys.join(";");

  const canonicalRequest = [
    method,
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, config.region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    url: targetUrl,
    headers: {
      ...headersToSign,
      Authorization: authorization,
    },
  };
}

class S3ImageStorageAdapter implements ImageStorageAdapter {
  readonly mode = "s3" as const;

  constructor(private readonly config: S3Config) {}

  async uploadImage({ buffer, key, mimeType }: UploadImageInput): Promise<UploadedImageResult> {
    const signed = buildSignedS3Request(this.config, "PUT", key, buffer, mimeType);
    const response = await fetch(signed.url, {
      method: "PUT",
      headers: signed.headers,
      body: new Uint8Array(buffer),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Object storage upload failed (${response.status}): ${detail.slice(0, 200)}`);
    }

    return {
      key,
      url: `${this.config.publicBaseUrl}/${encodeS3Path(key)}`,
      provider: "s3",
    };
  }

  async deleteImage(key: string): Promise<void> {
    const cleanKey = key.replace(/^\/+/, "");
    const signed = buildSignedS3Request(this.config, "DELETE", cleanKey, Buffer.alloc(0));
    await fetch(signed.url, {
      method: "DELETE",
      headers: signed.headers,
    });
  }
}

export const LOCAL_UPLOADS_DIR = path.join(process.cwd(), ".local-uploads");

function resolveSafeLocalPath(key: string): string {
  const normalized = key.replace(/^\/+/, "");
  const resolved = path.resolve(LOCAL_UPLOADS_DIR, normalized);
  if (!resolved.startsWith(`${LOCAL_UPLOADS_DIR}${path.sep}`)) {
    throw new Error("Invalid local storage key.");
  }
  return resolved;
}

class LocalDevImageStorageAdapter implements ImageStorageAdapter {
  readonly mode = "local" as const;

  async uploadImage({ buffer, key }: UploadImageInput): Promise<UploadedImageResult> {
    const targetPath = resolveSafeLocalPath(key);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, buffer);

    return {
      key,
      url: `/api/uploads/${key}`,
      provider: "local",
    };
  }

  async deleteImage(key: string): Promise<void> {
    const targetPath = resolveSafeLocalPath(key);
    await fs.unlink(targetPath).catch(() => undefined);
  }
}

export function getImageStorageMode(): StorageMode {
  return readS3Config() ? "s3" : "local";
}

export function getImageStorage(): ImageStorageAdapter {
  const s3Config = readS3Config();
  if (s3Config) {
    return new S3ImageStorageAdapter(s3Config);
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Object storage is not configured for production. Set STORAGE_BUCKET, STORAGE_ENDPOINT, STORAGE_ACCESS_KEY_ID, STORAGE_SECRET_ACCESS_KEY, and STORAGE_PUBLIC_BASE_URL."
    );
  }

  return new LocalDevImageStorageAdapter();
}
