# ShareMate System Design & Architecture Specification

ShareMate is a secure, high-performance, and privacy-first file and text sharing platform. It is engineered with a **zero-knowledge architecture**, ensuring that files and text snippets are encrypted client-side in the browser before upload, and decrypted only by recipients who possess the decryption key. The decryption key is embedded in the URL hash fragment (`#key=...`) and is **never** transmitted to or stored on any server.

This document details the system design, core components, security models, data flows, and deployment blueprints of the ShareMate system.

---

## 1. Executive Summary & System Overview

ShareMate is designed to address the limitations of traditional file-sharing services, such as server-side storage risks, file size limits, bandwidth costs, and lack of DRM controls. It offers two distinct mechanisms for file transfers:

1. **Persistent Cloud Storage (Workers + D1 + R2)**:
   - Files are encrypted in the browser using AES-256-GCM.
   - Encrypted payloads are uploaded **directly** to Cloudflare R2 storage buckets using AWS Signature V4 presigned URLs.
   - Metadata is stored in a Cloudflare D1 SQL database.
   - Access is restricted via randomized PINs, QR codes, or double-provider Email OTPs (Brevo & Resend).
   - DRM protections restrict access to view-only mode, overlay dynamic watermarks, and deter screenshots.
2. **Instant Live Peer-to-Peer Sharing (WebRTC + PeerJS)**:
   - Facilitates real-time, browser-to-browser transfers without any intermediate server storage.
   - A host creates a room secured by a 6-digit WebRTC session PIN.
   - Clients connect via WebRTC data channels brokered by the public PeerJS signaling server.
   - Files are dynamically chunked (16 KB) and reassembled in browser memory.

### Key Technology Stack
- **Frontend**: React 19, Vite, Framer Motion, Tailwind CSS v4, Lucide React, JSZip, PeerJS Client.
- **Backend**: Cloudflare Workers (JavaScript, ES Modules).
- **Database**: Cloudflare D1 (Serverless SQLite).
- **Object Storage**: Cloudflare R2 (S3-compatible, multi-account cluster).
- **Email Delivery**: Brevo API (Primary SMTP) & Resend API (Fallback).
- **Bot Protection**: Cloudflare Turnstile.

---

## 2. System Architecture & Component Diagram

The following architecture diagram represents the relationship between the client, backend workers, database, email providers, and the multi-account R2 storage pool:

```mermaid
graph TD
    subgraph Client Browser
        UI[React Frontend App]
        Crypto[Web Crypto API: AES-256-GCM]
        PeerClient[PeerJS/WebRTC Engine]
    end

    subgraph Cloudflare Edge Network
        Worker[Cloudflare Worker Backend]
        D1[(Cloudflare D1 SQLite Database)]
    end

    subgraph Storage Node Pool
        R2_A[R2 Account A / Bucket 1]
        R2_B[R2 Account B / Bucket 2]
    end

    subgraph External APIs
        Brevo[Brevo Email SMTP API]
        Resend[Resend Email API]
        Turnstile[Cloudflare Turnstile Verification]
        PeerJS[PeerJS Signaling Server]
    end

    %% Client-Worker Interactions
    UI -->|1. Request Upload Slot| Worker
    Worker -->|2. Query Limits / Select Node| D1
    Worker -->|3. Generate Presigned URL & PIN| UI
    UI -->|4. Encrypt File Bytes| Crypto
    UI -->|5. Direct PUT Upload| R2_A
    UI -->|6. Confirm Upload| Worker
    Worker -->|7. Verify File Size via HEAD| R2_A
    Worker -->|8. Log Metadata & Update Quotas| D1
    Worker -->|9. Send OTP Email| Brevo
    Brevo -.->|Fallback| Resend

    %% Verification & DRM Receive
    UI -->|Validate Turnstile SiteVerify| Turnstile
    UI -->|Request Pin Resolution / OTP Validation| Worker
    Worker -->|Generate Presigned GET URL| UI
    UI -->|Direct GET Download| R2_A
    UI -->|Decrypt Bytes| Crypto

    %% Live P2P Channel
    PeerClient <-->|Signaling / Handshake| PeerJS
    PeerClientClient_A[Browser A] <-->|Direct WebRTC Data Channel| PeerClientClient_B[Browser B]
```

