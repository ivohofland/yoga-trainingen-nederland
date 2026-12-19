/**
 * Zod schemas for the yoga teacher training directory.
 * Mirrors data-model-spec.md v0.2 — the spec is the source of truth;
 * change the spec first, then this file.
 *
 * Core principles encoded here (see spec §2):
 * - Quad-state for observable booleans: "we looked and they don't say"
 *   (not_published) is data; "we haven't looked" (unknown) is a gap.
 * - Claims vs facts: *_claimed fields and verbatim quotes; verified facts
 *   carry a source.
 * - No composite scores anywhere.
 * - Brand name is the canonical identifier; register entities are data
 *   about the brand (holder, invoicing_entity).
 */
import { z } from "zod";

/**
 * All object schemas are strict: an unknown key is a validation ERROR, not
 * silently dropped. Non-strict Zod would strip a misplaced or mistyped field
 * (e.g. a `note` under the wrong parent), so `npm run validate` passed while the
 * data was quietly lost on load/export. Strict makes validate (and CI) catch
 * that class of bug — matching the generated JSON Schema (additionalProperties:
 * false), so the editor and the build agree.
 */
const strictObject = <T extends z.ZodRawShape>(shape: T) => z.object(shape).strict();

/* ---------- primitives ---------- */

/** yes | no | not_published | unknown — see spec §2.2 */
export const Quad = z.enum(["yes", "no", "not_published", "unknown"]);
export type Quad = z.infer<typeof Quad>;

/** YYYY-MM or YYYY-MM-DD, month 01-12 AND day 01-31 (spec §4 preamble, v0.3).
 *  The range is validated HERE, not in the renderer. The old regex accepted
 *  `2026-13`, so a typo'd month was schema-valid data that only blew up when a
 *  formatter tried to name the month — a validation job landing in a formatter,
 *  reported as a stack trace inside `next build` instead of by record and field.
 *  With this, `npm run validate` names the offender; presenters may then assume a
 *  real month and treat anything else as a bug in our code, never a fact about a
 *  provider.
 *
 *  v0.3 TIGHTENED THE MONTH AND LEFT THE DAY: `(-\d{2})?` accepted `2026-07-32`,
 *  `2026-07-00` and `2026-07-99`. The identical defect, in the identical field, one
 *  component along — and this field carries `captured` and `last_verified`, the two
 *  dates the whole evidentiary posture of this project rests on ("bij elk gegeven
 *  staat een bron én een datum"). A capture date that is not a date is a citation a
 *  reader cannot check.
 *
 *  `0[1-9]|[12]\d|3[01]` — a day of some month. Deliberately NOT a calendar check:
 *  Feb 30 is a further question, and no record has ever posed it. What this rejects
 *  is what is not a day at all. */
export const YearMonth = z
  .string()
  .regex(
    /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/,
    "expected YYYY-MM or YYYY-MM-DD, with month 01-12 and day 01-31",
  );

export const Year = z.number().int().min(1900).max(2100);

/** A clock time "HH:MM", 00:00–23:59 (spec §4.3, v0.12). Validated HERE, like YearMonth —
 *  so `validate` names a bad time by record and field, and derive.ts may assume a real one. */
export const Time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "expected HH:MM, 00:00–23:59");

const slug = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "expected kebab-case slug");

/** A missing public archive is either a FINDING or a GAP, and the record must say which.
 *  `null` meant both: spec §4.1 called it "consciously not yet archived" (a gap) while
 *  loader.ts instructed authors to write it for pages Wayback cannot evidence (a finding) —
 *  not_published collapsed into unknown, in the field the archive discipline rests on.
 *  Variants carry DIFFERENT KEY SETS, so "impossible with no reason" and "archived with no
 *  url" do not compile and a consumer that reads `url` when present is right by
 *  construction. Spec §4.1, v0.14.
 *
 *  Members are STRICT, not `z.object` — a plain `z.object` strips unknown keys instead
 *  of rejecting them, and `Source`/`Reference` being strict does not help: strictness
 *  does not recurse into a nested object. Without this, `{kind: "not_yet", url: "…"}`
 *  silently parsed as `{kind: "not_yet"}` (a real Wayback URL DELETED from the loaded
 *  dataset, rendered as a gap) and `{kind: "not_yet", reason: "…"}` silently parsed the
 *  same way (a finding silently downgraded to a gap) — the exact conflation this task
 *  exists to prevent, one level down from where the union's own key sets stop it. */
