# Score video → PDF songbook

Paste a YouTube link to a piano or guitar tutorial that shows sheet music or tabs, mark
the score area, and get a printable A4 PDF with every line of the score exactly once.
Songs are kept in a local songbook that can be exported as one PDF with a cover and a
clickable table of contents.

## Layout

```
backend/    Python 3.12 + FastAPI: video download (yt-dlp), extraction pipeline, PDF, SQLite
frontend/   Next.js 16 + React 19 + TypeScript + Tailwind 4 + shadcn/ui (Base UI)
docker-compose.yml
```

The browser only talks to the frontend. `frontend/src/app/api/[...path]/route.ts` proxies
`/api/*` to the backend (`BACKEND_URL`, read at runtime), so only port 3000 is exposed.

## Run it

**Docker (recommended)** — needs only Docker (Desktop on Windows/macOS, Engine on Linux).
Images build for amd64 and arm64 (Apple Silicon, ARM servers).

```bash
cp .env.example .env                # local only: publishes the app on a host port
docker compose up -d --build        # first build: a few minutes (downloads homr's models)
```

Open <http://localhost:3000> (change `SCORECAP_PORT` in `.env` for another port).

| What | Where |
|---|---|
| Songbook DB, PDFs, line images, recognised scores | named volume `scorecap-data` (mounted at `/data`) |
| Settings | `backend/config.toml`, built into the image — edit, then `docker compose up -d --build` |
| Logs | `docker compose logs -f backend` / `frontend` |

- Only the frontend is published; it proxies `/api/*` to the backend over the compose network.
- Both containers run as non-root users and have healthchecks; the frontend starts once the
  backend is healthy.
- Note recognition (homr) uses ~1–2 GB RAM per song while it runs; give Docker at least 4 GB.
- **Import songs from local development** (`backend/data`) into the volume:
  `scripts/import-data.sh` (or pass another data folder as argument).
- **Backup**: `docker compose exec backend tar czf - -C /data . > scorecap-data.tgz`
- `docker-compose.yml` is the production stack and publishes no host port; `docker-compose.local.yml`
  adds the local port and is only used when `.env` (from `.env.example`) lists it in `COMPOSE_FILE`.
- **Update yt-dlp** when YouTube downloads start failing: bump it in `backend/requirements.txt`,
  regenerate `backend/requirements.lock` with
  `uv pip compile backend/requirements.txt --universal --python-version 3.12 -o backend/requirements.lock`,
  then `docker compose up -d --build`.

**Dokploy**

1. *Create Service → Compose*, provider GitHub (or Git) → this repository, branch `main`,
   compose path `./docker-compose.yml`. Leave the type as *Docker Compose*.
