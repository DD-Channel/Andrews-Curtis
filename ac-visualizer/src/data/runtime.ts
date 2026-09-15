import { z } from "zod";

const challengeSchema = z.object({
  challenge_id: z.string(),
  presentation_id: z.string(),
  move_spec_version: z.string(),
  target_relators: z.array(z.array(z.number())),
  status: z.string().nullable(),
  best_length: z.number().nullable(),
});
const presentationSchema = z.object({
  presentation_id: z.string(),
  initial_relators: z.tuple([z.array(z.number()), z.array(z.number())]),
});
const solutionSchema = z
  .object({
    challenge_id: z.string(),
    moves: z.array(z.number()).or(z.unknown()),
    file: z.string(),
    provenance: z.string(),
    submission_id: z.string().nullable(),
    verification: z.object({ ok: z.boolean().nullable() }).passthrough(),
  })
  .passthrough();

export type Challenge = z.infer<typeof challengeSchema>;
export type PreparedSolution = z.infer<typeof solutionSchema>;

// Vite publishes only ac-visualizer/data/ at the site root.
export async function loadData() {
  const [c, p, s, m] = await Promise.all([
    fetch("./challenges.json").then((r) => r.json()),
    fetch("./presentations.json").then((r) => r.json()),
    fetch("./solutions.json").then((r) => r.json()),
    fetch("./dataset-meta.json").then((r) => r.json()),
  ]);
  return {
    challenges: z.array(challengeSchema).parse(c.challenges),
    presentations: new Map(
      z
        .array(presentationSchema)
        .parse(p.presentations)
        .map((x) => [x.presentation_id, x.initial_relators]),
    ),
    solutions: z.array(solutionSchema).parse(s.solutions),
    meta: m,
  };
}