export const PublicArchive = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("archived"), url: z.string().url() }),
  z.strictObject({ kind: z.literal("impossible"), reason: z.string().min(1) }),
  z.strictObject({ kind: z.literal("not_yet") }),
]);
export type PublicArchive = z.infer<typeof PublicArchive>;

/* ---------- Source (provenance anchor, spec §4.1) ---------- */

export const Source = strictObject({
  id: z.string(),
  type: z.enum([
    "website",
    "wayback",
    "brochure",
    "register",
    "inquiry_response",
    "reader_report",
    "email",
    "other",
  ]),
  url: z.string().url().optional(),
  /** Archive BEFORE citing critically. Required: a missing public archive is either a
   *  FINDING (`impossible`) or a GAP (`not_yet`), and the record must say which. */
  public_archive: PublicArchive,
  /** Reproducible search term for a no-permalink register (CRKBO, the Salesforce
   *  YA grids — spec §4.1/§4.11). The archive script types it into the register's
   *  name filter and snapshots the FILTERED result; a bare fetch/Wayback of these
   *  registers only ever captures page 1, so the dated local snapshot is the proof. */
  query: z.string().optional(),
  /** Repo-relative path to a local evidence snapshot (text extraction, PDF, screenshot). */
  local_snapshot: z.string().optional(),
  captured: YearMonth,
  note: z.string().optional(),
});
export type Source = z.infer<typeof Source>;

/* ---------- Reference (shared normative document, spec §4.1b, v0.13) ---------- */

/**
 * A normative or contextual document that belongs to NO SINGLE PROVIDER — a registry's
 * standards, a regulator's price rule. Stored once in `data/references/`, archived once
 * under `data/archives/_references/`.
 *
 * NOT a `Source`, and deliberately not reachable from a `source:` field. A provider
 * field's source must stay the page that states THAT PROVIDER'S fact — that is what
 * `integrityErrors` resolves and what the provenance gate opens and searches. A standards
 * document states a RULE, not a fact about a school; pointing `hours_claimed.source` at
 * one would send the gate hunting for an hours figure inside a rulebook. References are
 * cited by `id` in prose (§4.1b).
 */
export const Reference = strictObject({
  id: slug,
  /** The document's own title, verbatim. */
  title: z.string(),
  /** The issuing body, as the EXACT legal entity. Yoga Alliance (US) is not Yoga Alliance
   *  Professionals, not Yoga Alliance India, not the Yoga Alliance European Registry —
   *  separate organisations publishing similar-looking standards (§4.1b). */
  publisher: z.string(),
  type: Source.shape.type,
  url: z.string().url().optional(),
  public_archive: PublicArchive,
  /** REQUIRED, unlike Source's. public_archive is already required, and `impossible` is a
   *  legitimate public half — a JS-shell help-centre article genuinely cannot be publicly
   *  archived. The LOCAL copy is the half that can never be honestly absent: it is what the
   *  evidentiary chain rests on, and a normative document quoted in published prose with no
   *  capture behind it is what §3 forbids. All five records already comply.
   *
   *  `.min(1)`: "required" at the TYPE level is not the same as "held". A bare `z.string()`
   *  accepts `""`, which is present but worthless — no path points at any capture — and the
   *  loader's `if (ref.local_snapshot)` truthy guard treats `""` as falsy, so an empty string
   *  used to skip every check behind it (path prefix, extension, sidecar hash) and load clean. */
  local_snapshot: z.string().min(1),
  captured: YearMonth,
  /** Which credentials/scopes the document governs, where it governs several that DIFFER.
   *  The YA PDF carries RYS 200/300/500/RCYS/RPYS side by side and their rules conflict:
   *  observing/assisting are Practicum topics under RYS 300/500, while Elevated RYS 200
   *  has no practicum hours and no contact/non-contact split at all. Quoting across that
   *  boundary yields a confident sentence under a rule that does not bind the school. */
  applies_to: z.array(z.string()).optional(),
  /** Publishers reissue without version numbers; pin the lineage by hand. */
  supersedes: slug.optional(),
  superseded_by: slug.optional(),
  note: z.string().optional(),
});
export type Reference = z.infer<typeof Reference>;

/* ---------- shared sub-objects ---------- */

