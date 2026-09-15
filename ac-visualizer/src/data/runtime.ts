import { z } from "zod";
import { asPresentation, type Presentation } from "../domain/ac";
import { validateCertificate, type CertificateLimits } from "../domain/certificate";

const generator = z
  .number()
  .int()
  .refine((v) => v === 1 || v === -1 || v === 2 || v === -2);
const word = z.array(generator);
const challengeSchema = z.object({
  challenge_id: z.string().min(1),
  presentation_id: z.string().min(1),
  move_spec_version: z.enum(["ac-r2-v1", "sac-r8-v1"]),
  target_relators: z.array(z.array(z.number().int())),
  status: z.string().nullable(),
  best_length: z.number().int().nonnegative().nullable(),
});
const presentationSchema = z.object({
  presentation_id: z.string().min(1),
  initial_relators: z.tuple([word, word]),
});
const verificationSchema = z
  .object({
    ok: z.boolean().nullable(),
    code: z.string().nullable().optional(),
  })
  .passthrough();
const solutionSchema = z.object({
  challenge_id: z.string().min(1),
  moves: z.array(z.number().int().nonnegative()),
  line_number: z.number().int().positive(),
  file: z.string().min(1),
  provenance: z.string().min(1),
  submission_id: z.string().nullable(),
  verification: verificationSchema,
});
const limitsSchema = z.object({
  max_path_length: z.number().int().nonnegative(),
  max_total_relator_length: z.number().int().nonnegative(),
  max_work: z.number().int().nonnegative(),
});
const metaSchema = z.object({
  schema_version: z.literal(1),
  manifest_hash: z.string().startsWith("sha256:"),
  generated_at: z.string(),
  snapshot_time: z.string().nullable(),
  source_hashes: z.record(z.string(), z.string().startsWith("sha256:")),
  limits: limitsSchema,
});
const challengesFile = z.object({
  schema_version: z.literal(1),
  challenges: z.array(challengeSchema),
});
const presentationsFile = z.object({
  schema_version: z.literal(1),
  presentations: z.array(presentationSchema),
});
const solutionsFile = z.object({
  schema_version: z.literal(1),
  solutions: z.array(solutionSchema),
});

export interface KnownRoute {
  readonly moves: readonly number[];
  readonly file: string;
  readonly provenance: string;
  readonly submissionId: string | null;
  readonly verification: z.infer<typeof verificationSchema>;
}
export interface Challenge {
  readonly id: string;
  readonly presentation: Presentation;
  readonly moveSpecVersion: "ac-r2-v1" | "sac-r8-v1";
  readonly targetRelators: readonly (readonly number[])[];
  readonly status: string | null;
  readonly bestLength: number | null;
  readonly knownRoutes: readonly KnownRoute[];
  readonly locallySolved: boolean;
  readonly localBestLength: number | null;
}
export type ChallengeKind = "all" | "local" | "ac" | "sac";
export type SolveFilter = "all" | "solved" | "unsolved";
export type LocalSolutionFilter = "all" | "yes" | "no";
export type ChallengeSort = "number" | "remote" | "local";
export interface ChallengeQuery {
  readonly text?: string;
  readonly kind?: ChallengeKind;
  readonly solved?: SolveFilter;
  readonly local?: LocalSolutionFilter;
  readonly sort?: ChallengeSort;
  readonly direction?: "asc" | "desc";
}

export class Dataset {
  readonly meta: {
    readonly manifestHash: string;
    readonly generatedAt: string;
    readonly snapshotTime: string | null;
    readonly limits: CertificateLimits;
  };
  readonly #challenges: readonly Challenge[];
  readonly #byId: ReadonlyMap<string, Challenge>;

