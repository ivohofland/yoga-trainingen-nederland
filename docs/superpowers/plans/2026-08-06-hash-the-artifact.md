# Hash the artifact — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every `.sha256` line this project publishes is the digest of the file it names, checked against what we meant to write — and a capture whose write did not land is refused at capture time rather than published under a receipt that fits it.

**Architecture:** One read-and-compare helper, `verifiedDigest(file, expected)`, used by both sites that hold the bytes they wrote (`finishCapture`'s `.html`, and `saveDirectFile`'s fetch buffer). Disagreement throws before any sidecar exists, landing in the failure machinery #6 and #7 already built. `.pdf`/`.png` keep hashing from disk with no comparison, and the code says why. Two unrelated text fixes (#31, #32) ride along in the same two files.

**Tech Stack:** TypeScript, `node:test` via `tsx --test`, `node:fs`, `node:crypto`, temp dirs under `os.tmpdir()`. No network, no browser, no mocks beyond two injected dependencies.

## Global Constraints

- Design: `docs/superpowers/specs/2026-08-06-hash-the-artifact-design.md`. **Read it before Task 1.**
- All `npm` commands run from `yoga-trainingen-directory/`. Baseline is **363 tests**; this plan ends at **368**.
- **Never move, rename, delete, re-hash or re-capture ANY file under `data/`.** Archive bodies are gitignored and exist on one machine; an agent once moved one meaning to move it back, crashed in between, and destroyed 364 lines of unrecoverable research. **Every fixture builds its own temp dir under `os.tmpdir()`** — this is why Task 2 injects an archive directory as well as a fetch.
- **Never run `npm run archive`** — it captures live pages and pushes to the real private archive repo.
- **Never re-hash a mismatching file into agreement.** That is the move this whole change exists to make impossible, and CLAUDE.md forbids it in as many words.
- **Nothing deletes, moves, or repairs a body.** A capture that fails leaves its file on disk; the sync's `skipped` disposition names it.
- No change to the `.sha256` format, the sidecar naming convention, or which artifacts get captured.
- Code comments in English, user-facing output in Dutch — match the surrounding files.
- Gates after every task: `npm test`, `npm run test:ci`, `npx tsc --noEmit`. Full `npm run build` in Task 4.

## File Structure