/** WHAT ONE AMOUNT BUYS (spec v0.5). Shared, because a PREREQUISITE's price buys a
 *  unit too: de Yogaschool's mandatory Basisopleiding is € 1.590 *per lesjaar*, and a
 *  gate priced per year is not a gate priced per training. One vocabulary, so the two
 *  cannot drift into meaning different things by the same word. */
export const PricePeriod = z.enum(["total", "per_year", "per_module", "per_day"]);
export type PricePeriod = z.infer<typeof PricePeriod>;

export const Price = strictObject({
  /** Comparable base: cheapest generally-available variant (methodology convention). */
  amount_eur: z.number().positive().nullable().optional(),
  /**
   * WHAT THE NUMBER ACTUALLY BUYS (spec v0.5, §4 `price`).
   *
   * `amount_eur` alone SILENTLY ASSUMED A WHOLE-COURSE TOTAL, and that inversion is
   * what this field fixes. de Blikopener publishes € 1.290 **per studiejaar** over a
   * four-year, 500-hour opleiding — and publishes no total at all. Recorded as a bare
   * amount, it ranked them among the cheapest trainings in the corpus when the real
   * cost is € 5.160 (4 × € 1.290): a false statement about a named business, produced by a default
   * nobody ever wrote down.
   *
   * `total` is the DEFAULT because it is the common case (53 of 54 priced programmes),
   * which is exactly why the exception was invisible — and why only the exception has
   * to carry the field. Every record that already omitted it keeps meaning what it
   * said.
   *
   * THE TOTAL IS DERIVED, NEVER STORED (spec §6, principle 9 — see totalPrice() in
   * derive.ts). Storing `4 × 1290` would publish a figure the provider never stated,
   * resting on an assumption their own price line denies ("(vanaf 1 juni 2026)").
   */
  period: PricePeriod.default("total"),
  /** How many periods make up the WHOLE training. `null`/absent = the provider does
   *  not publish it — and then no total is derivable: a per-period price with no
   *  period count is not comparable and must never be ranked as though it were. */
  periods: z.number().int().positive().nullable().optional(),
  variants: z
    .array(strictObject({ label: z.string(), amount_eur: z.number().positive() }))
    .optional(),
  vat: z.enum(["incl", "exempt_crkbo", "excl", "unknown"]),
  published: Quad,
  includes: z.string().optional(),
  /** Mandatory-but-excluded costs break price comparisons — first-class field. */
  excludes: z.string().optional(),
  note: z.string().optional(),
  source: z.string().optional(),
});
export type Price = z.infer<typeof Price>;

export const Accreditation = strictObject({
  body: z.enum(["yoga_alliance", "vyn", "crkbo", "other"]),
  label_claimed: z.string(),
  verified: Quad,
  source: z.string().optional(),
  note: z.string().optional(),
});

export const Registration = strictObject({
  body: z.enum(["yoga_alliance", "vyn", "other"]),
  identifier: z.string().optional(),
  /** Name the registration is actually held under — often a person/BV, not the brand. */
  holder: z.string().optional(),
  first_registered: YearMonth.optional(),
  verified_in_register: Quad,
  source: z.string().optional(),
  note: z.string().optional(),
});

/* ---------- Module (spec §4.4) ---------- */

export const Module = strictObject({
  id: slug,
  name: z.string(),
  url: z.string().url().optional(),
  hours: z
    .object({
      total: z.number().positive().nullable().optional(),
      contact: z.number().positive().nullable().optional(),
    })
    .strict()
    .optional(),
  /** Some providers advertise modules in days only (pilot: YAN). */
  days_claimed: z.number().positive().optional(),
  type: z.enum(["core_pedagogy", "specialization", "other"]),
  sold_separately: Quad.optional(),
  listed_in_ce_catalog: Quad.optional(),
  price: Price.partial({ published: true }).optional(),
  note: z.string().optional(),
});
export type Module = z.infer<typeof Module>;

/* ---------- Cohort (type/instance split, spec §4.5) ---------- */

export const Cohort = strictObject({
  id: z.string(),
  program: slug.optional(), // redundant when nested, kept for cross-checking
  start: YearMonth,
  end: YearMonth.optional(),
  /** REQUIRED: an advertised cohort recorded as if it ran is the trap (§8).
   *  `started` (v0.16) = a source says it BEGAN; `confirmed_ran` = a source says it
   *  was COMPLETED. A start recorded as a completion is the same trap, one step on. */
  status: z.enum(["announced", "started", "confirmed_ran", "cancelled", "unknown"]),
  /** REQUIRED: the source makes the difference between claim and fact. */
  source: z.string(),
  price_at_time: z
    .object({ amount_eur: z.number().positive(), vat: Price.shape.vat })
    .strict()
    .optional(),
  lead_teachers: z.array(z.string()).optional(),
  /** Per-run override where program-level language is "mixed" ("depends on the group"). */
  language: z.enum(["nl", "en", "mixed"]).optional(),
  note: z.string().optional(),
});
export type Cohort = z.infer<typeof Cohort>;