---

## 3. Core Component Specifications

### 3.1. Frontend Client Application
The frontend is a modern React application compiled using Vite. It maintains zero state on the server regarding file encryption keys.
- **Client-Side Encryption (`cf-api.js`)**: Uses the browser's native `window.crypto.subtle` API. It derives a 256-bit AES key from a cryptographically secure random password using PBKDF2 with 100,000 iterations and a random salt. Files are encrypted using AES-256-GCM, producing encrypted bytes, an Initialization Vector (IV), and a Salt.
- **ZIP Packaging**: If multiple files are selected, the client packages them into a single `.zip` file using `jszip` in memory before encrypting, preserving folder structure and reducing the transfer to a single atomic upload.
- **Direct-to-Storage Uploads**: Uploads are performed via `XMLHttpRequest` directly to R2 using presigned URLs. This avoids server bottlenecks, timeout limits, and memory constraints on the Worker.

### 3.2. Cloudflare Worker (Backend Server)
The backend is a serverless Cloudflare Worker acting as a distributed control plane. It processes API requests, manages database state, implements rate limiting, handles email notification fallback, and generates S3-compatible signatures.
- **S3 Signature V4 Signer (`storage.js`)**: Implements AWS Signature Version 4 signing manually using the Worker's SubtleCrypto API. This signs HTTP verbs (`PUT`, `GET`, `DELETE`, `HEAD`) for target R2 storage objects, enabling secure, time-limited direct client access without loading AWS SDK npm packages.
- **Health & Cron Cleanup**: An hourly cron job triggers a cleanup process to query expired files in D1, delete their physical counterparts from the respective R2 buckets, and set `is_deleted = 1` in the database.

### 3.3. Cloudflare D1 Database
D1 stores relational metadata. It keeps trace of active storage nodes, rate limits, audit logs, and file records.
- **Query Optimization**: Highly optimized queries utilizing SQLite indexes for fast PIN lookups, delete tokens, and rate limit bucket matches.
- **DDoS & Write Protection**: Expired-file lookups are cached in an in-memory `Set` within the Worker isolate to prevent expensive database read spikes on dead links.

### 3.4. Cloudflare R2 Storage Node Pool
ShareMate uses a **multi-account distributed storage strategy**. Rather than relying on a single bucket, the system balances load across multiple S3-compatible Cloudflare R2 buckets, which may reside on different Cloudflare accounts.
- **Soft Capacity Limits**: The control plane enforces a soft storage limit (e.g., 7.0 GB out of 9.5 GB) and daily bandwidth limit (e.g., 2.5 GB) per node.
- **Node Router**: When an upload is requested, the D1 database is queried for active storage nodes. The node with the largest remaining storage capacity that hasn't exceeded its daily bandwidth cap is selected.

---

## 4. Key Functional Workflows & Protocols

### 4.1. Zero-Knowledge File Upload Sequence

The sequence below illustrates how a file is secured and uploaded without the server ever obtaining the decryption key or plaintext bytes:

```mermaid
sequenceDiagram
    autonumber
    actor User as Uploader
    participant Browser as Client Browser
    participant Worker as CF Worker Control Plane
    participant D1 as D1 Database
    participant R2 as Selected R2 Node

    User->>Browser: Selects file & enters settings
    Browser->>Browser: Generate random 24-char decryption key (password)
    Browser->>Browser: Generate random Salt (16 bytes) and IV (12 bytes)
    Browser->>Browser: Derive AES-256-GCM key using PBKDF2
    Browser->>Browser: Read file bytes and encrypt using AES key
    Browser->>Worker: POST /api/request-upload (meta: filename, encrypted size, IV, salt, delivery mode)
    Worker->>D1: Query active nodes & select emptiest candidate
    D1-->>Worker: Return node details (bucket, credentials)
    Worker->>Worker: Generate S3 Signature V4 PUT URL for node
    Worker->>D1: INSERT file record (state: pending)
    Worker-->>Browser: Return PUT presigned URL, PIN, file ID, delete token, confirm token
    Browser->>R2: HTTP PUT encrypted bytes directly to presigned URL
    R2-->>Browser: HTTP 200 OK (Upload Successful)
    Browser->>Worker: POST /api/confirm-upload (file ID, node ID, share URL, confirm token)
    Worker->>R2: HTTP HEAD query to verify uploaded size matches metadata
    R2-->>Worker: Return Content-Length
    Worker->>D1: Update node usage statistics & confirm upload row
    Worker-->>Browser: Return Success status
    Browser->>User: Display PIN / Download Link (URL contains #key=decryptionKey)
```

### 4.2. File Download & Decryption Sequence

```mermaid
sequenceDiagram
    autonumber
    actor User as Recipient
    participant Browser as Client Browser
    participant Worker as CF Worker Control Plane
    participant D1 as D1 Database
    participant R2 as R2 Storage Node

    User->>Browser: Clicks Share Link (URL has #key=decryptionKey)
    Browser->>Browser: Extract decryptionKey from URL hash fragment
    Browser->>Worker: GET /api/resolve-pin/:pin
    Worker->>D1: Query file metadata & increment download count
    D1-->>Worker: Return metadata (node, key, IV, salt, DRM flags)
    Worker->>Worker: Generate S3 Signature V4 GET URL for node
    Worker-->>Browser: Return GET URL, original filename, IV, salt, DRM flags
    Browser->>R2: HTTP GET encrypted file bytes from presigned URL
    R2-->>Browser: Return encrypted file bytes
    Browser->>Browser: Derive decryption key using password + Salt
    Browser->>Browser: Decrypt bytes using AES-256-GCM + IV
    alt View Option is 'download'
        Browser->>User: Trigger browser save dialog
    else View Option is 'open' (DRM)
        Browser->>Browser: Create local Object URL
        Browser->>Browser: Open inline DRM viewer (watermark, context menu block)
    end
```

---

## 5. Security Architecture & Guardrails

### 5.1. Zero-Knowledge Encryption Model
The cryptographic foundation of ShareMate relies on standard client-side Web Crypto algorithms:
- **Derivation Function**: PBKDF2-HMAC-SHA256 (100,000 iterations).
- **Symmetric Cipher**: AES-GCM-256.
- **Key Location**: The key is stored in the URL hash (e.g., `https://sharemate.app/receive?pin=12345678#key=xyz`). The portion of the URL after the `#` symbol is **never** sent to the server in HTTP request headers. Thus, even if a database or server compromise occurs, the attacker cannot decrypt the files.

### 5.2. Digital Rights Management (DRM) & Anti-Screenshot Measures
When files are uploaded with the `view_option = 'open'` (view-only), the client application locks down the browser environment using a multi-layered security wrapper:
1. **Window Focus Blur Protection**: If the browser tab loses focus (e.g., when opening a screenshot tool or switching applications), the DRM viewer immediately overlays a dark backdrop and blurs the content (60px blur filter) using CSS classes triggered by window events.
2. **Input and Keyboard Blocking**: Right-click context menus are intercepted and disabled. Keyboard combinations for printing and copying (`Ctrl+P`, `Ctrl+S`, `Ctrl+C`, `Ctrl+A`) are intercepted and canceled. Pressing the `PrintScreen` key triggers a warning overlay.
3. **Dynamic Watermarking**: A repeating diagonal watermark containing the recipient's email address or a "Confidential" string is overlaid across the entire container, discouraging physical cameras or capture cards from leaking clean images.