- **Modify:** `yoga-trainingen-directory/scripts/archive.ts` — the helper, `finishCapture`, `saveDirectFile`, one stale comment.
- **Modify:** `yoga-trainingen-directory/scripts/sync-archive.ts` — two text fixes only (#31, #32).
- **Modify:** `yoga-trainingen-directory/src/lib/archive.test.ts` — new tests alongside the existing ones.

No new files.

---

### Task 1: `verifiedDigest`, and the `.html` line that uses it

**Files:**
- Modify: `yoga-trainingen-directory/scripts/archive.ts` (new helper above `finishCapture`; `finishCapture` itself)
- Test: `yoga-trainingen-directory/src/lib/archive.test.ts`

**Interfaces:**
- Consumes: the module-local `sha256(buf: Buffer | string): string` (`archive.ts:79`).
- Produces: `export function verifiedDigest(file: string, expected: Buffer | string): string` — reads `file`, throws if its digest differs from `sha256(expected)`, returns the digest of the file. Task 2 uses it.

**Test count: 363 → 367.**

**Step order matters here.** The two `FINISH` tests need no new import, so they go in
first and are demonstrated red on their own. The two `DIGEST` tests import a symbol that
does not exist yet, and a missing named export makes the **whole test file fail to load** —
which would take the `FINISH` tests down with it and hide the one red that actually
demonstrates the defect. Do not merge these steps.

- [ ] **Step 1: Write the two `FINISH` tests**

Append to `src/lib/archive.test.ts`. Both use `finishCapture` and `captureWith`, which the
file already has:

```ts
test("FINISH: an .html that landed short is never given a sidecar at all", () => {
  // Reading it back is NOT enough on its own, and this fixture is why. Today the sidecar
  // and the body DISAGREE and the sync's Rule 1 catches it loudly. Hash the file instead
  // and they AGREE — a truncated capture ships with a receipt that fits it, and we have
  // published a hash asserting a partial page is the page a reader saw. The one thing the
  // sync cannot catch is a body that agrees with its own receipt.
  const { base } = captureWith(".html"); // captureWith writes the literal text "body.html"

  assert.throws(() => finishCapture(base, "iets heel anders"), /niet wat we vastlegden/);
  assert.ok(
    !fs.existsSync(`${base}.sha256`),
    "no receipt may exist for a body we could not vouch for — the throw must precede the write",
  );
});

test("FINISH: a MISSING .html is a throw, not a hash line for a body nobody wrote", () => {
  // The .html line has no existsSync guard, unlike the .pdf and .png lines — so an absent
  // .html used to get a hash line anyway: a receipt for a file that was never written.
  // Reading it back turns that into a throw for free. The error is the read's own ENOENT
  // rather than our sentence: a missing file is a different failure from a mismatched one,
  // and inventing a message for a cause we have not observed is guessing.
  const { base } = captureWith(".pdf"); // no .html at all

  assert.throws(() => finishCapture(base, "wat we dachten te schrijven"), /ENOENT/);
  assert.ok(!fs.existsSync(`${base}.sha256`));
});
```

- [ ] **Step 2: Run them — confirm the red, and READ it**

Run: `npm test 2>&1 | grep -E "^not ok|^# (tests|pass|fail)"`

Expected: **365 tests, 2 failing** — and failing **because no throw happened**. That is the demonstrated red and the point of this task. Confirm the output shows a *missing expected exception* rather than some other error; also confirm the pre-fix code wrote a `.sha256` anyway, which is the defect. If either fails for a different reason, STOP and report it rather than adjusting the test.

- [ ] **Step 3: Add the imports and the two `DIGEST` tests**

`src/lib/archive.test.ts` imports `fs`, `os`, `path` but not `crypto`. Add beneath the `path` import:

```ts
import crypto from "node:crypto";
```

And add `verifiedDigest` to the existing import from `../../scripts/archive`, which currently reads:

```ts
import { captureNode, finishCapture, type CaptureDeps, type Capture } from "../../scripts/archive";
```

Then append:

```ts
test("DIGEST: verifiedDigest returns the hash of the file as it is ON DISK", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "digest-"));
  const file = path.join(dir, "site-2026-08-06.html");
  const page = "de pagina zoals een lezer hem zag";
  fs.writeFileSync(file, page);

  assert.equal(
    verifiedDigest(file, page),
    crypto.createHash("sha256").update(page).digest("hex"),
  );
});

test("DIGEST: what LANDED disagreeing with what we meant to write is a throw, not a hash", () => {
  // The whole point. A published .sha256 asserts that the body on disk is unaltered, and
  // the bodies are gitignored — the hash is the only part that ships. A digest taken from
  // the string in memory attests to what we INTENDED to write, which is not a claim anyone
  // can check against anything.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "digest-"));
  const file = path.join(dir, "site-2026-08-06.html");
  fs.writeFileSync(file, "de pagi"); // the short write: disk full, killed mid-write, flushed late

  assert.throws(
    () => verifiedDigest(file, "de pagina zoals een lezer hem zag"),
    /niet wat we vastlegden/,
    "a body that is not what we captured must never be given a receipt",
  );
});
```

- [ ] **Step 4: Run — expect the whole FILE to fail**

Run: `npm test 2>&1 | grep -E "^not ok|^# (tests|pass|fail)"`
Expected: `archive.test.ts` fails to load entirely — `verifiedDigest` is not an export yet — so the total count **drops** rather than showing 365 with 4 failures. That is expected and is why Step 2 came first. Do not chase the count here.

- [ ] **Step 5: Add the helper**

In `scripts/archive.ts`, directly above `finishCapture`:

```ts
/**
 * The digest of a file AS IT IS ON DISK, checked against what we meant to write.
 *
 * A published `.sha256` means one thing here: this hash proves the body on disk is
 * unaltered. The bodies are gitignored, so the hash is the only part that ships publicly —
 * the entire evidentiary chain rests on it. For the `.html` that hash was never computed
 * from the body: `sha256(html)` hashes the STRING, so two artifacts attested to what is
 * there and two attested to what we meant to write.
 *
 * READING IT BACK IS NOT ENOUGH ON ITS OWN, and that is the whole design. A short write
 * today leaves the sidecar and the body DISAGREEING, and the sync's Rule 1 catches it
 * loudly. Hash the file instead and they AGREE — so a truncated capture ships under a
 * receipt that fits it, and we have published a hash asserting that a partial page is the
 * page a reader saw. The one thing the sync cannot catch is a body that agrees with its own
 * receipt. So the disk read is the CHECK and `expected` is what it is checked against;
 * neither alone is right.
 *
 * It reads and compares; it does NOT write. Both call sites already wrote moments earlier
 * by different routes — page.content() through Playwright, a fetch buffer through
 * saveDirectFile — and a helper that owned the write would have to be handed a writer to be
 * testable at either. See docs/superpowers/specs/2026-08-06-hash-the-artifact-design.md.
 */
export function verifiedDigest(file: string, expected: Buffer | string): string {
  // A Buffer hashes as bytes and a string hashes as utf8, which is exactly how
  // writeFileSync wrote it. That is why the two agree on a healthy write.
  const landed = sha256(fs.readFileSync(file));
  if (landed !== sha256(expected)) {
    throw new Error(
      `de weggeschreven ${path.basename(file)} is niet wat we vastlegden. ` +
        "Er is GEEN .sha256 geschreven, dus dit bestand is nergens bewijs voor: het record " +
        "is niet bijgewerkt en niets verwijst ernaar. Draai opnieuw met --force.",
    );
  }
  return landed;
}
```

Note the message carries no `✗` and no source id: `captureNode` prints it inside
`MISLUKT (${(e as Error).message})` (`archive.ts:379`), on a line already prefixed with
`  ${sourceId}: lokale kopie… `. It has to read well *there*.

- [ ] **Step 6: Use it for the `.html` line**

Replace the body of `finishCapture` down to the `writeFileSync` with:

```ts
export function finishCapture(base: string, html: string): string {
  const name = path.basename(base);
  // COMPUTED BEFORE THE SIDECAR IS WRITTEN, and that ordering is load-bearing: a throw here
  // must leave NO .sha256 behind, so a body we cannot vouch for is an orphan the sync SKIPS
  // (issue #7 — a gap, not a contradiction) rather than a body pushed under a receipt it
  // fails. `html` is no longer the thing we hash; it is the thing we CHECK AGAINST.
  const htmlDigest = verifiedDigest(`${base}.html`, html);
  const hashes = [
    `${htmlDigest}  ${name}.html`,
    // The .pdf and .png are hashed from disk with NO comparison, and that asymmetry is a
    // boundary rather than an oversight: Playwright wrote them straight to a path
    // (page.pdf({path}), page.screenshot({path})), so nobody holds a second witness to check
    // a round-trip against, and reading them back would prove only that a file can be read.
    fs.existsSync(`${base}.pdf`) ? `${sha256(fs.readFileSync(`${base}.pdf`))}  ${name}.pdf` : null,
    fs.existsSync(`${base}.png`) ? `${sha256(fs.readFileSync(`${base}.png`))}  ${name}.png` : null,
  ].filter(Boolean);
  fs.writeFileSync(`${base}.sha256`, hashes.join("\n") + "\n");
```

Leave the `ext` line and the `return` below it untouched.

- [ ] **Step 7: Run the suite**

```bash
npm test && npm run test:ci && npx tsc --noEmit
```
Expected: **367 pass, 0 fail** on both suites; `tsc` silent. The four pre-existing `FINISH` tests must pass **untouched** — `captureWith` writes `body.html` into the file and every call passes `"body.html"`, so they already agree.

- [ ] **Step 8: Commit**

```bash
git add yoga-trainingen-directory/scripts/archive.ts yoga-trainingen-directory/src/lib/archive.test.ts
git commit -m "Archive: the .html receipt attests to the file, checked against what we wrote (#19)"
```

---

### Task 2: `saveDirectFile` gets the same rule, and becomes testable

**Files:**
- Modify: `yoga-trainingen-directory/scripts/archive.ts` (`saveDirectFile`, `saveLocalCopy`'s call to it)
- Test: `yoga-trainingen-directory/src/lib/archive.test.ts`

**Interfaces:**
- Consumes: `verifiedDigest(file, expected)` from Task 1.
- Produces: `export interface DirectFileDeps { fetchImpl: typeof fetch; archiveDir: string }` and
  `export async function saveDirectFile(providerId: string, sourceId: string, url: string, deps?: DirectFileDeps): Promise<string>` — `deps` defaults to the real `fetch` and the real `ARCHIVE_DIR`, so the one production call site is unchanged.

**Test count: 367 → 368.**

`saveDirectFile` hashes the fetch buffer it just wrote (`archive.ts:115`) — the same
memory-not-artifact defect as the `.html`, at the other call site. It is currently neither
exported nor reachable without the network.

**Two injections, not one.** The fetch is obvious. `archiveDir` is the one that matters:
`ARCHIVE_DIR` is `process.cwd()/data/archives`, so a test driving this function as it stands
would write a capture into **the real evidence tree**. That is forbidden outright by this
plan's global constraints, so the directory has to be a parameter for the function to be
testable at all.

- [ ] **Step 1: Write the failing test**

Append to `src/lib/archive.test.ts`:

```ts
test("DIRECT: a downloaded file's receipt is the hash of the file on disk", async () => {
  // WHAT THIS DOES NOT PROVE: with only the fetch injected, the write here cannot be made
  // to land short, so this exercises the happy path — it shows saveDirectFile is WIRED to
  // verifiedDigest, not that the throw fires from here. The throw belongs to verifiedDigest
  // and is pinned by "DIGEST: what LANDED disagreeing…". Making this function's own throw
  // reachable would mean injecting a writer as well as a fetch: two seams for one assertion,
  // in a function whose other caller is the Playwright path issue #18 exists to open up.
  const archiveDir = fs.mkdtempSync(path.join(os.tmpdir(), "direct-"));
  const brochure = Buffer.from("%PDF-1.4 de brochure zoals hij gedownload werd");
  const fetchImpl = (async () => new Response(brochure, { status: 200 })) as unknown as typeof fetch;

  await saveDirectFile("testco", "tarieven", "https://example.test/tarieven.pdf", {
    fetchImpl,
    archiveDir,
  });

  // Found by extension rather than by name: the capture is dated with today's date, and a
  // test that rebuilt that string would be one midnight away from failing for no reason.
  const dir = path.join(archiveDir, "testco");
  const pdf = fs.readdirSync(dir).find((f) => f.endsWith(".pdf"))!;
  const sidecar = fs.readdirSync(dir).find((f) => f.endsWith(".sha256"))!;
  const [hash, named] = fs.readFileSync(path.join(dir, sidecar), "utf8").trim().split(/\s+/);

  assert.equal(named, pdf, "the receipt must name the file sitting beside it");
  assert.equal(
    hash,
    crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, pdf))).digest("hex"),
    "and its hash must be the hash of that file as it is on disk",
  );
});
```

Add `saveDirectFile` to the import from `../../scripts/archive`.

- [ ] **Step 2: Run it — expect failure**

Run: `npm test 2>&1 | grep -E "^not ok|^# (tests|pass|fail)"`
Expected: `archive.test.ts` fails to load entirely — `saveDirectFile` is not an export yet, and a missing named export takes the whole file down rather than failing one test. So the total count **drops**; do not chase it. This is a wiring test and its red is a link failure, not a behavioural one, exactly as the comment in Step 1 states.

- [ ] **Step 3: Add the deps and export the function**

Directly above `saveDirectFile`, add:

```ts
/** Injected so a test can drive this without the network, and — the reason that actually
 *  matters — without writing into the real evidence tree. ARCHIVE_DIR is derived from
 *  process.cwd(), so a test calling this function as it stood would create an unreviewed
 *  capture under data/archives/, the one tree this project never touches casually. Same
 *  move as `Capture` below and as `copyFile` in sync-archive.ts (#22). */
export interface DirectFileDeps {
  fetchImpl: typeof fetch;
  archiveDir: string;
}
```

Change the signature and the two lines that use the injected values:

```ts
export async function saveDirectFile(
  providerId: string,
  sourceId: string,
  url: string,
  deps: DirectFileDeps = { fetchImpl: fetch, archiveDir: ARCHIVE_DIR },
): Promise<string> {
  const dir = path.join(deps.archiveDir, providerId);
```

and

```ts
  const res = await deps.fetchImpl(url, {
```

Leave every other line of the function alone for now; Step 5 changes the hash.

- [ ] **Step 4: Run — the test should now pass for the wrong reason**

Run: `npm test 2>&1 | grep -E "^# (tests|pass|fail)"`
Expected: **368 pass**. The test passes *before* the hash change, because `buf` and the file agree on a healthy write. That is exactly what its `WHAT THIS DOES NOT PROVE` comment says, and confirming it here is what makes that comment true rather than decorative.

- [ ] **Step 5: Hash the artifact**

Replace the sidecar write (`archive.ts:115`) with:

```ts
  // Same rule as the .html: the receipt attests to the FILE, checked against the buffer we
  // fetched. Hashing `buf` alone attested to what we meant to write — see verifiedDigest.
  fs.writeFileSync(
    `${base}.sha256`,
    `${verifiedDigest(`${base}${ext}`, buf)}  ${path.basename(base)}${ext}\n`,
  );
```

- [ ] **Step 6: Run the suite**

```bash
npm test && npm run test:ci && npx tsc --noEmit
```
Expected: **368 pass, 0 fail** on both suites; `tsc` silent.

- [ ] **Step 7: Commit**

```bash
git add yoga-trainingen-directory/scripts/archive.ts yoga-trainingen-directory/src/lib/archive.test.ts
git commit -m "Archive: a downloaded file's receipt attests to the file too (#19)"
```

---

### Task 3: the two riders

**Files:**
- Modify: `yoga-trainingen-directory/scripts/archive.ts` (one comment)
- Modify: `yoga-trainingen-directory/scripts/sync-archive.ts` (one comment, `cleanupAdvice` and its two call sites)

**Interfaces:**
- Consumes: nothing from Tasks 1–2.
- Produces: `cleanupAdvice(repoPath: string, archiveDir: string, reasons: string[]): string[]` — one parameter wider than before.

**Test count: unchanged at 368.** Text only. No test asserts on any of these strings; the 368 are the regression check.

#### #31 — two comments enumerate two dispositions where there are three

- [ ] **Step 1: `archive.ts`, in the "Klaar" block**

Replace:

```ts
  // behind — a skipped or refused body — without throwing: it signals that only through
```

with:

```ts
  // behind — a skipped, refused or mislanded body — without throwing: it signals that only
  // through
```

Keep the rest of that comment as it stands.

- [ ] **Step 2: `sync-archive.ts`, in the skip block**

Replace these two lines:

```ts
    // Non-zero, but NOT an early return: the bodies that DID verify still go. A missing
    // receipt is a gap in one record, not a reason to stop backing up everyone else.
```

with:

```ts
    // Non-zero, but NOT an early return: a missing receipt is a gap in one record, not a
    // reason to stop backing up everyone else. It does not follow that the verified bodies
    // DO go — a refusal below, or a mislanded landing after the copy, still holds them all
    // back. This block declines to stop the run; it does not promise the run finishes.
```

#### #32 — the safety check names a directory ambiguously, beside a destructive command

- [ ] **Step 3: Widen `cleanupAdvice`**

`cleanupAdvice` tells the author that a body here also exists in `data/archives/` — and the
`git clean` pathspec two lines below ends in those same words while meaning the clone's copy,
the very directory about to be cleaned. So the check can be satisfied by looking at the files
being deleted. This is the sentence carrying the part of the safety argument the mechanism
cannot: `git clean` can never touch a tracked file, but *"this is only a copy"* is a claim
only the author can confirm.

Change the signature and that line:

```ts
function cleanupAdvice(repoPath: string, archiveDir: string, reasons: string[]): string[] {
  return [
    ...reasons,
    // The source tree, INTERPOLATED — not the words "data/archives/". The pathspec two lines
    // down ends in those same words and means the clone's copy, so a check written as prose
    // could be satisfied by looking at the very files about to be removed. Same reasoning the
    // repo path already gets: a check the author has to resolve by hand is one they can
    // resolve wrongly, and this one sits beside `clean -fdx`.
    `  Elke body die hier hoort staat óók in ${archiveDir}. Controleer dat per pad hierboven —`,
    "  klopt het, dan is dit een kopie en nooit het enige exemplaar, en kun je hem hier weghalen:",
    `    git -C ${repoPath} clean -ndx -- ${DEST_SUBDIR}   (kijken)`,
    `    git -C ${repoPath} clean -fdx -- ${DEST_SUBDIR}   (opruimen)`,
    "  `git clean` raakt nooit iets aan dat is vastgelegd.",
  ];
}
```

- [ ] **Step 4: Update both call sites**

At `sync-archive.ts:314` and `:480`, both currently read `cleanupAdvice(o.repoPath, [`. Change each to:

```ts
    const advice = cleanupAdvice(o.repoPath, o.archiveDir, [
```

Leave each call's `reasons` array exactly as it is — the gate's and the mislanded block's reasons differ on purpose.

- [ ] **Step 5: Run the suite**

```bash
npm test && npm run test:ci && npx tsc --noEmit
```
Expected: **368 pass, 0 fail** on both suites; `tsc` silent. If a sync test fails, read what it asserts before changing anything: the dirty-clone tests pin `/niet-vastgelegde/`, a named path, `/git clean/` and the interpolated repo path — none of which this task touches.

- [ ] **Step 6: Commit**

```bash
git add yoga-trainingen-directory/scripts/archive.ts yoga-trainingen-directory/scripts/sync-archive.ts
git commit -m "Sync: name all three dispositions, and the source tree, unambiguously (#31, #32)"
```

---

### Task 4: The full gate

**Files:** none modified unless a gate fails.

- [ ] **Step 1: Run the whole build**

```bash
cd yoga-trainingen-directory && npm run build
```
Expected: every stage green — `gen-schema`, `validate`, `provenance`, `test`, `test:ci`, `export-json`, `next build`. **368 tests** in both suites.

- [ ] **Step 2: Confirm the corpus is untouched**

```bash
git status --porcelain -- yoga-trainingen-directory/data/
```
Expected: **empty**. This plan writes nothing under `data/`; anything here means a fixture escaped its temp dir — most likely Task 2's `archiveDir` injection not being used. That is a stop-everything result: report it, change nothing.

- [ ] **Step 3: Confirm the export did not drift**

```bash
git status --porcelain -- yoga-trainingen-directory/public/data/v1/providers.json
```
Expected: **empty**. Nothing here touches the data pipeline.

- [ ] **Step 4: Commit only if Steps 2–3 were non-empty and explained**

If both were empty — the expected outcome — there is nothing to commit and the branch is ready for review. Do not create an empty commit.