  constructor(
    rawChallenges: unknown,
    rawPresentations: unknown,
    rawSolutions: unknown,
    rawMeta: unknown,
  ) {
    const challengeRecords = challengesFile.parse(rawChallenges).challenges;
    const presentationRecords = presentationsFile.parse(rawPresentations).presentations;
    const solutionRecords = solutionsFile.parse(rawSolutions).solutions;
    const meta = metaSchema.parse(rawMeta);
    const presentations = new Map<string, Presentation>();
    for (const record of presentationRecords) {
      if (presentations.has(record.presentation_id))
        throw new Error(`duplicate presentation: ${record.presentation_id}`);
      presentations.set(record.presentation_id, asPresentation(record.initial_relators));
    }
    const records = new Map(challengeRecords.map((record) => [record.challenge_id, record]));
    if (records.size !== challengeRecords.length) throw new Error("duplicate challenge id");
    const routes = new Map<string, KnownRoute[]>();
    for (const solution of solutionRecords) {
      const challenge = records.get(solution.challenge_id);
      if (!challenge)
        throw new Error(`solution references unknown challenge: ${solution.challenge_id}`);
      const initial = presentations.get(challenge.presentation_id);
      if (!initial)
        throw new Error(`challenge references missing presentation: ${challenge.presentation_id}`);
      if (
        challenge.move_spec_version === "ac-r2-v1" &&
        solution.verification.ok === true &&
        !validateCertificate(initial, solution.moves, meta.limits).ok
      )
        throw new Error(`invalid verified solution: ${solution.file}:${solution.line_number}`);
      const list = routes.get(solution.challenge_id) ?? [];
      list.push({
        moves: solution.moves,
        file: solution.file,
        provenance: solution.provenance,
        submissionId: solution.submission_id,
        verification: solution.verification,
      });
      routes.set(solution.challenge_id, list);
    }
    this.#challenges = challengeRecords.map((record) => {
      const presentation = presentations.get(record.presentation_id);
      if (!presentation)
        throw new Error(`challenge references missing presentation: ${record.presentation_id}`);
      const knownRoutes = routes.get(record.challenge_id) ?? [];
      return {
        id: record.challenge_id,
        presentation,
        moveSpecVersion: record.move_spec_version,
        targetRelators: record.target_relators,
        status: record.status,
        bestLength: record.best_length,
        knownRoutes,
        locallySolved: knownRoutes.some((route) => route.verification.ok === true),
        localBestLength: knownRoutes
          .filter((route) => route.verification.ok === true)
          .reduce<number | null>(
            (best, route) =>
              best == null || route.moves.length < best ? route.moves.length : best,
            null,
          ),
      };
    });
    this.#byId = new Map(this.#challenges.map((challenge) => [challenge.id, challenge]));
    this.meta = {
      manifestHash: meta.manifest_hash,
      generatedAt: meta.generated_at,
      snapshotTime: meta.snapshot_time,
      limits: meta.limits,
    };
  }

  get size() {
    return this.#challenges.length;
  }
  challenge(id: string) {
    return this.#byId.get(id);
  }
  find(query: ChallengeQuery = {}) {
    const {
      text = "",
      kind = "all",
      solved = "all",
      local = "all",
      sort = "number",
      direction = "asc",
    } = query;
    const needle = text.trim().toLowerCase();
    const filtered = this.#challenges.filter(
      (challenge) =>
        (!needle || challenge.id.includes(needle)) &&
        (kind === "all" ||
          (kind === "local" && challenge.locallySolved) ||
          (kind === "ac" && challenge.moveSpecVersion === "ac-r2-v1") ||
          (kind === "sac" && challenge.moveSpecVersion === "sac-r8-v1")) &&
        (solved === "all" || (solved === "solved") === (challenge.status === "solved")) &&
        (local === "all" || (local === "yes") === challenge.locallySolved),
    );
    const number = (challenge: Challenge) => Number(challenge.id.match(/\d+$/)?.[0] ?? 0);
    const value = (challenge: Challenge) =>
      sort === "remote"
        ? challenge.bestLength
        : sort === "local"
          ? challenge.localBestLength
          : number(challenge);
    return filtered.sort((left, right) => {
      const a = value(left),
        b = value(right);
      if (a == null && b != null) return 1;
      if (a != null && b == null) return -1;
      const compared = (a ?? 0) - (b ?? 0) || left.id.localeCompare(right.id);
      return direction === "asc" ? compared : -compared;
    });
  }
}

async function json(response: Response) {
  if (!response.ok) throw new Error(`dataset request failed: ${response.status}`);
  return response.json();
}
export async function loadData(fetcher: typeof fetch = fetch) {
  const [challenges, presentations, solutions, meta] = await Promise.all([
    fetcher("./challenges.json").then(json),
    fetcher("./presentations.json").then(json),
    fetcher("./solutions.json").then(json),
    fetcher("./dataset-meta.json").then(json),
  ]);
  return new Dataset(challenges, presentations, solutions, meta);
}