2. *Domains* tab → add your domain on service **`frontend`**, port **`3000`** (enable HTTPS /
   Let's Encrypt there). Dokploy injects the Traefik labels and the `dokploy-network` itself.
   Don't add a domain to `backend`: it is only reachable from the frontend.
3. *Deploy*. The first build takes a few minutes (it downloads homr's ~160 MB models); give the
   server ≥ 4 GB RAM, since note recognition uses 1–2 GB while it runs.
4. Songs live in the named volume `scorecap-data`, which survives redeploys; back it up with
   Dokploy's *Volume Backups*. Domain changes on Compose services need a redeploy.

Notes: the stack never publishes a host port (port 3000 on the host is Dokploy's own
dashboard), and it has no `container_name`, which Dokploy's logs and metrics rely on. To change
settings, edit `backend/config.toml` and push (AutoDeploy) or redeploy.

**Locally for development** (Python 3.11+, Node 20.9+; ffmpeg and [deno](https://deno.com)
recommended for yt-dlp)

```bash
cd backend && python -m venv .venv && .venv/Scripts/pip install -r requirements-dev.txt
.venv/Scripts/python -m uvicorn app.main:app --port 8000      # terminal 1
cd frontend && npm install && npm run dev                     # terminal 2 → http://localhost:3000
```

(On macOS/Linux use `.venv/bin/` instead of `.venv/Scripts/`.)

YouTube changes often: if downloads start failing, update yt-dlp first
(`pip install -U "yt-dlp[default]"` or rebuild the backend image).

## Using it

- **Songbooks**: the Piano / Guitar switch in the header picks the songbook you are looking at
  (remembered per browser). Each song belongs to one songbook; stats, search, sorting and
  the songbook export apply to the current one.
- **New song**
  1. Paste a URL or drop a video file.
  2. The score area is auto-detected (white paper region containing staff lines). Drag outside
     the box to draw a new one, inside to move it, on a corner to resize. The slider previews
     any moment of the video. *Advanced settings* exposes every threshold for this job.
  3. *Extract score* → one image per line (system), in order of first appearance. Remove bad
     lines, pick clean black-and-white or original colours, choose the songbook, *Create PDF*.
- **Songbook page**: download, rename or delete songs; select some (or none = all) and
  *Export songbook* for one PDF with a cover and a clickable table of contents.

The job id is kept in the URL (`#job=…`), so a refresh or a pasted link resumes the job.
Jobs older than 24 h are deleted at startup.

## Piano playback and note lookup (`backend/app/omr.py`, `frontend/src/components/player/`)

Every new **piano** song is read note by note in the background with
[homr](https://github.com/liebharc/homr) (optical music recognition, CPU, roughly a minute
per page of 8 lines). Song cards show the progress; *Play & explore notes* opens `/song/<id>`:

- the recognised score, re-engraved with [Verovio](https://www.verovio.org), with play / pause /
  stop, a tempo slider, and the playing notes highlighted (Salamander grand piano samples via
  Tone.js, loaded from the Tone.js CDN; a built-in synth is used if they can't be loaded);
- **click any note** (or a chord) to see its name with the correct spelling (E♭5, not D♯5), the
  solfège name (Mi♭), whether the flat/sharp comes from the key signature or is written,
  which hand plays it, its length, bar, MIDI number and frequency, and the key lit on an
  88-key keyboard; click a key to hear it; *Play from here* starts at that note;
- **Download MIDI** (at the chosen tempo) and **MusicXML** (open it in MuseScore to fix
  recognition mistakes); an *Original lines* tab shows the captured images for comparison.

homr's MusicXML is post-processed before it is stored: pages are merged and bars renumbered,
whole-bar rests that are longer than the bar are shortened, interleaved hands are rewritten as
sequential voices (otherwise Verovio adds the durations wrongly and playback drifts), and
missing accidental signs are added where a note departs from the key signature.

Limits: recognition is automatic and can misread notes or rhythms; tempo markings aren't read
(playback starts at 120 BPM, adjust with the slider); guitar tabs are not read.
`omr_auto = false` in `config.toml` turns automatic recognition off (it can still be started
from a song card). The Docker image downloads homr's models at build time (`homr --init`).

## shadcn/ui + MCP

Components live in `frontend/src/components/ui` (style `base-nova`, built on Base UI).
Add more with `npx shadcn@latest add <name>` from `frontend/`.

The shadcn MCP server is configured for Claude Code in `.mcp.json` (repo root, pointing at
`frontend/`) and `frontend/.mcp.json`. Restart Claude Code, approve the `shadcn` server, and
try prompts like "Show me the components in the shadcn registry". Use `/mcp` to debug it.

## Design

Palette and shapes follow the reference mock-up: beige page, off-white sheet, sand cards with
1px black outlines, pill buttons, yellow (`--sun`) and orange (`--flame`) accents, Space
Grotesk headings, DM Sans body. Tokens are in `frontend/src/app/globals.css`.

## How the extraction works (`backend/app/pipeline.py`, `backend/app/ink.py`)

| Step | What | Why |
|---|---|---|
| Crop | Every sampled frame (3 fps) is cropped to the ROI. | |
| Ink mask | `gray < 110` and colourless (`S < 60`, or `max−min BGR < 28` for very dark pixels whose HSV saturation is noise). Solid dark blocks (≥ 21×21 px) are removed. | Drops the coloured cursor and highlighted notes; dark borders/backgrounds inside the ROI don't count as ink. |
| Symbol mask | Long horizontal lines (staff lines) are removed before comparing; pixels that are coloured in either frame are ignored. | Staff lines are ~90 % of the ink and identical on every page, so they would hide a replaced line; the translucent cursor turns staff lines blue and would look like change. |
| Debounce | A window grows while each frame differs < 3 % from the previous one (and drifts < 7.5 % from the window's first frame). After 1 s of video (3 samples) it is evaluated **once**. | No duplicate candidates during a page, no transition blur; sampling rate stays high so short pages aren't skipped. |
| New page? | The window's cursor-free vote mask is compared with the current page, globally **and per system band**. > 15 % ⇒ new page. Otherwise the frames are merged into the current page. | Per-band check catches videos that replace one line at a time. |
| Clean image | Per pixel, ink in ≥ 30 % of the page's frames ⇒ black. The colour variant is the sharpest frame (Laplacian variance). | Notes hidden under the cursor in one frame are black in the others, so they come back. |
| Systems | Staves = 4–7 evenly spaced long lines (5 = staff, 6 = tab). Staves joined by a vertical line (system barline) form one system (grand staff, staff + tab). Cuts go through the emptiest rows between systems. | Projection alone splits treble/bass or merges systems; barline connectivity is how engraved music defines a system. |
| Global dedup | Each new system vs **all** kept systems: worst-tile pHash distance ≤ 8 (6 tiles, staff lines removed) **and** ink overlap ≥ 0.85 (vertically aligned, 1 px tolerance). | A single pHash of a wide strip looks the same for every line of music; tiling + overlap check prevents dropping a genuinely new line. |

Frames without a detectable staff (intro, outro, talking head) are rejected
(`require_staff = true`).

## Tuning and debug mode

All thresholds are in [`backend/config.toml`](backend/config.toml) and can be overridden per job under
*Advanced settings*. Tick *Debug mode*, process, and click *Download debug files*:

- `frames.csv`: per sampled frame: time, ink fraction, change vs previous frame, event
  (`new-window`, `add`, `+page`/`+same`/`+rejected`, `no-score`).
- `decisions.csv`: every candidate page and every system with the decision and the
  numbers behind it (e.g. `duplicate of #3: phash 0, overlap 0.998` or
  `new: closest pHash distance 26 (#1) > 8`).
- `cand_*.jpg`: the candidate frame with detected system bands drawn in red.
- `sys_*_kept.png` / `sys_*_duplicate.png`: every system crop.

Typical fixes:

- **A page is missing** → look for its time in `frames.csv`. Many `new-window` rows mean it
  never stayed stable: raise `stable_threshold` slightly or lower `stable_duration`.
  `+same` means it was judged identical to the previous page: lower `change_threshold`.
- **A line appears twice** → `decisions.csv` shows the closest distance/overlap; raise
  `phash_max_distance` or lower `dup_overlap_min` a little.
- **Notes missing in clean output** → raise `clean_gray_max` or lower `clean_vote`.
- **Notes faint or broken** → check `ink_gray_max` against the video's notation darkness.

CLI for quick iteration on a file or URL:

```bash
cd backend
python -m app.cli video.mp4 --debug debug_out --set change_threshold=0.12 --out song.pdf
```

## Tests

```bash
cd backend && .venv/Scripts/python -m pytest        # pipeline, PDF, API, OMR post-processing
RUN_OMR=1 .venv/Scripts/python -m pytest tests/test_omr.py   # + homr end to end (slow)
cd frontend && npx tsc --noEmit && npm run lint && npm run build
```

`tests/synth.py` renders synthetic tutorial videos with ground truth: moving translucent
cursor, highlighted notes, lit keyboard, timer, cross-fades, a dark intro, a page shown
only 1.5 s, full-page and partial repeats, a line-by-line replacement video, and a guitar
tab video. The tests assert that every system comes out exactly once, in order, and that
the auto-ROI excludes the keyboard. Real videos still need a manual check (see below).

## Known limitations

- Continuously scrolling scores (one long line sliding horizontally) are not supported:
  they never become stable.
- White-on-black scores are not supported (ink = dark pixels).
- Identical lines are deduplicated by design, including a line the score itself repeats
  verbatim. Repeat signs are unaffected.
- If the ROI cuts through a line, that partial line is extracted as-is; remove it in the review step.
