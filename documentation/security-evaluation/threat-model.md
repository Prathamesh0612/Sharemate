# Cloud transfer trust boundaries

## What needs protection

Protect plaintext, decryption material, recipients, OTPs, confirmation and deletion tokens. Treat complete links, QR images and presigned URLs as sensitive. The Worker still receives transfer metadata including filenames, sizes and expiry. This review excludes live WebRTC rooms, administrator access, and device security.

## Delivery modes

| Mode | Key handling | Trust assumption |
| --- | --- | --- |
| New QR-only files and text | The browser generates 32 random bytes separately from the numeric lookup. The URL fragment carries the secret. The Worker receives the lookup, salt, IV, encrypted content or storage metadata. | The recipient needs the entire link. Storage and database records alone lack the random secret. |
| PIN or old numeric QR | The numeric PIN is also the key derivation input. | The service knows the PIN. This mode requires a trusted service. |
| Email and mixed delivery | The service receives the PIN and the full link to deliver or reissue email. | The service and email channel must be trusted. A QR generated alongside email does not get the QR-only guarantee. |

New QR links retain the existing key derivation and encrypted file format. Web Crypto generates a fresh salt and IV. The client derives a non-exportable AES-256-GCM key using PBKDF2-SHA256 with 100,000 iterations. The QR-only derivation input includes a version, the plaintext byte count or text marker, and the random secret. The receiver checks the expected plaintext length before returning a file. The existing SMC1 format uses 16 MiB chunks with a separate authentication tag per chunk. When supplied, the server's encrypted byte count is also checked. This does not independently authenticate server metadata.

## Residual risks

- A complete QR link is a bearer secret. Copies in browser history, clipboard, screenshots or shared chat may expose it. Losing the secret means the numeric lookup cannot recover the transfer.
- Browser scripts and the delivered frontend are trusted. A compromised client or code delivery channel is outside this guarantee. A fragment alone does not protect against scripts reading the page. Do not log full URLs or pass them to analytics.
- The server still controls availability, lookup and access policy. Expiry cannot recall downloaded plaintext. The browser device identifier is a convenience control, not verified identity.
- Existing numeric and email transfers have not been re-encrypted. Stronger private email recovery requires a separate recipient key-delivery design and migration plan.
- This is functional security testing, not an independent audit or a proof of zero knowledge. No claim is made about end-to-end protection across every mode.
