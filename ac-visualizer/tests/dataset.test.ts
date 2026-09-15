import { describe, expect, it } from "vitest";
import { Dataset } from "../src/data/runtime";

const challenge = {
  schema_version: 1,
  challenges: [
    {
      challenge_id: "ac-a",
      presentation_id: "p",
      move_spec_version: "ac-r2-v1",
      target_relators: [[1], [2]],
      status: null,
      best_length: null,
    },
  ],
};
const presentations = {
  schema_version: 1,
  presentations: [{ presentation_id: "p", initial_relators: [[1], [2]] }],
};
const solutions = {
  schema_version: 1,
  solutions: [
    {
      challenge_id: "ac-a",
      moves: [],
      line_number: 1,
      file: "a.txt",
      provenance: "local",
      submission_id: null,
      verification: { ok: true, code: null },
    },
  ],
};
const meta = {
  schema_version: 1,
  manifest_hash: "sha256:x",
  generated_at: "now",
  snapshot_time: null,
  source_hashes: { x: "sha256:y" },
  limits: { max_path_length: 10, max_total_relator_length: 10, max_work: 100 },
};

describe("runtime dataset", () => {
  it("normalizes joins and builds query indexes", () => {
    const dataset = new Dataset(challenge, presentations, solutions, meta);
    expect(dataset.challenge("ac-a")).toMatchObject({
      id: "ac-a",
      locallySolved: true,
      knownRoutes: [{ file: "a.txt" }],
    });
    expect(dataset.find({ text: "AC-A", local: "yes" }).map((entry) => entry.id)).toEqual(["ac-a"]);
    expect(dataset.find({ kind: "sac" })).toEqual([]);
    expect(dataset.challenge("ac-a")?.localBestLength).toBe(0);
  });
  it("rejects bad meta and generators", () => {
    expect(
      () => new Dataset(challenge, presentations, solutions, { ...meta, schema_version: 2 }),
    ).toThrow();
    expect(
      () =>
        new Dataset(
          challenge,
          {
            ...presentations,
            presentations: [{ presentation_id: "p", initial_relators: [[3], [2]] }],
          },
          solutions,
          meta,
        ),
    ).toThrow();
  });
  it("rejects missing references and invalid verified solutions", () => {
    expect(
      () =>
        new Dataset(
          {
            ...challenge,
            challenges: [{ ...challenge.challenges[0], presentation_id: "missing" }],
          },
          presentations,
          { schema_version: 1, solutions: [] },
          meta,
        ),
    ).toThrow("missing presentation");
    expect(
      () =>
        new Dataset(
          challenge,
          presentations,
          { ...solutions, solutions: [{ ...solutions.solutions[0], moves: [0] }] },
          meta,
        ),
    ).toThrow("invalid verified solution");
  });
});