### 5.3. Abuse Mitigation, Rate Limiting & Bot Protection
To prevent brute-forcing PINs, exhausting email quotas, or overloading the storage nodes:
- **IP Hashing**: To preserve user privacy while preventing abuse, the client's IP address is salted and hashed (using a secret `RATE_LIMIT_SALT`) before rate limit checks are recorded in the database.
- **Dual Rate Limiting**:
  - **Upload limits**: Max 2 uploads per hour, 5 uploads per day per IP hash.
  - **Email limits**: Max 1 email upload per hour, 3 per day per IP hash.
  - **PIN limits**: Max 100 PIN resolution attempts per hour per IP hash.
  - **OTP validation limits**: Max 10 OTP checks per hour per IP hash.
- **OTP Brute-Force Lockout**: Tracks failed OTP attempts against a file PIN. If a specific IP hash fails validation 5 times within 15 minutes, it is locked out from trying again for that PIN.
- **Cloudflare Turnstile Captcha**: Turnstile site verification is strictly enforced for:
  - Any email delivery request.
  - Any file upload larger than 250 MB.
  - Any request to resend an OTP code.

---

## 6. Database Schema Design (D1 SQL)

The tables below define the schema for the SQLite-backed D1 database:

### 6.1. Table: `storage_nodes`
Tracks the cluster of Cloudflare R2 accounts and their respective capacities.
```sql
CREATE TABLE storage_nodes (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  node_id              TEXT UNIQUE NOT NULL,         -- Friendly identifier
  account_id           TEXT NOT NULL,                -- Cloudflare Account ID
  access_key_id        TEXT NOT NULL,                -- S3 API Token Access Key ID
  secret_access_key    TEXT NOT NULL,                -- S3 API Token Secret Access Key
  bucket_name          TEXT NOT NULL,                -- Destination bucket
  bytes_used           INTEGER DEFAULT 0,            -- Current active storage
  bytes_limit          INTEGER DEFAULT 9500000000,   -- 9.5 GB soft limit
  is_active            INTEGER DEFAULT 1,            -- Active status flag
  daily_uploaded_bytes INTEGER DEFAULT 0,            -- Uploaded bytes today
  last_upload_date     TEXT DEFAULT '',              -- Date format: YYYY-MM-DD
  created_at           TEXT DEFAULT (datetime('now'))
);
```

### 6.2. Table: `files`
Stores the metadata for uploads. Actual file contents reside in R2 or as encrypted text in `text_content`.
```sql
CREATE TABLE files (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  file_id            TEXT UNIQUE NOT NULL,           -- UUID v4
  pin                TEXT UNIQUE NOT NULL,           -- 8-digit secure random PIN
  delete_token       TEXT UNIQUE NOT NULL,           -- Uploader's secret deletion key
  node_id            TEXT,                           -- Storage node reference (NULL for text)
  file_key           TEXT,                           -- S3 key: "uuid/filename.enc"
  upload_type        TEXT NOT NULL DEFAULT 'file',   -- 'file' or 'text'
  text_content       TEXT,                           -- Encrypted text (Base64)
  original_filename  TEXT NOT NULL DEFAULT 'file',
  file_size          INTEGER DEFAULT 0,              -- Bytes
  content_type       TEXT DEFAULT 'application/octet-stream',
  iv                 TEXT NOT NULL,                  -- Encryption Initialization Vector (Base64)
  salt               TEXT NOT NULL,                  -- Encryption Salt (Base64)
  confirm_token      TEXT,                           -- Confirm token for uploader
  confirmed_at       TEXT,                           -- Timestamp of upload verification
  expires_at         TEXT NOT NULL,                  -- Expiration ISO datetime
  max_downloads      INTEGER DEFAULT 3,
  download_count     INTEGER DEFAULT 0,
  view_option        TEXT DEFAULT 'download',        -- 'download' or 'open' (DRM view)
  block_screenshots  INTEGER DEFAULT 0,              -- 1 = Block enabled
  watermark          INTEGER DEFAULT 0,              -- 1 = Watermark overlay enabled
  delivery_mode      TEXT DEFAULT 'pin',             -- 'pin', 'qr', 'email'
  recipient_emails   TEXT,                           -- JSON array of target emails
  otp_hash           TEXT,                           -- HMAC-SHA256 hash of OTP code
  otp_length         INTEGER DEFAULT 6,
  otp_type           TEXT DEFAULT 'numeric',         -- 'numeric' or 'alphanumeric'
  otp_resend_count   INTEGER DEFAULT 0,
  last_resend_at     TEXT,
  is_deleted         INTEGER DEFAULT 0,              -- Logical deletion flag
  created_at         TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (node_id) REFERENCES storage_nodes(node_id)
);
```

