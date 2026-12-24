import { wire } from '../../dist/src/output.js';
import type { fitEnvelope, FullPacket } from '../../dist/index.js';
import { formats } from './packet.ts';
import type { Format } from './packet.ts';

export const legacyByteGroupOrder = ['envelope', 'protocol', 'source_identity', 'decisions_reasons_and_audit_payload', 'receipts', 'digests', 'continuation'] as const;

/** UTF-8 bytes and the repository's byte-based estimate for a complete stream. */
export function measureBytes(pageBytes: number[]) {
  const bytes = pageBytes.reduce((sum, length) => sum + length, 0);
  return { bytes, estimated_tokens: Math.ceil(bytes / 4), pages: pageBytes.length, largest_page_estimated_tokens: Math.ceil(Math.max(...pageBytes) / 4) };
}

/** Measure identical page boundaries in both final formats. */
export function measureStream(texts: Record<Format, string[]>) {
  return {
    json: measureBytes(texts.json.map(text => Buffer.byteLength(text))),
    toon: measureBytes(texts.toon.map(text => Buffer.byteLength(text))),
  };
}

/** Attribute legacy bytes by cumulative serialization so groups sum exactly. */
export function legacyByteGroups(fitted: ReturnType<typeof fitEnvelope>) {
  const { next_cursor, receipt, output_fit, data, ...envelope } = fitted;
  const { report, rows, next_cursor: innerCursor, returned, omitted, remaining, total, ...identity } = data as FullPacket;
  const { question, protocol, reviewer_slots, scope_description, receipt: domain, ...counts } = report;
  const { population_digest: _population, protocol_digest: _protocol, source_manifest_digest: _sources, ...conservation } = domain;
  const context = { question, protocol, reviewer_slots, scope_description };
  const sources = rows.map(({ entry, decision }) => ({ entry, decision: { candidate: decision.candidate } }));
  const reasons = rows.map(({ entry, decision }) => ({
    entry, decision: { ...decision, assessments: decision.assessments.map(({ assessment_digest: _assessment, source_digest: _source, protocol_digest: _pin, previous_digest: _previous, ...rest }) => rest) },
  }));
  const stages = [
    { ...envelope, data: identity },
    { ...envelope, data: { ...identity, report: context } },
    { ...envelope, data: { ...identity, report: context, rows: sources } },
    { ...envelope, data: { ...identity, report: context, rows: reasons } },
    { ...envelope, receipt, output_fit, data: { ...identity, report: { ...context, ...counts, receipt: conservation }, rows: reasons } },
    { ...envelope, receipt, output_fit, data: { ...identity, report: { ...context, ...counts, receipt: domain }, rows } },
    { ...envelope, next_cursor, receipt, output_fit, data: { ...identity, report, rows, next_cursor: innerCursor, returned, omitted, remaining, total } },
  ];
  return formats.map(format => {
    const sizes = stages.map(stage => Buffer.byteLength(wire(stage, format)));
    return sizes.map((bytes, i) => bytes - (sizes[i - 1] ?? 0));
  });
}
