use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{File, OpenOptions};
use std::io::{BufWriter, Write};
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering as AtomicOrdering};
use std::sync::mpsc;
use std::time::Duration;

use acc_bfs::hybrid::{
    HybridConfig, HybridOptions, SearchMode, TargetBallBoundary, TargetBallPolicy,
    build_target_ball, hybrid_beam_with_target,
};
use acc_bfs::shorten::shorten_path;
use acc_bfs::target_table::TargetTable;
use acc_bfs::{Limits, State, StopReason, bidirectional_bfs, replay};
use serde::{Deserialize, Serialize};

const DEFAULT_TARGET_BALL_DEPTH: u8 = 7;

#[derive(Deserialize)]
struct Manifest {
    manifest_hash: String,
    challenges: Vec<Challenge>,
}
#[derive(Clone, Deserialize)]
struct Challenge {
    challenge_id: String,
    move_spec_version: String,
    initial_relators: [Vec<i8>; 2],
}
#[derive(Clone)]
struct Stage {
    name: &'static str,
    beam: usize,
    depth: u16,
    max_word: usize,
    restarts: u16,
    target_depth: Option<u8>,
    target_boundary: TargetBallBoundary,
}
struct Args {
    manifest: String,
    ids: Vec<String>,
    output: String,
    jsonl: Option<String>,
    algorithm: String,
    mode: String,
    preset: Option<String>,
    max_depth: u16,
    max_expanded: u64,
    max_total_length: usize,
    time_limit: Option<f64>,
    beam_width: Option<usize>,
    macro_depth: Option<u16>,
    max_word_length: Option<usize>,
    restarts: Option<u16>,
    seed: u64,
    target_ball_depth: Option<u8>,
    target_ball_max_word_length: TargetBallBoundary,
    target_ball_cache: Option<PathBuf>,
    shorten_window: usize,
    checkpoint_dir: Option<PathBuf>,
    resume: bool,
    emit_sac: bool,
    jobs: usize,
}
fn value(args: &[String], index: &mut usize, option: &str) -> String {
    *index += 1;
    args.get(*index)
        .unwrap_or_else(|| panic!("{option} needs a value"))
        .clone()
}
fn parse_args() -> Args {
    let raw: Vec<String> = std::env::args().collect();
    let mut a = Args {
        manifest: String::new(),
        ids: vec![],
        output: String::new(),
        jsonl: None,
        algorithm: "exact-bfs".into(),
        mode: "target".into(),
        preset: None,
        max_depth: 12,
        max_expanded: 10_000_000,
        max_total_length: 10_000,
        time_limit: None,
        beam_width: None,
        macro_depth: None,
        max_word_length: None,
        restarts: None,
        seed: 0,
        target_ball_depth: None,
        target_ball_max_word_length: TargetBallBoundary::Complete,
        target_ball_cache: None,
        shorten_window: 12,
        checkpoint_dir: None,
        resume: false,
        emit_sac: false,
        jobs: 1,
    };
    let mut i = 1;
    while i < raw.len() {
        match raw[i].as_str() {
            "--manifest" => a.manifest = value(&raw, &mut i, "--manifest"),
            "--id" => a.ids.push(value(&raw, &mut i, "--id")),
            "--output" => a.output = value(&raw, &mut i, "--output"),
            "--jsonl" => a.jsonl = Some(value(&raw, &mut i, "--jsonl")),
            "--algorithm" => a.algorithm = value(&raw, &mut i, "--algorithm"),
            "--mode" => a.mode = value(&raw, &mut i, "--mode"),
            "--preset" => a.preset = Some(value(&raw, &mut i, "--preset")),
            "--max-depth" => a.max_depth = value(&raw, &mut i, "--max-depth").parse().unwrap(),
            "--max-expanded" => {
                a.max_expanded = value(&raw, &mut i, "--max-expanded").parse().unwrap()
            }
            "--max-total-length" => {
                a.max_total_length = value(&raw, &mut i, "--max-total-length").parse().unwrap()
            }
            "--time-limit" => {
                a.time_limit = Some(value(&raw, &mut i, "--time-limit").parse().unwrap())
            }
            "--beam-width" => {
                a.beam_width = Some(value(&raw, &mut i, "--beam-width").parse().unwrap())
            }
            "--macro-depth" => {
                a.macro_depth = Some(value(&raw, &mut i, "--macro-depth").parse().unwrap())
            }
            "--max-word-length" => {
                a.max_word_length = Some(value(&raw, &mut i, "--max-word-length").parse().unwrap())
            }
            "--restarts" => a.restarts = Some(value(&raw, &mut i, "--restarts").parse().unwrap()),
            "--seed" => a.seed = value(&raw, &mut i, "--seed").parse().unwrap(),
            "--target-ball-depth" => {
                a.target_ball_depth =
                    Some(value(&raw, &mut i, "--target-ball-depth").parse().unwrap())
            }
            "--target-ball-max-word-length" => {
                let raw = value(&raw, &mut i, "--target-ball-max-word-length");
                a.target_ball_max_word_length = if raw == "auto" {
                    TargetBallBoundary::Complete
                } else {
                    TargetBallBoundary::Explicit(raw.parse().unwrap())
                };
            }
            "--target-ball-cache" => {
                a.target_ball_cache = Some(value(&raw, &mut i, "--target-ball-cache").into())
            }
            "--shorten-window" => {
                a.shorten_window = value(&raw, &mut i, "--shorten-window").parse().unwrap()
            }
            "--checkpoint-dir" => {
                a.checkpoint_dir = Some(value(&raw, &mut i, "--checkpoint-dir").into())
            }
            "--resume" => a.resume = true,
            "--emit-sac" => a.emit_sac = true,
            "--jobs" => a.jobs = value(&raw, &mut i, "--jobs").parse().unwrap(),
            option => panic!("unknown option: {option}"),
        }
        i += 1;
    }
    if a.manifest.is_empty() || a.output.is_empty() || a.ids.is_empty() {
        panic!("required: --manifest FILE --id ID [--id ID...] --output FILE");
    }
    if !["exact-bfs", "hybrid-beam"].contains(&a.algorithm.as_str()) {
        panic!("--algorithm must be exact-bfs or hybrid-beam");
    }
    if !["target", "find-any"].contains(&a.mode.as_str()) {
        panic!("--mode must be target or find-any");
    }
    if a.algorithm == "exact-bfs" && a.mode == "find-any" {
        panic!("--mode find-any requires --algorithm hybrid-beam");
    }
    if a.preset.as_deref().is_some_and(|p| p != "coverage-100") {
        panic!("unknown preset");
    }
    if a.resume && a.checkpoint_dir.is_none() {
        panic!("--resume requires --checkpoint-dir");
    }
    if a.jobs == 0 {
        panic!("--jobs must be at least 1");
    }
    a
}
fn stages(a: &Args) -> Vec<Stage> {
    let find_any = a.mode == "find-any";
    if a.preset.as_deref() == Some("coverage-100") {
        vec![
            Stage {
                name: "quick",
                beam: 512,
                depth: 64,
                max_word: 24,
                restarts: 1,
                target_depth: if find_any {
                    a.target_ball_depth
                } else {
                    Some(a.target_ball_depth.unwrap_or(DEFAULT_TARGET_BALL_DEPTH))
                },
                target_boundary: a.target_ball_max_word_length,
            },
            Stage {
                name: "standard",
                beam: 2048,
                depth: 150,
                max_word: 32,
                restarts: 8,
                target_depth: if find_any {
                    a.target_ball_depth
                } else {
                    Some(a.target_ball_depth.unwrap_or(DEFAULT_TARGET_BALL_DEPTH))
                },
                target_boundary: a.target_ball_max_word_length,
            },
            Stage {
                name: "deep",
                beam: 8192,
                depth: 200,
                max_word: 48,
                restarts: 8,
                target_depth: if find_any {
                    a.target_ball_depth
                } else {
                    Some(a.target_ball_depth.unwrap_or(DEFAULT_TARGET_BALL_DEPTH))
                },
                target_boundary: a.target_ball_max_word_length,
            },
        ]
    } else {
        vec![Stage {
            name: "custom",
            beam: a.beam_width.unwrap_or(512),
            depth: a.macro_depth.unwrap_or(64),
            max_word: a.max_word_length.unwrap_or(24),
            restarts: a.restarts.unwrap_or(1),
            target_depth: if find_any {
                a.target_ball_depth
            } else {
                Some(a.target_ball_depth.unwrap_or(DEFAULT_TARGET_BALL_DEPTH))
            },
            target_boundary: a.target_ball_max_word_length,
        }]
    }
}
#[derive(Serialize)]
struct LogRow {
    challenge_id: String,
    stage: String,
    seed: u64,
    macro_depth: u16,
    expanded: u64,
    generated: u64,
    visited: usize,
    peak_total_length: usize,
    path_length: Option<usize>,
    termination: String,
    mode: String,
    closure: Option<String>,
    oracle_suffix_length: Option<usize>,
    last_interaction_move_index: Option<usize>,
    independent_tail_length: Option<usize>,
    elapsed_seconds: f64,
}

