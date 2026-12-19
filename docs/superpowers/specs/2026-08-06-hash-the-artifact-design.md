# Hash the artifact — and prove it is the artifact

*Design for issue #19, with #31 and #32 riding along. The producer half of the theme
#22 closed at the consumer end: verify what landed before attesting to it.*

## Goal

A published `.sha256` means one thing here: **this hash proves the body on disk is
unaltered.** `data/archives/README.md` and CLAUDE.md rest the whole evidentiary chain
on it, because the bodies are gitignored and the hash is the only part that ships.

For the `.html`, that hash was never computed from the body.

`scripts/archive.ts:150-154`:

```ts
const hashes = [
  `${sha256(html)}  ${name}.html`,                                    // the STRING in memory
  fs.existsSync(`${base}.pdf`) ? `${sha256(fs.readFileSync(…))}  …`   // bytes read BACK off disk
  fs.existsSync(`${base}.png`) ? `${sha256(fs.readFileSync(…))}  …`
];
```

`saveDirectFile` (`:113-115`) does the same: `writeFileSync(file, buf)` then
`sha256(buf)`. So two artifacts attest to **what is there** and two attest to **what we
meant to write**.

Today the digests agree — `writeFileSync` defaults to utf8, `crypto.update(string)`
defaults to utf8 — and no mismatch exists in the corpus. It is the *guarantee* that is
wrong, and it is locked by nothing: #6's review confirmed by mutation that a
hash-from-disk mutant survives the entire suite.

## The finding that reshapes the fix

#19 proposes reading the `.html` back "the same way the `.pdf` and `.png` already are",
and treats asserting it as optional. **Read-back alone is a regression.**

| | short `.html` write produces | who notices |
|---|---|---|
| today | sidecar says X, file is Y — **inconsistent** | the sync's Rule 1, loudly (a self-inflicted deadlock, escape closed on purpose) |
| read-back only | sidecar says Y, file is Y — **consistent** | **nobody, ever** |

Disk-only converts a loud failure into a silent false attestation: a published hash
asserting that a truncated capture is the page a reader saw. The one thing the sync
cannot catch is a body that agrees with its own receipt.

So the disk read is the **check** and the in-memory digest is what it is **checked
against**. Neither alone is right. The assertion is not optional; it is the load-bearing
half.

## The round-trip, in one place

Three lines repeated at two call sites is how a rule stops being a rule. One local
helper in `scripts/archive.ts`:

```
verifiedDigest(file, expected) → the digest of what is on disk
  read the file
  hash it, and hash `expected`
  disagreement throws
  return the disk digest
```

It **reads and compares; it does not write.** That shape matters for a practical reason:
both call sites already write moments earlier, in different ways — `saveLocalCopy`
through Playwright's page content, `saveDirectFile` through a fetch buffer — and a helper
that also owned the write would have to be handed a writer to be testable at either. As a
pure read-and-compare it is exercised by writing a file and passing bytes that disagree,
which needs no seam at all.

A caller cannot obtain a digest from this function without the artifact having been read.
That is the structural half: the guarantee does not depend on anyone remembering which
argument to hash.

**`finishCapture(base, html)` keeps its `html` parameter, and its role changes.** Today
`html` is *the thing we hash*; after this it is *the thing we check against* — the second
witness. The signature is identical either way, so the comment has to carry the
distinction.

Two consequences the issue does not name:

- **The `.html` line has no `existsSync` guard**, unlike `.pdf` and `.png`. A missing
  `.html` today still gets a hash line — a receipt for a body that was never written.
  Reading from disk turns that into a throw, for free.
- **`saveDirectFile` gets the same call**, and there the fetch buffer is already in hand.

### What is deliberately left asymmetric, and why the code must say so

`.pdf` and `.png` are written by Playwright straight to a path (`page.pdf({path})`,
`page.screenshot({path})`). We never hold their bytes, so there is no second witness to
compare a round-trip against; reading them back would prove only that a file can be
read. They keep hashing from disk.

Taking the Buffer from Playwright and writing it ourselves would make all four uniform.
Rejected: it edits the Playwright call path — the least-tested code in the repo, with
#18 already open against it — inside the branch hardening the evidence chain, and it
buys less than it appears, since the comparison would prove our own write succeeded
rather than that the render is intact.

The asymmetry is stated **in the code**, not only here. An undocumented asymmetry, in
the file whose subject is what counts as proof, is how the next reader concludes the
round-trip was an oversight rather than a boundary.

### Where this stops

The `.sha256` itself is not round-tripped. It ships in the public repo, so git dates and
verifies it. The bodies are gitignored, and that asymmetry is the reason this mechanism
exists at all.

## The disposition on disagreement

**Throw, at capture time, before any sidecar exists.** Capture time is where this is
recoverable; push time is where it deadlocks every provider.

The throw lands in machinery that already exists:

1. `captureNode` catches it and sets `failedCapture` (`archive.ts:380`).
2. It **returns before the Wayback submission** (`:390`) — #6 established that a failed
   local capture must not produce a record claiming a public archive it holds no local
   copy for.
