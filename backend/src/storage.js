/**
 * storage.js — S3-Compatible Presigned URL Generator for Cloudflare R2
 * 
 * Cloudflare R2 is 100% compatible with the AWS S3 API.
 * We use the AWS Signature Version 4 signing algorithm to create
 * "presigned URLs" that allow the user's browser to upload/download
 * directly to R2 WITHOUT going through our Worker.
 * 
 * This means:
 *   - NO file bytes pass through our server
 *   - NO Vercel 4.5MB limit
 *   - NO Render timeout
 *   - The Worker only generates a signed URL (~1KB of text)
 */

export const mockStorageStore = new Map();

/**
 * Generates a Presigned PUT URL that lets a browser upload a file directly to R2.
 * 
 * @param {object} node - The storage node record from D1 (contains credentials)
 * @param {string} fileKey - The object key to store the file under (e.g. "uuid/filename.enc")
 * @param {string} contentType - MIME type of the file
 * @param {number} fileSizeBytes - Exact size of the file to enforce
 * @param {number} expiresInSeconds - How long this URL is valid (default: 3600 = 1 hour)
 * @returns {string} - The presigned PUT URL
 */
export async function getPresignedUploadUrl(node, fileKey, contentType = 'application/octet-stream', fileSizeBytes, expiresInSeconds = 3600) {
  if (node.account_id === 'local_account_id') {
    return `/api/mock-storage/${fileKey}`;
  }
  const endpoint = `https://${node.account_id}.r2.cloudflarestorage.com`;
  const url = `${endpoint}/${node.bucket_name}/${fileKey}`;

  const extraHeaders = { 'Content-Type': contentType };
  if (fileSizeBytes !== undefined) {
    extraHeaders['Content-Length'] = String(fileSizeBytes);
  }

  return await signS3Url({
    method: 'PUT',
    url,
    accessKeyId: node.access_key_id,
    secretAccessKey: node.secret_access_key,
    region: 'auto',
    service: 's3',
    contentType,
    expiresInSeconds,
    extraHeaders,
  });
}

/**
 * Generates a Presigned GET URL that lets a browser download a file directly from R2.
 * Works even if the node is now "full" — downloading doesn't add to storage!
 * 
 * @param {object} node - The storage node record from D1
 * @param {string} fileKey - The object key in R2
 * @param {string} originalFilename - The filename to suggest to the browser on download
 * @param {number} expiresInSeconds - How long this URL is valid (default: 300 = 5 minutes)
 * @returns {string} - The presigned GET URL
 */