struct ChallengeResult {
    challenge_id: String,
    path: Option<Vec<u8>>,
    logs: Vec<LogRow>,
    diagnostics: Vec<String>,
}

type TargetBall = TargetTable;

fn solve_challenge(
    challenge: &Challenge,
    a: &Args,
    manifest_hash: &str,
    stages: &[Stage],
    target_balls: &HashMap<(u8, TargetBallBoundary), Arc<TargetBall>>,
) -> Result<ChallengeResult, String> {
    let id = &challenge.challenge_id;
    if challenge.move_spec_version != "ac-r2-v1" {
        return Err(format!("solver supports AC only: {id}"));
    }
    let initial = State::new(
        &challenge.initial_relators[0],
        &challenge.initial_relators[1],
    );
    let mut solved = None;
    let mut logs = Vec::new();
    let mut diagnostics = Vec::new();
    if a.algorithm == "exact-bfs" {
        let result = bidirectional_bfs(
            initial.clone(),
            &Limits {
                max_depth: a.max_depth,
                max_expanded: a.max_expanded,
                max_total_length: a.max_total_length,
                time_limit: a.time_limit.map(Duration::from_secs_f64),
            },
        );
        diagnostics.push(format!(
            "{id} reason={:?} length={} expanded={} generated={} visited={} elapsed={:.3}s",
            result.reason,
            result.path.as_ref().map_or(0, Vec::len),
            result.expanded,
            result.generated,
            result.visited,
            result.elapsed.as_secs_f64()
        ));
        if result.reason == StopReason::Solved {
            solved = result.path;
        }
    } else {
        'campaign: for stage in stages {
            let ball = match stage.target_depth {
                Some(depth) => Some(
                    target_balls
                        .get(&(depth, stage.target_boundary))
                        .ok_or_else(|| "missing prebuilt target ball".to_string())?
                        .as_ref(),
                ),
                None => None,
            };
            for restart in 0..stage.restarts {
                let seed = a.seed.wrapping_add(restart as u64);
                let cfg = HybridConfig {
                    beam_width: stage.beam,
                    macro_depth: stage.depth,
                    max_word_length: stage.max_word,
                    seed,
                    mode: if a.mode == "find-any" {
                        SearchMode::FindAny
                    } else {
                        SearchMode::Target
                    },
                    target_ball: stage
                        .target_depth
                        .map_or(TargetBallPolicy::Disabled, |depth| {
                            TargetBallPolicy::Enabled {
                                depth,
                                boundary: stage.target_boundary,
                            }
                        }),
                    max_expanded: a.max_expanded,
                    time_limit_millis: a.time_limit.map(|s| (s * 1000.0) as u64),
                };
                let checkpoint = a
                    .checkpoint_dir
                    .as_ref()
                    .map(|d| d.join(format!("{id}-{}-{seed}.bin.zst", stage.name)));
                let resume = a.resume && checkpoint.as_ref().is_some_and(|p| p.exists());
                let result = hybrid_beam_with_target(
                    initial.clone(),
                    &HybridOptions {
                        config: cfg,
                        manifest_hash: manifest_hash.to_string(),
                        challenge_id: id.clone(),
                        checkpoint,
                        resume,
                    },
                    ball,
                )?;
                logs.push(LogRow {
                    challenge_id: id.clone(),
                    stage: stage.name.to_string(),
                    seed,
                    macro_depth: result.macro_depth,
                    expanded: result.expanded,
                    generated: result.generated,
                    visited: result.visited,
                    peak_total_length: result.peak_total_length,
                    path_length: result.path.as_ref().map(Vec::len),
                    termination: result.reason.clone(),
                    mode: a.mode.clone(),
                    closure: result.closure.clone(),
                    oracle_suffix_length: result.oracle_suffix_length,
                    last_interaction_move_index: None,
                    independent_tail_length: None,
                    elapsed_seconds: result.elapsed.as_secs_f64(),
                });
                diagnostics.push(format!(
                    "{id} stage={} seed={seed} reason={} length={} macro_depth={} expanded={} generated={} visited={} peak={} elapsed={:.3}s",
                    stage.name,
                    result.reason,
                    result.path.as_ref().map_or(0, Vec::len),
                    result.macro_depth,
                    result.expanded,
                    result.generated,
                    result.visited,
                    result.peak_total_length,
                    result.elapsed.as_secs_f64()
                ));
                if let Some(path) = result.path {
                    let shortened =
                        shorten_path(&initial, &path, a.shorten_window, a.max_total_length);
                    let last = shortened.iter().rposition(|m| (2..=5).contains(m));
                    if let Some(log) = logs.last_mut() {
                        log.last_interaction_move_index = last;
                        log.independent_tail_length =
                            Some(last.map_or(shortened.len(), |index| shortened.len() - index - 1));
                        log.path_length = Some(shortened.len());
                    }
                    solved = Some(shortened);
                    break 'campaign;
                }
            }
        }
    }
    if let Some(path) = &solved
        && replay(initial.clone(), path) != State::new(&[1], &[2])
    {
        return Err(format!("internal replay failed for {id}"));
    }
    Ok(ChallengeResult {
        challenge_id: id.clone(),
        path: solved,
        logs,
        diagnostics,
    })
}