/* ---------- Claim (verbatim quotes, spec §4.6) ---------- */

export const Claim = strictObject({
  id: z.string(),
  scope: z.string(), // "provider" | "program:<id>" | "module:<id>"
  /** VERBATIM — quote them, never characterize them (legal posture §3). */
  quote: z.string(),
  category: z.enum([
    "scientific",
    "health_outcome",
    "income_outcome",
    "accreditation",
    "lineage_authority",
    "scope_of_practice",
    "other",
  ]),
  source: z.string(),
  /** Layer 3 only; separate from the quote, methodology-versioned. */
  analysis: z
    .object({
      note: z.string(),
      status: z.enum(["accurate", "unsubstantiated", "misleading", "regulated_claim"]),
      reviewed: YearMonth,
      methodology_version: z.string(),
    })
    .strict()
    .optional(),
});
export type Claim = z.infer<typeof Claim>;

/* ---------- Person (spec §4.7, layer 3) ---------- */

export const Person = strictObject({
  id: slug,
  /** Publicly used name — often a yogic/spiritual (dharma) name (spec §4.7). */
  name: z.string(),
  /** Civil/registered name when it differs from `name` and is publicly
   *  self-disclosed or register-evidenced. The verification anchor: registers
   *  (YA/CRKBO/KvK/BIG) key on this, not the dharma name. Record only when the
   *  teacher made it public — never de-anonymize (AVG, §3/§4.7). */
  legal_name: z.string().optional(),
  trainings_claimed: z
    .array(
      strictObject({
        label: z.string(),
        school: z.string().optional(),
        year: Year.optional(),
        verified: Quad,
        source: z.string().optional(),
      }),
    )
    .optional(),
  /** Healthcare credentials are BIG-register-verifiable — the hard axis. */
  background: z
    .array(
      strictObject({
        field: z.string(),
        credential: z.string(),
        registry: z.enum(["big", "other", "none"]),
        verified: Quad,
        source: z.string().optional(),
      }),
    )
    .optional(),
  /** Lineage = claims, never a trust graph. References Claim ids. */
  lineage_claims: z.array(z.string()).optional(),
});
export type Person = z.infer<typeof Person>;

/* ---------- Assessment (layer 3, spec §4.8) ---------- */

const Axis = strictObject({
  score: z.number().int().min(1).max(5).nullable(),
  rationale: z.string(),
  evidence: z.array(z.string()),
});

export const Assessment = strictObject({
  methodology_version: z.string(),
  assessed: YearMonth,
  /** Sub-scores only. There is deliberately no field where a total could live. */
  axes: strictObject({
    pedagogy: Axis,
    evidence_base: Axis,
    transparency: Axis,
    commercial_fairness: Axis,
  }),
  right_of_reply: strictObject({
    sent: YearMonth,
    method: z.string(),
    response_received: YearMonth.nullable(),
    response_summary: z.string().nullable().optional(),
    changes_made: z.string().nullable().optional(),
  }),
});
export type Assessment = z.infer<typeof Assessment>;

/* ---------- Inquiry (correction workflow as data, spec §4.9) ---------- */

/**
 * A correction request put to a provider, and what came back (spec §4.9/§12, v0.11).
 *
 * WE PUBLISH FINDINGS ABOUT NAMED BUSINESSES — that they advertise a registration the
 * register does not show, that they quote two different prices for the same training.
 * Principle 8 says silence is recordable: *"invited to correct on date X, no response"*
 * becomes a displayable, defensible fact. That is a strong sentence to print about a
 * real company, and it is only defensible if two things are true, and the model used to
 * be able to express neither:
 *
 *   THE WINDOW MUST BE STATED. `response: "none"` meant "no reply after the stated
 *   window" — and the window appeared nowhere in the data. So the claim was
 *   unfalsifiable: a reader could not tell whether we gave them a month or two days.
 *   `respond_by` is required. If you are going to publish someone's silence, publish
 *   how long you waited.
 *
 *   "THEY DID NOT REPLY" AND "WE ARE STILL WAITING" ARE DIFFERENT SENTENCES. `response`
 *   was REQUIRED and its only silent value was `none`, so logging an inquiry on the day
 *   you sent it forced you to publish "invited to correct, no response" about a school
 *   that had had ZERO days to answer. That is this project's own cardinal error — a gap
 *   in OUR process (`awaiting`) rendered as a FINDING about them (`none`) — the quad's
 *   `unknown`-vs-`not_published` distinction, in a place where it is defamatory.
 *
 * `integrityErrors` refuses `none` while `respond_by` is still in the future: you may not
 * publish a silence you have not yet waited out.
 */
