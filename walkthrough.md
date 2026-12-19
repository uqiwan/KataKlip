# Security Summary

**Reviewed Files**: 42
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| CORS Wildcard Fallback | `server.ts` | 131 | Requests carrying an untrusted `Origin` header fell into an `else` branch emitting `Access-Control-Allow-Origin: *`, including on `OPTIONS` preflight requests. | Medium | Fixed | Extracted `isAllowedCorsOrigin` and `evaluateCorsRequest` to `server/securityUtils.ts`; untrusted origins never receive `Access-Control-Allow-Origin` and rejected preflight `OPTIONS` requests return HTTP `403`. |
| Vulnerable Spreadsheet Parser (`xlsx`) | `server/creatorExtractor.ts` | 638 | Direct dependency `xlsx@0.18.5` exposed high-severity prototype pollution and regular-expression denial-of-service advisories when parsing uploaded spreadsheets. | High | Fixed | Removed `xlsx` from `package.json` and replaced spreadsheet parsing with a bounded pure-TypeScript CSV parser and a `JSZip` + `cheerio` XML parser for `.xlsx` files, rejecting legacy binary `.xls` uploads cleanly. |
| Unvalidated Mutation Bodies | `server/clipcut/routes/campaigns.ts` | 995 | `PATCH /api/clipcut/campaigns/:id`, `POST /api/clipcut/campaigns/:id/reapply-settings`, and `PATCH /api/clipcut/campaigns/:id/videos/:vid` forwarded raw `req.body` objects directly to workspace writers. | Medium | Fixed | Added strict Zod schemas (`updateCampaignSchema`, `reapplySettingsSchema`, `updateVideoUnitMetaSchema`) enforced via `parseWithSchema` before locking and writing files. |
| Unvalidated Output-Dir Bodies | `server/clipcut/routes/settings.ts` | 177 | `POST /api/clipcut/settings/output-dir` and `POST /api/clipcut/settings/output-dir/open` read fields directly from `req.body` without schema parsing. | Low | Fixed | Added `outputDirBodySchema` via `parseWithSchema` before passing paths to `expandAndValidateOutputDir`. |
| Concurrent Gemini Client Race | `server/clipcut/services/gemini_client.ts` | 30 | Module-level `cachedAi` / `cachedKey` singleton could be overwritten by concurrent requests under different user keys in `AsyncLocalStorage`, and only stored the first key. | Medium | Fixed | Replaced the mutable singleton with a bounded `Map<string, GoogleGenAI>` cache (capped at 32 entries) keyed by token and stored all parsed user keys per async context. |
| HTTP Response Body Retention in SSRF Helper | `server/ssrf.ts` | 400 | Redirect hops, non-HTML responses, and non-OK responses in `followRedirectsSafely`, `fetchTikTokOembed`, and `safeFetchProductPage` discarded `Response` objects without canceling readable streams. | Low | Fixed | Added `await response.body?.cancel().catch(() => {})` on all discarded redirect, error, and non-HTML responses. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| SSRF & Internal Network Blocking | `server/ssrf.ts` | `validateSafeUrl` resolves DNS records, rejects private/loopback/CGNAT/NAT64/link-local/cloud metadata IPs, disables implicit fetch redirects (`redirect: 'manual'`), and caps response size via `readBoundedResponseText`. |
| Firestore Access Rules | `firestore.rules` | Every user/product/script/voice-over/project subcollection enforces strict ownership (`request.auth.uid == userId`), immutable ID matching, field validation, and denies wildcard fallback (`eslint firestore.rules` passes cleanly). |
| Workspace Path Confinement | `server/clipcut/utils/fs_safe.ts` | Resolves file paths against canonical workspace roots using `path.resolve`, rejecting traversal attempts and symbolic-link escapes before filesystem I/O. |
| FFmpeg & Desktop OS Commands | `server/clipcut/ffmpeg.ts` | Invokes `execFile` / `spawn` with explicit argument arrays (`shell: false`) instead of interpolated shell command strings. |
| Webhook Channel Isolation | `server/focusFlow.ts` | `normalizeWebhookChannelToken` validates per-user tokens (`>=16` chars, `^[a-zA-Z0-9_-]+$`) so inbound webhook telemetry cannot leak across users. |
| Sensitive Error Redaction | `server/securityUtils.ts` | `sanitizeServerErrorText` strips `AIzaSy...`, `ya29...`, `Bearer` tokens, and `key=`/`access_token=` query params before server responses or logs are emitted. |

---

## PoC Verification

### 1. Untrusted Origin Preflight & CORS Wildcard Bypass

#### Summary
| Field | Value |
|---|---|
| Issue Type | Permissive Cross-Origin Resource Sharing Fallback |
| Impact | Medium |
| Affected File | `server.ts:131-148`, `server/securityUtils.ts:86-134` |
| Test Scenario | `OPTIONS /api/health` and `GET /api/health` sent with untrusted header `Origin: https://evil.attacker.example` |

