# CoursePack

Create an indexed offline ZIP from an edX, Coursera or Udemy course you are enrolled in, or a supported video URL. The CLI works on its own. The PWA, versioned API and MCP server queue the same work for a personal worker. Target hostname is `coursepack.pit.world`.

## Run the DelftX download on Ubuntu

Use Node 24, Python 3.10 or newer with venv, and FFmpeg. If Ubuntu is missing the system packages, install them with `sudo apt install python3-venv ffmpeg`. Sign in to the course using the browser profile you will select. From this directory:

```sh
./scripts/install-worker.sh
./coursepack fetch \
  'https://learning.edx.org/course/course-v1:DelftX+MoDS1x+3T2026/home' \
  --browser "chromium:$HOME/snap/chromium/common/chromium/Default" \
  -o "$HOME/Downloads/DelftX-MoDS1x.zip"
```

For Firefox, use `--browser firefox`. Use `--username YOUR_EDX_USERNAME` if edX cannot identify the signed-in user automatically. A local Netscape-format edX cookie file is an alternative (`--cookies "$HOME/edx-cookies.txt"`). Protect it with mode 0600 and remove it when you are done. Never send cookies or your browser profile to the service. The installer installs current yt-dlp into its own virtual environment. Re-run it to pick up extractor fixes.

The edX adapter encodes the full course key, requests the learner-specific blocks tree, walks the units in course order, and reads their student-view download anchors and course-outline handouts. It fetches those resources directly over HTTPS. Generic video URLs go to yt-dlp, which can use FFmpeg for supported media. EdX browser cookies are scoped to edX hosts. They are never passed to the generic video extractor. Coursera and Udemy are covered in their own section below. Do not prefix URL values with a shell prompt or another command.

Extract the ZIP and open `index.html`. The archive includes the files and a `manifest.json` with unit names, sizes and skipped reasons. Partial success produces a ZIP. Zero successful files or expired access with no downloads produces an error. Existing ZIPs are preserved. The default input budget is 12 GiB per archive, configurable with `--max-gib N`. Reserve disk space for the in-progress ZIP and its largest resource. Archives and browser downloads can also be limited by available RAM and c0mpute storage quotas.