export const Inquiry = strictObject({
  sent: YearMonth,
  type: z.enum(["correction_request", "question", "right_of_reply"]),
  summary: z.string(),
  /** The window we gave them, in their own copy of the request. Publishing a silence
   *  without publishing how long we waited is an accusation with the evidence withheld. */
  respond_by: YearMonth,
  response: z.union([
    /** WE ARE WAITING, and the window is open. A fact about OUR process; it says NOTHING
     *  about the provider, and no surface may render it as though it did. */
    z.literal("awaiting"),
    /** THEY DID NOT REPLY within the window we stated. A finding — displayable, and
     *  defensible precisely because `sent` and `respond_by` are both published beside it. */
    z.literal("none"),
    strictObject({ received: YearMonth, summary: z.string(), source: z.string().optional() }),
  ]),
});
export type Inquiry = z.infer<typeof Inquiry>;

/* ---------- Program (spec §4.3) ---------- */

/* ---------- Schedule (spec §4.3, v0.12) ---------- */

/** Minutes since midnight — for the intra-block invariants below.
 *  Mirror of derive.ts `minutesOfDay` — kept separate across the node-free boundary; keep in sync. */
const hhmm = (t: string): number => {
  const [h, m] = t.split(":");
  return Number(h) * 60 + Number(m);
};

/**
 * ONE SESSION TYPE, AND HOW MANY OF IT (spec §4.3, v0.12). `count` sessions running
 * `start`–`end`, minus a STATED break (`pause_min`). Two `.refine()`s check the
 * cross-field invariants — end after start, a break shorter than the session — and the
 * `Time` regex on `start`/`end` checks the third: a real clock time. All three are
 * intra-block, so `validate` names the offender.
 */
const ScheduleBlock = strictObject({
  count: z.number().int().positive(),
  start: Time,
  end: Time,
  /** Published break per session, MINUTES. Present only when the school states it —
   *  omitted means "not stated", never "no break". Subtracted from the ceiling. */
  pause_min: z.number().int().nonnegative().optional(),
  label: z.string().optional(),
})
  .refine((b) => hhmm(b.end) > hhmm(b.start), {
    message: "end must be after start",
    path: ["end"],
  })
  .refine((b) => b.pause_min == null || b.pause_min < hhmm(b.end) - hhmm(b.start), {
    message: "pause_min must be shorter than the session",
    path: ["pause_min"],
  });

/**
 * A programme's published timetable, as typed blocks — irregular schedules are just more
 * blocks (Friday evening + full Saturday + half Sunday = three). `source` is required: the
 * block times are facts about a named business and need the page that states them.
 * `scheduled_hours_ceiling` (derive.ts) sums it as an UPPER BOUND on contact hours.
 */
export const Schedule = strictObject({
  source: z.string(),
  note: z.string().optional(),
  blocks: z.array(ScheduleBlock).min(1, "a schedule needs at least one block"),
});

export const CoherenceSignals = strictObject({
  required_sequence: Quad.optional(),
  required_sequence_note: z.string().optional(),
  single_cohort_intake: Quad.optional(),
  single_cohort_intake_note: z.string().optional(),
  /** Any assessment that spans the parts — continuous-and-cumulative or final.
   *  Measures INTEGRATION (someone judges the whole), not assessment quality;
   *  ten loose module quizzes don't satisfy it, an across-module portfolio does. */
  integrative_assessment: Quad.optional(),
  integrative_assessment_note: z.string().optional(),
  continuous_lead_teacher: Quad.optional(),
  continuous_lead_teacher_note: z.string().optional(),
  modules_sold_separately: Quad.optional(),
  modules_sold_separately_note: z.string().optional(),
  bundle_price_below_sum: Quad.optional(),
  bundle_price_below_sum_note: z.string().optional(),
  source: z.string().optional(),
});

