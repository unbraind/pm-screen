import { z } from 'zod';
import { DigestSchema, KeySchema, SourceRefSchema, digest, parse, textSchema } from './schema.ts';
import { insist } from './errors.ts';
import { firstPass, policySha256, sourceCompleteness } from './tracker-frame.ts';

const vote = z.enum(['met', 'not_met', 'unknown']);
const decision = z.strictObject({ candidate: KeySchema, inclusion: vote, exclusion: vote });
const provenance = z.strictObject({
  author: KeySchema,
  record: SourceRefSchema.options[1],
  policy_sha256: z.literal(policySha256),
});
const approval = provenance.extend({ role: z.literal('maintainer') });
const assessment = decision.extend({ source_sha256: DigestSchema, reason: textSchema(400) });
const secondPass = provenance.extend({
  independently_prepared: z.literal(true),
  assessments: z.array(assessment).length(firstPass.length),
});
const adjudication = provenance.extend({
  second_pass_digest: DigestSchema,
  decisions: z.array(decision.extend({ rationale: textSchema(400) })).min(1).max(firstPass.length),
});

/** Attributed external records for the frozen 80-item public tracker frame. */
export const TrackerReviewInputSchema = z.strictObject({
  protocol_approval: approval.nullable(),
  second_pass: secondPass.nullable(),
  adjudication: adjudication.nullable(),
});

/** Submitted evidence is supplied by the caller and never fetched or authenticated. */
export type TrackerReviewInput = z.input<typeof TrackerReviewInputSchema>;

/** Evidence supplied for publication with the original public tracker corpus. */
const published: TrackerReviewInput = { protocol_approval: null, second_pass: null, adjudication: null };

const comparisons = z.strictObject({
  compared: z.number().int().positive(),
  agreed: z.number().int().nonnegative(),
  disagreed: z.array(KeySchema),
  awaiting_adjudication: z.array(KeySchema),
});

/** Read-only public-frame receipt with explicit absence of each external record. */
export const TrackerReviewReportSchema = z.strictObject({
  owner_id: z.null(), revision: DigestSchema, frame: z.literal('tracker-items'),
  candidates: z.number().int().positive(), policy_sha256: z.literal(policySha256),
  source_completeness: z.literal(sourceCompleteness),
  evidence_origin: z.enum(['published', 'caller_supplied']),
  protocol_approval: approval.nullable(),
  second_pass: provenance.extend({ digest: DigestSchema }).nullable(),
  reviewer_agreement: comparisons.nullable(),
  adjudication: provenance.extend({ decisions: z.array(decision) }).nullable(),
});

/** Compare complete, source-bound vectors before applying separately attributed adjudications. */
export function reviewTrackerFrame(raw?: TrackerReviewInput): z.infer<typeof TrackerReviewReportSchema> {
  const { protocol_approval, second_pass, adjudication } = parse(TrackerReviewInputSchema, raw === undefined ? published : raw);
  const base = {
    owner_id: null, revision: digest({ protocol_approval, second_pass, adjudication }),
    source_completeness: sourceCompleteness, frame: 'tracker-items', candidates: firstPass.length, policy_sha256: policySha256, protocol_approval,
    evidence_origin: raw === undefined ? 'published' : 'caller_supplied',
  } as const;
  if (second_pass === null) {
    insist(adjudication === null, 'invalid_input', 'Adjudication needs a second assessment');
    return { ...base, second_pass: null, reviewer_agreement: null, adjudication: null };
  }

  insist(second_pass.author.toLowerCase() !== 'codex-agent', 'invalid_input', 'The first recorder cannot supply an independent second pass');
  const submitted = new Map(second_pass.assessments.map(row => [row.candidate, row]));
  const disagreed: string[] = [];
  const ordered = firstPass.map(([candidate, source, inclusion, exclusion]) => {
    const row = submitted.get(candidate);
    insist(row?.source_sha256 === source, 'invalid_input', 'Each frozen candidate and its source digest must occur exactly once');
    if (row.inclusion !== inclusion || row.exclusion !== exclusion) disagreed.push(candidate);
    return row;
  });
  const passDigest = digest({ ...second_pass, assessments: ordered });
  const awaiting = new Set(disagreed);
  let resolved: z.infer<typeof TrackerReviewReportSchema>['adjudication'] = null;
  if (adjudication !== null) {
    insist(adjudication.second_pass_digest === passDigest, 'invalid_input', 'Adjudication refers to a different assessment');
    const decisions = adjudication.decisions.map(({ candidate, inclusion, exclusion }) => {
      insist(awaiting.delete(candidate), 'invalid_input', 'Only a distinct disputed candidate can be adjudicated');
      return { candidate, inclusion, exclusion };
    });
    resolved = { author: adjudication.author, record: adjudication.record, policy_sha256: policySha256, decisions };
  }
  return {
    ...base,
    second_pass: { author: second_pass.author, record: second_pass.record, policy_sha256: policySha256, digest: passDigest },
    reviewer_agreement: { compared: ordered.length, agreed: ordered.length - disagreed.length, disagreed, awaiting_adjudication: [...awaiting] },
    adjudication: resolved,
  };
}