If your particular course renders its download controls only after JavaScript runs, copy the actual download links from that learner view to a private three-column TSV, with literal tabs between kind, title and URL. Kinds are `video`, `transcript` and `handout`. Add `--links-file "$HOME/course-links.tsv"` to use that list. The URL argument still identifies the course. The tool does not try to reconstruct stream-only, DRM, graded, locked, interactive or unavailable content. Handouts must be linked in a supported format. Use material you have permission to download and keep. [edX offline guidance](https://support.edx.org/hc/en-us/articles/206503508-Can-I-download-my-course-or-textbook).

## Coursera and Udemy

Sign in to the site in the browser profile you select, then pass the course URL. Any page inside the course works: it is reduced to `https://www.coursera.org/learn/COURSE` or `https://www.udemy.com/course/COURSE/`.

```sh
./coursepack fetch 'https://www.coursera.org/learn/COURSE' --browser firefox -o "$HOME/Downloads/course.zip"
./coursepack fetch 'https://www.udemy.com/course/COURSE/' --cookies "$HOME/udemy-cookies.txt" -o "$HOME/Downloads/course.zip"
```

These two sites go through yt-dlp's own Coursera and Udemy extractors, run inside the engine with a cookie jar that holds only that site's cookies. The jar is written to a private temporary directory and removed with it. Lectures are saved in course order with English subtitles where the site offers them. The archive holds lecture video and subtitles only: readings, quizzes, PDFs and other attachments are not collected for these sites.

DRM-protected lectures are not downloaded and no attempt is made to decrypt them. Most paid Udemy courses are DRM-protected, so expect those lectures in the loss report as `DRM-protected lecture, not downloaded`. Lectures the account cannot open are listed as `Not available to this account`. Udemy sits behind browser checks: the installer adds yt-dlp's `curl-cffi` extra for that, and a run can still be refused. Both sites change often, so re-run `./scripts/install-worker.sh` to pick up extractor fixes. Use these with courses you are enrolled in and may keep a personal copy of under the site's terms.

## Where the parts run

| Component | Runtime and responsibilities |
| --- | --- |
| Hosted PWA, Hono API and remote MCP | Node 24 on c0mpute Apps. Three stateless replicas. The small installable PWA caches only its shell. |
| Job database | c0mpute Postgres through its authenticated `POST /v1/sql` endpoint. Schema creation is automatic. Stores canonical source URL, status, counts, lease, result reference and optional encrypted download link. |
| Personal worker | Your machine with course access, Python, yt-dlp, FFmpeg and c0mpute CLI. Pulls jobs outbound, renews leases, keeps the local ZIP and publishes its encrypted copy using `c0mpute storage put`. |
| Archive bytes | Local disk and, for queued jobs or `fetch --store`, the owner's c0mpute private storage. The hosting gateway never relays a multi-gigabyte plaintext ZIP. |
| CLI and stdio MCP | TypeScript, Node and Commander. CLI can download immediately or operate the hosted queue. MCP tools share the API's canonicalization and job semantics. |

This release is one personal workspace per deployment. The workspace key controls both job and worker operations. Keep it private. A public PWA URL does not grant access to the queue. Installations for unrelated learners need separate deployments or a future account and worker-isolation layer.

## Deploy on c0mpute.com

Use the c0mpute owner machine with Docker, Node 24, an unlocked account identity and access to the pit.world DNS zone. The database and app consume c0mpute resources. The manifest declares the custom hostname. It does not change DNS on its own.

1. Generate a workspace key with `./coursepack keygen` and keep it in your secret manager. Export it as `COURSEPACK_KEY` on the deployment host and the worker.
2. On first deployment, run `./scripts/deploy.sh --create-db` from this directory. This creates `coursepack-db`, reads the private DB URL and write token, sets the app secrets, and deploys the signed image with `c0mpute apps deploy . --key account`. On an existing installation run `./scripts/deploy.sh` to reuse the database.
3. Point `coursepack.pit.world` A/AAAA at your TLS-enabled c0mpute gateway. Set `_c0mpute-app.coursepack.pit.world` TXT to `app=<app_id>` using the actual deployed app ID. Configure TLS on that gateway for this hostname.
4. Run `./scripts/verify-host.sh` to check HTTPS, an authenticated database read and remote MCP discovery. The parent pit.world deployment does not provision this app.
5. On the learner's machine, run the worker below. Browser-created archives remain queued until a worker is running.

```sh
# COURSEPACK_KEY is supplied locally from your secret manager.
export COURSEPACK_URL='https://coursepack.pit.world'
./coursepack worker --browser "chromium:$HOME/snap/chromium/common/chromium/Default"
```

Use `--once` to process at most one job. ZIPs stay under `$HOME/Downloads/coursepack` or the directory set by `--dir`. The worker's c0mpute storage identity must be initialized and available to that user. For unattended workers use the c0mpute CLI's supported identity unlock procedure. Do not put the worker's private identity on the web host. If uploading fails after a ZIP was created, it stays locally and `./coursepack save /path/to/archive.zip` can retry the upload.

**Browser retrieval.** Generate a second independent key with `./coursepack keygen` and set it as `COURSEPACK_DOWNLOAD_SECRET` on the worker only. For new jobs the worker requests a private object link and encrypts it with AES-256-GCM and the job ID as associated data. Enter that second key under **Unlock browser downloads** to open the private gateway download from the PWA. The app receives only the encrypted link. Without this feature, retrieve a finished archive using its private reference and your existing c0mpute identity:

```sh
./coursepack restore 'c0p1:YOUR_OBJECT_ID' -o "$HOME/Downloads/course.zip"
```

The PWA and browser decryption require HTTPS or localhost. The CLI can target an HTTPS gateway prefix such as `https://gateway.c0mpute.com/a/APP_ID` via `COURSEPACK_URL`. For PWA use at a different origin set `COURSEPACK_ORIGIN` in the app manifest to that origin. Access the gateway prefix with its trailing slash.

## API and MCP

All API calls and remote MCP requests need `Authorization: Bearer <COURSEPACK_KEY>`. Only static assets and `GET /healthz` are public. Do not put keys in query strings. Jobs accept edX course homes, Coursera and Udemy course URLs, individual YouTube videos, and Vimeo videos. For another trusted yt-dlp-supported site use `./coursepack fetch 'https://…' -o video.zip` locally.

| Method | Path | Result |
| --- | --- | --- |
| POST | /api/v1/jobs | Accepts JSON with a URL and returns the queued job with its ID |
| GET | /api/v1/jobs | Latest 50 jobs in this workspace |
| GET | /api/v1/jobs/{id} | Status, file and skip counts, and private result reference when complete |
| POST | /api/v1/worker/claim | Atomically claims the oldest available job |
| POST | /api/v1/worker/{id}/heartbeat | Renews a running job's lease |
| POST | /api/v1/worker/{id}/finish | Completes the current lease with a result or generic failure |
| POST | /mcp | Stateless JSON-response MCP over HTTP |

```sh
curl -fsS "$COURSEPACK_URL/api/v1/jobs" \
  -H "Authorization: Bearer $COURSEPACK_KEY" -H 'Content-Type: application/json' \
  -d '{"url":"https://learning.edx.org/course/course-v1:DelftX+MoDS1x+3T2026/home"}'
```

Local MCP clients can launch `/absolute/path/to/coursepack/coursepack mcp` with `COURSEPACK_URL` and `COURSEPACK_KEY` supplied in their environment. Remote clients can use `https://coursepack.pit.world/mcp` with the bearer header after deployment. Tools are `inspect_source`, `create_archive`, `archive_status` and `list_archives`. Creation returns a job ID immediately. Status polling continues independently of the client session.

## Verification and limits

Run `npm ci && npm test`. Local unit tests use simulated learner responses and small file fixtures. CI adds a real FFmpeg/yt-dlp test and runs migration, claim and lease tests against disposable PostgreSQL 17. Live edX behavior depends on enrollment and the course authors' download settings. The ZIP includes a loss report so an incomplete archive is visible. Only content returned to the learner can appear in that report.

The local downloader keeps partial results within one run. It does not resume individual files across process restarts. The queue reclaims a lost lease up to two times after the original attempt. A crash between storing the private object and finishing the job can leave an extra encrypted copy or local ZIP. The owner controls deletion in private storage and on disk. Use separate download and workspace keys.

[Profullstack stack](https://profullstack.com/stack) · [c0mpute Apps](https://github.com/profullstack/c0mpute/blob/master/docs/apps.md) · [c0mpute Postgres](https://github.com/profullstack/c0mpute/blob/master/docs/postgres.md) · [Private storage](https://github.com/profullstack/c0mpute/blob/master/docs/private-storage.md) · [Open edX LMS APIs](https://docs.openedx.org/projects/edx-platform/en/latest/references/lms_apis.html)
