import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { asPresentation } from "../src/domain/ac";
import { validateCertificate } from "../src/domain/certificate";

const golden = JSON.parse(
  readFileSync(resolve("../competition/tools/verifier/data/golden_vectors.json"), "utf8"),
);

describe("AC certificate official golden vectors", () => {
  const vectors = golden.verify_vectors.filter((vector: any) => {
    const challenge = golden.challenges[vector.challenge_id];
    return challenge?.move_spec_version === "ac-r2-v1";
  });
  for (const vector of vectors) {
    it(vector.name, () => {
      const challenge = golden.challenges[vector.challenge_id];
      const result = validateCertificate(
        asPresentation(challenge.initial_relators),
        vector.moves,
        vector.limits ?? golden.default_limits,
        vector.move_spec_version ?? challenge.move_spec_version,
      );
      const actual = {
        ok: result.ok,
        ...(result.code ? { code: result.code } : {}),
        move_index: result.moveIndex,
        length: result.length,
        peak_total_relator_length: result.peak,
        work: result.work,
        path_length: result.length,
        expected: result.expected,
      };
      for (const [key, value] of Object.entries(vector.expected)) {
        if (key !== "certificate_hash" && key !== "move" && key !== "final_shape")
          expect(actual[key as keyof typeof actual]).toEqual(value);
      }
    });
  }
});