#### How It Was Fixed
Removed the `else { res.setHeader('Access-Control-Allow-Origin', '*'); }` fallback in `server.ts` and centralized origin evaluation in `evaluateCorsRequest` (`server/securityUtils.ts`). Only explicitly trusted origins (localhost, private LAN, Capacitor WebView schemes, Cloudflare/Cloud Run/Firebase hosts, or `APP_URL`) receive `Access-Control-Allow-Origin` and `Access-Control-Allow-Credentials: true`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request with `Origin: https://evil.attacker.example` enters the CORS middleware at `server.ts:131` | Middleware calls `evaluateCorsRequest(req.headers.origin)` |
| 2 | `isAllowedCorsOrigin` in `server/securityUtils.ts:86` parses the URL hostname `evil.attacker.example` and checks all allowlist conditions | Returns `false`; `evaluateCorsRequest` returns `{ hasOrigin: true, allowedOrigin: null, rejectedOrigin: true }` |
| 3 | Middleware at `server.ts:134` sees `cors.allowedOrigin === null` and skips setting `Access-Control-Allow-Origin`; for `OPTIONS`, `cors.rejectedOrigin` returns HTTP `403` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Disallowed origins never receive `Access-Control-Allow-Origin: *` on responses and preflight `OPTIONS` requests are explicitly rejected with `403`, verified by `server/security.test.ts` and live HTTP checks.

---

### 2. Malicious Spreadsheet Upload Against Parser Dependencies

#### Summary
| Field | Value |
|---|---|
| Issue Type | High-Severity Vulnerability in Third-Party Parser (`xlsx@0.18.5`) |
| Impact | High |
| Affected File | `server/creatorExtractor.ts:638-885`, `package.json` |
| Test Scenario | Uploading crafted `.csv`, `.xlsx`, and legacy `.xls` payloads to `extractCreatorFileSource` |

#### How It Was Fixed
Removed `xlsx@0.18.5` completely from `package.json` and replaced `extractSpreadsheetText` with a bounded pure-TypeScript CSV state-machine parser (capped at 250 rows) and an OpenXML `JSZip` + `cheerio` XML parser (no prototype property merging, bounded to 10 sheets × 250 rows × 80 columns), while rejecting binary `.xls` files with guidance to convert to `.xlsx`/`.csv`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | File buffer arrives at `extractCreatorFileSource` (`server/creatorExtractor.ts:806`) with extension `.xlsx` or `.csv` | Dispatches to pure-JS `extractSpreadsheetText` |
| 2 | `.xlsx` archives are opened by `JSZip` and parsed as strict XML DOM nodes via `cheerio.load(xml, { xmlMode: true })` using numeric array indexing into `cells[boundedCol]` | No dynamic key assignment onto prototypes and no vulnerable regex engine |
| 3 | `.xls` files hit line `739` and throw `LEGACY_XLS_BINARY`, returning a clean error result | **Handled Safely** |

#### Conclusion
**Fix Verified** - `bun audit` confirms zero remaining high or critical advisories and `server/security.test.ts` verifies accurate CSV/XLSX extraction and `.xls` rejection.

---

### 3. Arbitrary Field Injection via Unvalidated Campaign & Video Patch Payloads

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated Request Payload on State-Mutating API Routes |
| Impact | Medium |
| Affected File | `server/clipcut/routes/campaigns.ts:217-252,1030-1060,1685-1705` |
| Test Scenario | `PATCH /api/clipcut/campaigns/:id` or `PATCH /api/clipcut/campaigns/:id/videos/:vid` containing invalid enum types, out-of-range numeric values, or malformed structure |

#### How It Was Fixed
Added strict Zod schemas (`updateCampaignSchema`, `reapplySettingsSchema`, `updateVideoUnitMetaSchema`) and parsed request bodies with `parseWithSchema` before acquiring workspace locks or writing JSON metadata.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request reaches `PATCH /api/clipcut/campaigns/:id` (`campaigns.ts:1032`) or `PATCH /api/clipcut/campaigns/:id/videos/:vid` (`campaigns.ts:1692`) | Handler invokes `parseWithSchema(schema, req.body || {})` |
| 2 | Zod validates field types, string bounds, and strict enum allowlists, stripping unknown keys | Invalid fields raise `ValidationError` -> HTTP `400` before `updateCampaign` / `updateVideoUnitMeta` runs |
| 3 | Only schema-validated fields reach persistence functions | **Handled Safely** |

#### Conclusion
**Fix Verified** - TypeScript compilation and strict Zod schema parsing block malformed or unexpected fields before workspace state is modified.