export async function getPresignedDownloadUrl(node, fileKey, originalFilename, expiresInSeconds = 300) {
  if (node.account_id === 'local_account_id') {
    return `/api/mock-storage/${fileKey}`;
  }
  const endpoint = `https://${node.account_id}.r2.cloudflarestorage.com`;
  const url = `${endpoint}/${node.bucket_name}/${fileKey}`;

  // Sanitize CR/LF and escape quotes defensively
  const safeFilename = originalFilename.replace(/[\r\n]/g, '').replace(/"/g, '\\"');
  const encodedFilename = encodeURIComponent(safeFilename).replace(/'/g, '%27');

  return await signS3Url({
    method: 'GET',
    url,
    accessKeyId: node.access_key_id,
    secretAccessKey: node.secret_access_key,
    region: 'auto',
    service: 's3',
    expiresInSeconds,
    // Force the browser to download the file with the correct filename using RFC 5987
    queryParams: {
      'response-content-disposition': `attachment; filename="${safeFilename}"; filename*=UTF-8''${encodedFilename}`,
    },
  });
}

/**
 * Performs a signed HEAD request to Cloudflare R2 to check the actual size of the uploaded object.
 * Bypasses downloading any bytes. Highly efficient (Class B operation).
 * 
 * @param {object} node - Storage node credentials
 * @param {string} fileKey - Object path key in bucket
 * @returns {Promise<{ contentLength: number }>}
 */
export async function getR2ObjectMetadata(node, fileKey) {
  if (node.account_id === 'local_account_id') {
    const size = mockStorageStore.get(fileKey)?.byteLength || 0;
    return { contentLength: size };
  }
  const endpoint = `https://${node.account_id}.r2.cloudflarestorage.com`;
  const url = `${endpoint}/${node.bucket_name}/${fileKey}`;

  const signedUrl = await signS3Url({
    method: 'HEAD',
    url,
    accessKeyId: node.access_key_id,
    secretAccessKey: node.secret_access_key,
    region: 'auto',
    service: 's3',
    expiresInSeconds: 300,
  });

  const response = await fetch(signedUrl, { method: 'HEAD' });
  if (!response.ok) {
    throw new Error(`R2 HEAD request failed: status ${response.status}`);
  }

  const contentLength = response.headers.get('Content-Length');
  return {
    contentLength: contentLength ? parseInt(contentLength, 10) : 0,
  };
}

export async function getPresignedDeleteUrl(node, fileKey, expiresInSeconds = 300) {
  if (node.account_id === 'local_account_id') {
    return `/api/mock-storage/${fileKey}`;
  }
  const endpoint = `https://${node.account_id}.r2.cloudflarestorage.com`;
  const url = `${endpoint}/${node.bucket_name}/${fileKey}`;

  return await signS3Url({
    method: 'DELETE',
    url,
    accessKeyId: node.access_key_id,
    secretAccessKey: node.secret_access_key,
    region: 'auto',
    service: 's3',
    expiresInSeconds,
  });
}

function strictUriEncode(str) {
  return encodeURIComponent(str)
    .replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

/**
 * Core AWS Signature Version 4 Presigned URL generator.
 * Works in Cloudflare Workers using the SubtleCrypto Web Crypto API.
 * 
 * @param {object} params
 * @returns {string} - The complete presigned URL
 */
async function signS3Url({
  method,
  url,
  accessKeyId,
  secretAccessKey,
  region,
  service,
  contentType,
  expiresInSeconds,
  extraHeaders = {},
  queryParams = {},
}) {
  const parsedUrl = new URL(url);
  const host = parsedUrl.host;
  const path = parsedUrl.pathname;

  // AWS Signature V4 date/time
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:\-]|\.\d{3}/g, '').slice(0, 15) + 'Z';
  const dateStamp = amzDate.slice(0, 8); // YYYYMMDD

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const credential = `${accessKeyId}/${credentialScope}`;

  // Build canonical query string
  const canonicalQueryParams = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': credential,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresInSeconds),
    'X-Amz-SignedHeaders': 'host',
    ...queryParams,
  };

  // Sort query params alphabetically (required by AWS)
  const sortedParams = Object.keys(canonicalQueryParams).sort().reduce((acc, key) => {
    acc[key] = canonicalQueryParams[key];
    return acc;
  }, {});

  const canonicalQueryString = Object.entries(sortedParams)
    .map(([k, v]) => `${strictUriEncode(k)}=${strictUriEncode(v)}`)
    .join('&');

  // Canonical headers (only 'host' is signed for presigned URLs)
  const canonicalHeaders = `host:${host}\n`;
  const signedHeaders = 'host';

  // Canonical request
  const canonicalRequest = [
    method,
    path,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD', // Presigned URLs use UNSIGNED-PAYLOAD
  ].join('\n');

  // String to sign
  const canonicalRequestHash = await sha256(canonicalRequest);
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    canonicalRequestHash,
  ].join('\n');

  // Signing key
  const signingKey = await getSigningKey(secretAccessKey, dateStamp, region, service);

  // Signature
  const signature = await hmacHex(signingKey, stringToSign);

  // Final URL
  const signedUrl = `${parsedUrl.origin}${path}?${canonicalQueryString}&X-Amz-Signature=${signature}`;

  return signedUrl;
}

// ============================================================
// Crypto helpers (using Web Crypto API built into Workers)
// ============================================================

async function sha256(message) {
  const encoder = new TextEncoder();
  const data = encoder.encode(message);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return bufToHex(hashBuffer);
}

async function hmac(key, message) {
  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    typeof key === 'string' ? encoder.encode(key) : key,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(message));
  return new Uint8Array(signature);
}

async function hmacHex(key, message) {
  const sig = await hmac(key, message);
  return bufToHex(sig);
}

async function getSigningKey(secretKey, dateStamp, region, service) {
  const kDate = await hmac('AWS4' + secretKey, dateStamp);
  const kRegion = await hmac(kDate, region);
  const kService = await hmac(kRegion, service);
  const kSigning = await hmac(kService, 'aws4_request');
  return kSigning;
}

function bufToHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}