### 6.3. Table: `rate_limits`
Tracks hourly request counts per hashed IP and action type.
```sql
CREATE TABLE rate_limits (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash      TEXT NOT NULL,
  action       TEXT NOT NULL,                       -- 'upload', 'resolve_pin', etc.
  hour_bucket  TEXT NOT NULL,                       -- e.g. "YYYY-MM-DDTHH" or "YYYY-MM-DD"
  count        INTEGER DEFAULT 1,
  UNIQUE(ip_hash, action, hour_bucket)
);
```

### 6.4. Table: `otp_attempts`
Prevents brute-forcing email OTPs.
```sql
CREATE TABLE otp_attempts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  pin          TEXT NOT NULL,                        -- File identifier PIN
  ip_hash      TEXT NOT NULL,
  attempts     INTEGER DEFAULT 1,
  window_start TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(pin, ip_hash)
);
```

---

## 7. WebRTC Live P2P Channel Specifications

For real-time file sharing without storage limits, ShareMate implements an instant Peer-to-Peer tunnel.

### 7.1. Signaling and Peer ID Allocation
- **Signaling Server**: A public PeerJS cloud router (`0.peerjs.com`) acts as the directory.
- **Room Creation**: The room host registers a peer connection using a generated 6-digit numeric PIN as the PeerJS ID.
- **Room Joining**: A client joins by initiating a peer connection referencing the host's 6-digit PIN.

### 7.2. Data Chunking & Reassembly
Because WebRTC data channels have strict buffer constraints (usually limited to 64 KB per message to avoid packet drops), ShareMate implements custom framing:
- **Chunk Size**: File streams are divided into 16 KB chunks (`MAX_CHUNK = 16384` bytes).
- **Flow Control**: Chunks are read sequentially using `FileReader.readAsArrayBuffer` on a sliding offset and sent across the data channel with a 15ms delay to prevent buffer overflows on mobile browsers.
- **Reassembly**: The receiver stores incoming chunks in an array indexed by chunk number. Once the total received byte count matches the metadata file size, the chunks are compiled into a single `Blob`, converted to a local Object URL, and loaded into the browser.

---

## 8. Deployment Architecture & Operations

### 8.1. Backend Cloudflare Worker Deployment
To host the backend Worker and initialize the D1 database:

1. **Authentication and Installation**:
   ```bash
   cd backend
   npm install
   npx wrangler login
   ```
2. **D1 Database Creation**:
   ```bash
   npx wrangler d1 create sharemate-db
   ```
   *Take the resulting `database_id` and update it in `backend/wrangler.toml` under the `[[d1_databases]]` section.*
3. **Database Initialization**:
   ```bash
   npm run db:init
   ```
4. **Environment Secrets Configuration**:
   ```bash
   npx wrangler secret put OTP_SECRET
   npx wrangler secret put RATE_LIMIT_SALT
   npx wrangler secret put BREVO_API_KEY
   npx wrangler secret put RESEND_API_KEY   # Optional fallback
   ```
5. **Deploy Control Plane**:
   ```bash
   npm run deploy
   ```

### 8.2. Frontend Vercel Deployment
The React frontend is optimized for deployment on Vercel.

1. **Vercel Settings**:
   - **Framework Preset**: Vite
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
2. **Environment Variables**:
   - `VITE_CF_WORKER_URL`: The URL of your deployed Cloudflare Worker (e.g., `https://sharemate-backend.your-username.workers.dev`).

---

This specification details the structural design of ShareMate. The application leverages serverless edge execution and client-side encryption to guarantee secure, cost-controlled, and private file sharing.