export const Program = strictObject({
  id: slug,
  name: z.string(),
  url: z.string().url().optional(),
  /** Descriptive label for findability — NOT a quality signal (§5). */
  format_label: z.enum(["200", "300", "500", "other", "none"]),
  style_claimed: z.string().optional(),
  /** Normalized style tags (controlled vocab) for filtering — descriptive, NOT
   *  a quality signal. Tag `multistyle` ONLY when the school self-frames that way
   *  or lists >=2 co-equal styles; a program that simply states no style gets
   *  `styles: []` (unknown), never `multistyle` by default. "allround" is DERIVED
   *  (see isMultistyle in dataset.ts), never stored. */
  styles: z
    .array(
      z.enum([
        "vinyasa", "hatha", "ashtanga", "yin", "yang", "kundalini", "iyengar",
        "restorative", "raja", "jnana", "nidra", "multistyle", "own_method", "other",
      ]),
    )
    .optional(),
  accreditation: z.array(Accreditation).default([]),
  delivery: strictObject({
    mode: z.enum(["in_person", "online", "hybrid"]),
    structure: z.enum(["weekends", "evenings", "intensive", "modular", "mixed"]),
    duration_months_min: z.number().positive().optional(),
    duration_months_max: z.number().positive().optional(),
    language: z.enum(["nl", "en", "mixed"]).optional(),
  }),
  prerequisites_claimed: z.string().optional(),
  /**
   * THE GATE, STRUCTURED — because a gate you must BUY changes the price (spec §4.3, v0.9).
   *
   * `prerequisites_claimed` above stays: it is their prose, verbatim-ish, and it is
   * where the gate has always lived. THAT IS THE PROBLEM. de Yogaschool's
   * Docentenopleiding is € 1.530/jaar × 3 = € 4.590, and you may not start it without
   * first completing the Basisopleiding at € 1.590 — a sentence the record ALREADY
   * carried ("Afgeronde Basisopleiding Raja Yoga (1 jaar, €1510) is voorwaarde"), in a
   * string, where no comparison could reach it. The site published € 4.590. Qualifying
   * there costs € 6.180. The Meesteropleiding sits behind the Docentenopleiding, so that
   * path is € 10.770 — also shown as € 4.590.
   *
   * Structure the gate; `totalPathCost` (derive.ts) walks it and derives the path.
   *
   *   `kind: program`    — a purchasable training you must complete FIRST. Either
   *                        `program:` (another Program on THIS record — the school's own
   *                        prior training) or `cost_eur` + `period`/`periods` read off the
   *                        page that prices it.
   *   `kind: experience` — an unpriced gate ("min. 2 jaar praktijk"). A REAL barrier, and
   *                        it must be recordable without euros: it is not free, it is
   *                        unpriceable, and a gate we cannot price is not a gate we may
   *                        silently drop.
   *   `kind: other`      — a qualification obtainable in the market, which THIS SCHOOL DOES
   *                        NOT SELL YOU ("afgeronde RYT200", "200-hour certificate from a
   *                        recognised school"). It is a purchasable gate in the market —
   *                        but not this school's product, and pricing it with THEIR own 200
   *                        would assert a path they never require. `note` says so; no cost.
   *
   * `source` IS REQUIRED, and it is the only required field besides kind/label: what you
   * are FORCED TO BUY is a fact about the price, and a fact about a named business's price
   * needs a page that states it. `price.source` is required by nothing in Zod either — but
   * this one is, because the gate is the half of the price the school does not print in the
   * price box.
   */
  prerequisite: z
    .array(
      strictObject({
        kind: z.enum(["program", "experience", "other"]),
        /** What the school says you must have — short, and theirs, not ours. */
        label: z.string(),
        /** Another Program on THIS record, when the gate is the school's own prior
         *  training. Its own (possibly derived) total is what the path sums — so a
         *  price change on the gate cannot leave a stale copy behind here. */
        program: slug.optional(),
        /** The gate's price where the school prints it and the gate is NOT a Program on
         *  this record (de Yogaschool's Basisopleiding: € 1.590 per lesjaar). `null` =
         *  we could not read it off any artifact — and then the path cost is null, never
         *  guessed. */
        cost_eur: z.number().positive().nullable().optional(),
        /** Same unit vocabulary as `price.period`, and the same default (`total`): a gate
         *  priced per lesjaar is not a gate priced per training. */
        period: PricePeriod.optional(),
        periods: z.number().int().positive().nullable().optional(),
        source: z.string(),
        note: z.string().optional(),
      }),
    )
    .optional(),
  price: Price,
  /** The §5 decomposition. supervised_teaching_practice = the only number
   *  about teaching ability; its emptiness across the market is the finding. */
  hours_claimed: strictObject({
    total: z.number().positive().nullable().optional(),
    contact: z.number().positive().nullable().optional(),
    self_study: z.number().positive().nullable().optional(),
    supervised_teaching_practice: z.number().nonnegative().nullable().optional(),
    /** Do they break the total down AT ALL? (§4.3) */
    breakdown_published: Quad,
    /**
     * Do they publish the CONTACT-HOUR FIGURE SPECIFICALLY — the number
     * `pricePerContactHour` needs (§4.3, §6)?
     *
     * REQUIRED, like `breakdown_published`, because every programme must answer
     * it: a quad we may leave out is a quad that silently defaults, and the
     * default would be a statement about a named business.
     *
     * The two questions come apart in BOTH directions, and the corpus holds both:
     *   - `breakdown_published: yes` + `contact_published: not_published` — three
     *     providers publish a rich breakdown that is not this one: by delivery mode
     *     (yogaeasy: 110u pre-recorded / 30u live / 10u lespraktijk), by subject
     *     (yogic-life ryt200: Asana 100, Anatomie 20, Filosofie 30 …), or as ranges
     *     (yogic-life ryt300: 100–150, 25–40 …). Subject hours are not contact
     *     hours; a range cannot be isolated. We looked; the number is not there.
     *   - `breakdown_published: not_published` + `contact_published: yes` — two
     *     providers publish the contact figure and nothing else to break down
     *     (de-yogaschool-enschede: "120 lesblokken × 3u = 360 contacturen";
     *     pure-yoga: "200 contacturen").
     *
     * One quad for two questions forced the directory to call its most transparent
     * schools either un-investigated (a gap that is OURS, and false) or
     * non-publishers (a finding that is THEIRS, and also false). So the model asks
     * twice — and `pphBlocker` (rules.ts) blocks on THIS field, because the field
     * that stops the derivation is the field we must cite when we say why.
     */
    contact_published: Quad,
    /** The published timetable (spec §4.3, v0.12). Feeds scheduled_hours_ceiling +
     *  hours_disconnect (derive.ts). Absent = we hold no session times; the feature is silent. */
    schedule: Schedule.optional(),
    source: z.string().optional(),
    /** What the provider says about practice/hours when not given as an isolated
     *  number — keeps the §5 nuance the bare numbers would otherwise drop. */
    note: z.string().optional(),
  }),
  group_size_claimed: z
    .object({
      min: z.number().positive().nullable().optional(),
      max: z.number().positive().nullable().optional(),
      source: z.string().optional(),
      note: z.string().optional(),
    })
    .strict()
    .optional(),
  composition: z
    .object({
      type: z.enum(["single_program", "fixed_modular", "free_assembly"]),
      modules: z.array(z.string()).optional(),
    })
    .strict()
    .optional(),
  /** Six checkable signals; coherence is the pattern, never a field (§7). */
  coherence_signals: CoherenceSignals.optional(),
  /** Assessment FORM, recorded for every program (not only modular ones):
   *  continuous/formative assessment demonstrably outperforms a single final
   *  exam — so the form is data. Quad semantics as everywhere: not_published
   *  = they describe no such assessment; unknown = not yet investigated. */
  assessment_described: z
    .object({
      exists: Quad,
      continuous: Quad.optional(),
      final: Quad.optional(),
      quote: z.string().optional(),
    })
    .strict()
    .optional(),
  contract: z
    .object({
      cancellation_published: Quad.optional(),
      refund_published: Quad.optional(),
      min_participants: z
        .object({ clause: Quad, value: z.number().positive().optional() })
        .strict()
        .optional(),
      installments_published: Quad.optional(),
      /** Legal entity that invoices the training — makes VAT structuring visible as fact. */
      invoicing_entity: z.string().optional(),
      source: z.string().optional(),
      note: z.string().optional(),
    })
    .strict()
    .optional(),
  transparency: z
    .object({
      syllabus_published: Quad.optional(),
      hours_breakdown_published: Quad.optional(),
      assessment_criteria_published: Quad.optional(),
      reading_list_published: Quad.optional(),
      teacher_bios_published: Quad.optional(),
      source: z.string().optional(),
    })
    .strict()
    .optional(),
  track_record: z
    .object({
      first_seen_year: Year.nullable().optional(),
      last_confirmed_cohort: YearMonth.optional(),
      cadence_note: z.string().optional(),
      source: z.string().optional(),
      note: z.string().optional(),
    })
    .strict()
    .optional(),
  cohorts: z.array(Cohort).optional(),
  teachers: z
    .array(
      strictObject({
        person_id: z.string(),
        role: z.string().optional(),
        teaches: z.array(z.string()).optional(),
      }),
    )
    .optional(),
  assessment: Assessment.optional(),
  /** Explicit opinion — rendered visibly apart from facts. */
  editorial: z.string().optional(),
});
export type Program = z.infer<typeof Program>;