fn emit_result(
    result: ChallengeResult,
    a: &Args,
    output: &mut BufWriter<File>,
    logs: &mut Option<BufWriter<File>>,
) -> Result<(), Box<dyn std::error::Error>> {
    for diagnostic in result.diagnostics {
        eprintln!("{diagnostic}");
    }
    if let Some(log) = logs {
        for row in result.logs {
            serde_json::to_writer(&mut *log, &row)?;
            writeln!(log)?;
        }
        log.flush()?;
    }
    if let Some(path) = result.path {
        let text = path
            .iter()
            .map(u8::to_string)
            .collect::<Vec<_>>()
            .join(", ");
        writeln!(output, "{}: [{text}]", result.challenge_id)?;
        if a.emit_sac {
            let sac_id = result.challenge_id.replacen("ac-", "sac-", 1);
            let mut sac = path;
            sac.extend([16, 15]);
            let text = sac.iter().map(u8::to_string).collect::<Vec<_>>().join(", ");
            writeln!(output, "{sac_id}: [{text}]")?;
        }
        output.flush()?;
    }
    Ok(())
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let a = parse_args();
    let manifest: Manifest = serde_json::from_reader(File::open(&a.manifest)?)?;
    let stages = stages(&a);
    let mut processed = HashSet::new();
    let mut challenges = Vec::new();
    for id in &a.ids {
        if !processed.insert(id.clone()) {
            continue;
        }
        let challenge = manifest
            .challenges
            .iter()
            .find(|c| &c.challenge_id == id)
            .ok_or_else(|| format!("unknown challenge: {id}"))?;
        challenges.push(challenge.clone());
    }
    let mut target_balls = HashMap::new();
    if a.algorithm == "hybrid-beam" {
        for stage in &stages {
            if let Some(depth) = stage.target_depth {
                let key = (depth, stage.target_boundary);
                if target_balls.contains_key(&key) {
                    continue;
                }
                let cache = a.target_ball_cache.as_ref().map(|directory| {
                    let suffix = match key.1 {
                        TargetBallBoundary::Complete => "complete".to_string(),
                        TargetBallBoundary::Explicit(max_word) => format!("w{max_word}"),
                    };
                    directory.join(format!("target-d{}-{suffix}.bin.zst", key.0))
                });
                let table = if let Some(path) = cache.as_ref().filter(|path| path.exists()) {
                    let table = TargetTable::load(path)?;
                    let matches = table.depth() == key.0
                        && match key.1 {
                            TargetBallBoundary::Complete => table.is_complete_depth_ball(),
                            TargetBallBoundary::Explicit(max_word) => {
                                !table.is_complete_depth_ball()
                                    && table.max_word_length() == max_word
                            }
                        };
                    if !matches {
                        return Err(format!(
                            "target table configuration mismatch: {}",
                            path.display()
                        )
                        .into());
                    }
                    eprintln!("loaded target table {}", path.display());
                    table
                } else {
                    let table = build_target_ball(key.0, key.1);
                    if let Some(path) = &cache {
                        table.save(path)?;
                        eprintln!("saved target table {}", path.display());
                    }
                    table
                };
                target_balls.insert(key, Arc::new(table));
            }
        }
    }
    let mut output = BufWriter::new(File::create(&a.output)?);
    writeln!(
        output,
        "# Internally replayed ac-r2-v1 paths; verify with the official Python verifier."
    )?;
    output.flush()?;
    let mut logs = match &a.jsonl {
        Some(p) => Some(BufWriter::new(
            OpenOptions::new().create(true).append(true).open(p)?,
        )),
        None => None,
    };
    let next = AtomicUsize::new(0);
    let worker_count = a.jobs.min(challenges.len());
    std::thread::scope(|scope| {
        let (sender, receiver) = mpsc::channel();
        let mut workers = Vec::with_capacity(worker_count);
        for _ in 0..worker_count {
            let sender = sender.clone();
            let next = &next;
            let challenges = &challenges;
            let args = &a;
            let manifest_hash = &manifest.manifest_hash;
            let stages = &stages;
            let target_balls = &target_balls;
            workers.push(scope.spawn(move || {
                loop {
                    let ordinal = next.fetch_add(1, AtomicOrdering::Relaxed);
                    let Some(challenge) = challenges.get(ordinal) else {
                        break;
                    };
                    let result =
                        solve_challenge(challenge, args, manifest_hash, stages, target_balls);
                    if sender.send((ordinal, result)).is_err() {
                        break;
                    }
                }
            }));
        }
        drop(sender);
        let mut pending = BTreeMap::new();
        let mut next_emit = 0;
        for _ in 0..challenges.len() {
            let (ordinal, result) = receiver
                .recv()
                .map_err(|_| "solver worker stopped without returning a result")?;
            pending.insert(ordinal, result);
            while let Some(result) = pending.remove(&next_emit) {
                emit_result(result?, &a, &mut output, &mut logs).map_err(|e| e.to_string())?;
                next_emit += 1;
            }
        }
        for worker in workers {
            worker.join().map_err(|_| "solver worker panicked")?;
        }
        Ok::<_, String>(())
    })?;
    Ok(())
}
