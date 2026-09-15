import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { asPresentation } from "../src/domain/ac";
import { parseCertificateTxt, validateCertificate } from "../src/domain/certificate";

const HERE = dirname(fileURLToPath(import.meta.url)),
  VIEWER = resolve(HERE, ".."),
  ROOT = resolve(VIEWER, ".."),
  DATA = join(VIEWER, "data"),
  SNAPSHOT = join(VIEWER, "snapshots/status.json");
const args = new Set(process.argv.slice(2)),
  check = args.has("--check"),
  refresh = args.has("--refresh-status");
const sha = (b: string | Buffer) => `sha256:${createHash("sha256").update(b).digest("hex")}`;
const json = (x: unknown) => `${JSON.stringify(x)}\n`;
const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
      .join(",")}}`;
  return JSON.stringify(value);
};
const sourcePaths = [
  "competition/tools/verifier/data/manifest.json",
  "competition/tools/verifier/data/move_spec.json",
  "competition/tools/verifier/data/stable_move_spec.json",
  "competition/examples/training_manifest.json",
  "competition/examples/training_424.json",
  "solutions/discovery/manifest.json",
  "ac-visualizer/snapshots/status.json",
];

const Snapshot = z.object({
  schema_version: z.literal(1),
  refreshed_at: z.string().nullable(),
  items: z.array(
    z
      .object({
        challenge_id: z.string(),
        status: z.string().optional(),
        best_length: z.number().int().nonnegative().nullable().optional(),
      })
      .passthrough(),
  ),
});
async function refreshStatus() {
  const key = process.env.SAIR_API_KEY;
  if (!key) throw new Error("SAIR_API_KEY is required for --refresh-status");
  const items: unknown[] = [];
  for (const problem of ["ac", "stable_ac"]) {
    const response = await fetch(
      `https://api.sair.foundation/api/public/v1/competitions/acc/discoveries/snapshot?problem=${problem}`,
      { headers: { Authorization: `Bearer ${key}`, "User-Agent": "acc-route-workbench/1.0" } },
    );
    if (!response.ok) throw new Error(`SAIR snapshot refresh failed (${response.status})`);
    const body = (await response.json()) as { data?: { items?: unknown[] } };
    if (!Array.isArray(body.data?.items))
      throw new Error("SAIR snapshot response has no data.items");
    items.push(...body.data.items);
  }
  const normalized = items
    .map((raw: any) => ({
      challenge_id: String(raw.challengeId ?? raw.challenge_id),
      status: String(raw.status ?? "unknown"),
      best_length: Number.isInteger(raw.currentBestLength ?? raw.bestLength ?? raw.best_length)
        ? Number(raw.currentBestLength ?? raw.bestLength ?? raw.best_length)
        : null,
    }))
    .sort((a, b) => a.challenge_id.localeCompare(b.challenge_id));
  const next = { schema_version: 1, refreshed_at: new Date().toISOString(), items: normalized };
  Snapshot.parse(next);
  const temp = `${SNAPSHOT}.tmp-${process.pid}`;
  await writeFile(temp, json(next));
  await rename(temp, SNAPSHOT);
}
function verify(initial: number[][], moves: unknown, limits: any) {
  const result = validateCertificate(
    asPresentation(initial as [number[], number[]]),
    moves,
    limits,
  );
  if (result.code === "E_MALFORMED" || result.code === "E_PATH_TOO_LONG")
    return { ok: false, code: result.code };
  if (
    result.code === "E_BAD_MOVE_ID" ||
    result.code === "E_LENGTH_LIMIT" ||
    result.code === "E_WORK_BUDGET"
  )
    return { ok: false, code: result.code, move_index: result.moveIndex };
  return {
    ok: result.ok,
    code: result.code ?? null,
    length: result.length,
    peak_total_relator_length: result.peak,
    work: result.work,
  };
}
async function build(outDir: string) {
  const manifest = await readJson(join(ROOT, sourcePaths[0])),
    trainingManifest = await readJson(join(ROOT, sourcePaths[3])),
    trainingRaw = await readJson(join(ROOT, sourcePaths[4])),
    registry = await readJson(join(ROOT, sourcePaths[5])),
    snapshot = Snapshot.parse(await readJson(SNAPSHOT));
  if (manifest.challenge_count !== 20230 || manifest.presentation_count !== 10115)
    throw new Error("official manifest count drift");
  const computedManifestHash = sha(
    JSON.stringify(manifest.challenges.map((x: any) => x.instance_hash).sort()),
  );
  if (computedManifestHash !== manifest.manifest_hash)
    throw new Error("official manifest hash mismatch");
  for (const entry of manifest.move_specs) {
    const spec = await readJson(join(ROOT, `competition/tools/verifier/data/${entry.file}`));
    if (
      spec.move_spec_version !== entry.move_spec_version ||
      spec.move_spec_hash !== entry.move_spec_hash
    )
      throw new Error(`move spec header mismatch: ${entry.move_spec_version}`);
    if (sha(canonical(spec.moves)) !== entry.move_spec_hash)
      throw new Error(`move spec hash mismatch: ${entry.move_spec_version}`);
  }
  const bySuffix = new Map<string, any>(),
    challenges: any[] = [];
  for (const c of manifest.challenges) {
    const suffix = c.challenge_id.replace(/^(s?ac)-/, "");
    const prior = bySuffix.get(suffix);
    if (prior && JSON.stringify(prior.initial_relators) !== JSON.stringify(c.initial_relators))
      throw new Error(`AC/Stable presentation mismatch: ${suffix}`);
    if (!prior)
      bySuffix.set(suffix, { presentation_id: suffix, initial_relators: c.initial_relators });
    challenges.push({
      challenge_id: c.challenge_id,
      presentation_id: suffix,
      move_spec_version: c.move_spec_version,
      target_relators: c.target_relators,
      status: null,
      best_length: null,
    });
  }
  const status = new Map(snapshot.items.map((x) => [x.challenge_id, x]));
  for (const c of challenges) {
    const s = status.get(c.challenge_id);
    if (s) {
      c.status = s.status ?? null;
      c.best_length = s.best_length ?? null;
    }
  }
  const training = trainingRaw.instances.map((x: any) => ({
    challenge_id: x.training_id,
    initial_relators: x.initial_relators,
    moves: x.moves,
    length: x.length,
    verification: verify(x.initial_relators, x.moves, trainingManifest.limits),
  }));
  if (training.length !== 424 || training.some((x: any) => !x.verification.ok))
    throw new Error("training certificate verification failed");
  const registered = new Map<string, string>(
    registry.submissions.map((x: any) => [x.file, x.submission_id]),
  );
  for (const file of registered.keys())
    if (basename(file) !== file || !file.endsWith(".txt"))
      throw new Error(`invalid provenance path: ${file}`);
  const dir = join(ROOT, "solutions/discovery"),
    files = (await readdir(dir)).filter((x) => x.endsWith(".txt")).sort(),
    known = new Map<string, any>(manifest.challenges.map((x: any) => [x.challenge_id, x])),
    solutions: any[] = [];
  for (const file of files) {
    const parsed = parseCertificateTxt(await readFile(join(dir, file), "utf8"));
    if (!parsed.ok)
      throw new Error(`${file}:${parsed.lineNumber ?? 1}: ${parsed.detail ?? parsed.code}`);
    for (const rec of parsed.records) {
      const challenge = known.get(rec.challengeId);
      if (!challenge)
        throw new Error(`${file}:${rec.lineNumber}: unknown challenge ${rec.challengeId}`);
      solutions.push({
        challenge_id: rec.challengeId,
        moves: rec.moves,
        line_number: rec.lineNumber,
        file,
        provenance: registered.has(file) ? "sair-submission" : "local-unregistered",
        submission_id: registered.get(file) ?? null,
        verification:
          challenge.move_spec_version === "ac-r2-v1"
            ? verify(challenge.initial_relators, rec.moves, manifest.limits)
            : { ok: null, code: "STABLE_METADATA_ONLY" },
      });
    }
  }
  for (const file of registered.keys())
    if (!files.includes(file as string))
      throw new Error(`provenance registry references missing file: ${file}`);
  const sources: Record<string, string> = {};
  for (const p of sourcePaths) sources[p] = sha(await readFile(join(ROOT, p)));
  for (const file of files) {
    const path = `solutions/discovery/${file}`;
    sources[path] = sha(await readFile(join(ROOT, path)));
  }
  let generatedAt = new Date().toISOString();
  try {
    const old = await readJson(join(DATA, "dataset-meta.json"));
    if (JSON.stringify(old.source_hashes) === JSON.stringify(sources))
      generatedAt = old.generated_at;
  } catch {}
  const acSpec = await readJson(join(ROOT, "competition/tools/verifier/data/move_spec.json"));
  const moveSpecs = {
    schema_version: 1,
    move_specs: manifest.move_specs.map((x: any) => ({
      ...x,
      moves: x.move_spec_version === "ac-r2-v1" ? acSpec.moves : undefined,
    })),
  };
  const outputs: { [name: string]: unknown } = {
    "dataset-meta.json": {
      schema_version: 1,
      manifest_hash: manifest.manifest_hash,
      generated_at: generatedAt,
      snapshot_time: snapshot.refreshed_at,
      source_hashes: sources,
      limits: manifest.limits,
    },
    "presentations.json": { schema_version: 1, presentations: [...bySuffix.values()] },
    "challenges.json": { schema_version: 1, challenges },
    "training.json": { schema_version: 1, training },
    "solutions.json": { schema_version: 1, solutions },
    "move-specs.json": moveSpecs,
  };
  await mkdir(outDir, { recursive: true });
  for (const [name, value] of Object.entries(outputs))
    await writeFile(join(outDir, name), json(value));
}
async function equalDirs(a: string, b: string) {
  const names = (await readdir(a)).sort(),
    other = (await readdir(b)).sort();
  if (JSON.stringify(names) !== JSON.stringify(other)) return false;
  for (const n of names)
    if (!(await readFile(join(a, n))).equals(await readFile(join(b, n)))) return false;
  return true;
}
async function main() {
  if (refresh) await refreshStatus();
  const temp = await mkdtemp(join(tmpdir(), "acc-data-"));
  try {
    await build(temp);
    if (check) {
      if (!(await equalDirs(temp, DATA)))
        throw new Error("generated data drift; run pnpm data:prepare");
      return;
    }
    const backup = `${DATA}.old-${process.pid}`;
    try {
      await stat(DATA);
      await rename(DATA, backup);
    } catch {}
    await rename(temp, DATA);
    await rm(backup, { recursive: true, force: true });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`prepare-data: ${message}\n`);
  process.exitCode = 1;
});