3. The node is not written, so nothing cites the file.
4. The run exits non-zero naming the source; other sources continue; the next run
   retries both halves together.

No sidecar is written, so the truncated body is an orphan — and #7 already built that
disposition: the sync **skips** it (a gap, not a contradiction), names it, exits
non-zero, and still backs up everyone else. **No new disposition anywhere.**

Nothing is deleted. But the message must say what the author is looking at, because the
file is not evidence and the instinct this project trains — never remove from an
evidence tree — is the wrong reflex for a failed capture that nothing references:

```
✗ <sourceId>: de weggeschreven .html is niet wat we vastlegden.
  De capture is afgebroken en er is GEEN .sha256 geschreven, dus dit
  bestand is nergens bewijs voor: het record is niet bijgewerkt en
  niets verwijst ernaar. Draai opnieuw met --force.
```

## What can and cannot be tested, stated honestly

Once the two digests must be equal, **which side the published hash is taken from
becomes unobservable** — on the happy path they are the same number by construction. No
test can pin "hashed from disk" directly. The *comparison* carries the guarantee, and
the comparison is what the tests pin.

That is also why #6's mutation experiment found a hash-from-disk mutant surviving: every
fixture had the file and the string agreeing, so there was nothing to see.

## Tests — `src/lib/archive.test.ts`

| # | Test | Pins |
|---|---|---|
| 1 | `.html` on disk differing from the string → **throws**, and **no `.sha256` exists afterwards** | the fix. Red today: it silently publishes a hash of the string |
| 2 | a **missing** `.html` → throws | today's unguarded line publishes a receipt for a body never written |
| 3 | `verifiedDigest` throws on disagreement and returns the disk digest on agreement | the helper in isolation, both directions |
| 4 | `saveDirectFile`'s sidecar carries the digest of the file **on disk** | the second call site is wired to the helper |
| 5 | the four existing `FINISH` tests pass **untouched** | the happy path is undisturbed |

Test 1 must be confirmed red against the pre-fix code, not merely green after it.

**Test 4 needs a small seam, and proves less than tests 1–3.** `saveDirectFile` is not
exported and performs real network I/O, so its wiring is unpinned today. Exporting it
with an injectable fetch is three lines and follows two precedents already in this repo —
`Capture` in `archive.ts` (*"Injected so a test can drive captureNode without a browser —
and, in #6, make the capture fail on demand"*) and `copyFile` in `sync-archive.ts` (#22).
The alternative — a test that greps the source for the call — is the pattern #18 is open
against.

**WHAT TEST 4 DOES NOT PROVE.** With only the fetch injected, the write cannot be made to
land short there, so the test exercises the happy path: it shows the sidecar agrees with
the file on disk, which is wiring evidence, not the throw. The throw itself belongs to
`verifiedDigest` and is pinned by test 3. Making `saveDirectFile`'s own throw reachable
would mean injecting a writer as well as a fetch — two seams for one assertion, in a
function whose only other caller is the Playwright path #18 exists to open up. Recorded
here rather than papered over, in the shape #7 used for the same situation.

## The two riders

Both text-only, in the two files this branch already opens.

**#31 — two comments enumerate two dispositions where there are three.**
`archive.ts:562` says a run signals work left behind via "a skipped or refused body";
`mislanded` is a third. `sync-archive.ts:384` says "the bodies that DID verify still go",
which was already imprecise on a refusal and has gained a second way to be false. Both
sites' behaviour is correct; only the enumerations are stale. CLAUDE.md: *"A dead branch
that describes an impossible state is how the next reader learns the wrong invariant"* —
an enumeration one short is the same defect, milder.

**#32 — `cleanupAdvice` names `data/archives/` ambiguously.** The safety check
(`sync-archive.ts:205`) says a body here also exists in `data/archives/`; the `git clean`
pathspec two lines below ends in the same words but means the clone's copy — the very
directory about to be cleaned. Interpolate `o.archiveDir` so the two are visibly
different strings. This is the sentence carrying the part of the safety argument the
mechanism cannot: `git clean` can never touch a tracked file, but "this is only a copy"
is a claim only the author can confirm.

## Non-goals

- The `.sha256` format, the sidecar naming convention, or which artifacts get captured.
- Round-tripping `.pdf`/`.png`, or inventing a lesser check for them.
- Extracting the Playwright render path (#18) or deduplicating the sidecar parse (#12).
- Deleting or repairing the truncated body. Still never.
- Retrying a failed write. A retry could itself land short, and then two bodies' worth
  of history sits behind one sidecar.

## Risk

The failure mode to fear here is the **false positive**: a throw on a capture that was
in fact fine would stop the archiver on a healthy run, and the archiver is the front of
the evidence pipeline.

Mitigations, in order:

1. The comparison is exact bytes against data held in memory one line earlier. A
   spurious mismatch would mean the filesystem lied — which is the condition being
   detected, not a false alarm.
2. Test 5 pins that the four existing `FINISH` paths are undisturbed.
3. Test 1 is confirmed red first, so it demonstrates rather than asserts.
4. No file under `data/` is read, moved, re-hashed or re-captured by this work. Every
   fixture builds its own temp dirs.