/* ---------- Provider (spec §4.2) ---------- */

export const Provider = strictObject({
  id: slug,
  /** Publicly known brand name — the canonical identifier throughout. */
  name: z.string(),
  aka: z.array(z.string()).optional(),
  website: z.string().url(),
  status: z.enum(["active", "inactive", "unknown"]),
  locations: z.array(
    strictObject({
      city: z.string().nullable(),
      address: z.string().optional(),
      note: z.string().optional(),
    }),
  ),
  crkbo: strictObject({
    /**
     * Quad. **`no` ONLY after a search that covered the identifier the registration
     * would be HELD under** (§4.11, v0.10) — never from a brand-name miss, never from a
     * "charges BTW" inference. `integrityErrors` enforces it against `searched` below.
     *
     * THE REGISTER IS COMPLETE. OUR SEARCH OF IT IS NOT. Those are different sentences,
     * and this comment used to end by collapsing them — "the register is complete, so
     * non-membership is a real finding" — with the qualifier ("but only when the right
     * keys were searched") trailing behind, in prose, where nothing could check it.
     * de-yogaschool-enschede duly published `registered: no` on the strength of
     * *"naam 'Yogaschool' en website 'yogaschool' → geen treffer"*: a failed lookup,
     * rendered to readers as an established fact about a named business. Its own
     * `legal_name` was "onbekend", so the search that could have justified the finding
     * was not skipped — it was impossible.
     */
    registered: Quad,
    /**
     * WHICH KEYS THE REGISTER WAS ACTUALLY SEARCHED ON (v0.10). Structured, because as
     * prose ("record the searched names in note/source") the rule could not be checked,
     * and so it wasn't.
     *
     * A CRKBO registration is routinely held by a BV, a holding, or the founder
     * personally in the **Docenten** register. So `brand` and `website` misses prove only
     * that the BRAND is not listed under THAT NAME — they can never yield `no`, only
     * `unknown`. `legal_name`/`kvk` is the identifier the registration would be held
     * under, and it is the one that makes a negative finding falsifiable.
     */
    searched: z
      .array(z.enum(["brand", "website", "legal_name", "kvk", "person"]))
      .optional(),
    /** instelling = the organisation is registered; docent = a named individual.
     *  Exemption riding on a registered docent is tied to that person (same
     *  fragility as a personally-held YA registration). */
    register: z.enum(["instelling", "docent"]).optional(),
    /** Registered entity's or person's name — often a BV/holding/person, not the brand. */
    holder: z.string().optional(),
    checked: YearMonth.nullable(),
    source: z.string().optional(),
    note: z.string().optional(),
  }),
  registrations: z.array(Registration).default([]),
  legal: z
    .object({ kvk: z.string().optional(), legal_name: z.string().optional(), note: z.string().optional() })
    .strict()
    .optional(),
  founded_year: z
    .object({ value: Year.nullable(), source: z.string().optional(), note: z.string().optional() })
    .strict()
    .optional(),
  programs: z.array(Program).default([]),
  modules: z.array(Module).default([]),
  claims: z.array(Claim).default([]),
  people: z.array(Person).default([]),
  inquiries: z.array(Inquiry).default([]),
  sources: z.array(Source).min(1, "every record needs at least one source"),
  /** Personal/business relationship between the author and this provider —
   *  rendered prominently on the listing (methodology: onafhankelijkheid). */
  disclosure: z.string().optional(),
  /** Honest about limits: how deep has this record been taken? */
  depth: z.enum(["listed", "reviewed", "assessed"]),
  last_verified: YearMonth,
});
export type Provider = z.infer<typeof Provider>;
