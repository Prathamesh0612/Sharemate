# Related systems and scope of comparison

The comparison uses product documentation, protocol standards and published research. Each row examines one documented workflow relevant to ShareMate. The sources describe different product versions and plans. An omitted feature is unknown, not evidence of absence. No competitor performance numbers were collected.

| System and primary source | Documented workflow | What that means for ShareMate |
| --- | --- | --- |
| [Google Drive sharing controls](https://support.google.com/drive/answer/2494822?hl=en) | An owner can grant access to named people or allow anyone with a link to open a file without signing in. Eligible accounts can set access expiry. | Accountless receipt and time-limited access already exist. ShareMate's question is how a temporary transfer can work without creating a sender account or maintaining a shared drive. |
| [WeTransfer transfer expiry](https://wetransfer.com/resources/file-sharing-with-expiration) | Transfers can expire, with password protection and access options depending on the plan. | Expiring links alone do not distinguish ShareMate. The implementation lets researchers follow a reservation through allocation, removal and quota release. |
| [Send Anywhere sending modes](https://support.send-anywhere.com/hc/en-us/articles/115003736493-How-can-I-send-files) | A one-use six-digit code enables direct transfer. A temporary server upload supports later delivery to one or more people by link. | The closest workflow comparison already combines direct and delayed sharing. ShareMate's cloud PIN identifies a stored transfer, whereas a Connect room pairs live participants. The two types of code serve different purposes. |
| [Proton Drive security](https://proton.me/drive/security) | Proton describes end-to-end encrypted file sharing through links. | Encrypted links are established. ShareMate documents how selecting QR alone versus adding email changes which parties hold decryption material. No equivalence in security guarantees is asserted. |
| [LocalSend](https://localsend.org/) | Devices can exchange files on the same local network without internet access. | LocalSend is an appropriate offline LAN reference. ShareMate Connect uses signaling and may use a relay, so an offline LAN claim would require separate evidence. |
| [FilePizza project README](https://github.com/kern/filepizza/blob/main/README.md) | WebRTC moves data between browser peers without first storing the payload on an intermediary server. | Live browser transfers are established. ShareMate also offers a separately selected stored workflow for recipients who cannot join a live session. |

## Technical context

[RFC 8831](https://www.rfc-editor.org/rfc/rfc8831.html) specifies WebRTC data channels. ShareMate's [room implementation](../../frontend/src/pages/ConnectRoom.jsx) is an application of that transport. A peer connection may use TURN. “Live” describes the workflow and does not guarantee a direct network path.

Dósa and Sgall study the established first-fit rule in [First Fit bin packing: A tight analysis](https://doi.org/10.4230/LIPIcs.STACS.2013.538). ShareMate's [allocator](../../backend/src/db.js) checks nodes in priority order, with a preferred usage threshold and a fallback pass. Under the small quotas used here, it behaves like first fit. Classical bin packing minimizes the number of bins used. Our experiment fixes the number of nodes and measures accepted bytes and file counts, so published approximation bounds do not apply directly.

## Boundary of the contribution

The evidence supports a reproducible implementation study of routing, delivery-specific trust and finite-capacity placement. It does not establish that any vendor lacks multi-node placement, that ShareMate is the first hybrid system, or that it is faster, cheaper or safer than these products. Comparing those outcomes would require matching tasks, measurements and explicit permission where service testing is involved.
