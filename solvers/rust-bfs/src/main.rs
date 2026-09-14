use std::fs::File;
use std::io::{BufWriter, Write};
use std::time::Duration;

use acc_bfs::{Limits, State, StopReason, apply_move, bidirectional_bfs};
use serde::Deserialize;

#[derive(Deserialize)]
struct Manifest {
    challenges: Vec<Challenge>,
}

#[derive(Deserialize)]
struct Challenge {
    challenge_id: String,
    move_spec_version: String,
    initial_relators: [Vec<i8>; 2],
}

struct Args {
    manifest: String,
    ids: Vec<String>,
    output: String,
    max_depth: u16,
    max_expanded: u64,
    max_total_length: usize,
    time_limit: Option<f64>,
}

fn value(args: &[String], index: &mut usize, option: &str) -> String {
    *index += 1;
    args.get(*index)
        .unwrap_or_else(|| panic!("{option} needs a value"))
        .clone()
}

fn parse_args() -> Args {
    let raw: Vec<String> = std::env::args().collect();
    let mut args = Args {
        manifest: String::new(),
        ids: vec![],
        output: String::new(),
        max_depth: 12,
        max_expanded: 10_000_000,
        max_total_length: 10_000,
        time_limit: None,
    };
    let mut index = 1;
    while index < raw.len() {
        match raw[index].as_str() {
            "--manifest" => args.manifest = value(&raw, &mut index, "--manifest"),
            "--id" => args.ids.push(value(&raw, &mut index, "--id")),
            "--output" => args.output = value(&raw, &mut index, "--output"),
            "--max-depth" => {
                args.max_depth = value(&raw, &mut index, "--max-depth").parse().unwrap()
            }
            "--max-expanded" => {
                args.max_expanded = value(&raw, &mut index, "--max-expanded").parse().unwrap()
            }
            "--max-total-length" => {
                args.max_total_length = value(&raw, &mut index, "--max-total-length")
                    .parse()
                    .unwrap()
            }
            "--time-limit" => {
                args.time_limit = Some(value(&raw, &mut index, "--time-limit").parse().unwrap())
            }
            option => panic!("unknown option: {option}"),
        }
        index += 1;
    }
    if args.manifest.is_empty() || args.output.is_empty() || args.ids.is_empty() {
        panic!("required: --manifest FILE --id ID [--id ID...] --output FILE");
    }
    args
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args = parse_args();
    let manifest: Manifest = serde_json::from_reader(File::open(&args.manifest)?)?;
    let mut output = BufWriter::new(File::create(&args.output)?);
    writeln!(
        output,
        "# Verified separately with the official Python verifier."
    )?;
    for id in &args.ids {
        let challenge = manifest
            .challenges
            .iter()
            .find(|row| &row.challenge_id == id)
            .ok_or_else(|| format!("unknown challenge: {id}"))?;
        if challenge.move_spec_version != "ac-r2-v1" {
            return Err(format!("native BFS supports AC only: {id}").into());
        }
        let limits = Limits {
            max_depth: args.max_depth,
            max_expanded: args.max_expanded,
            max_total_length: args.max_total_length,
            time_limit: args.time_limit.map(Duration::from_secs_f64),
        };
        let result = bidirectional_bfs(
            State::new(
                &challenge.initial_relators[0],
                &challenge.initial_relators[1],
            ),
            &limits,
        );
        if let Some(path) = &result.path {
            let text = path
                .iter()
                .map(u8::to_string)
                .collect::<Vec<_>>()
                .join(", ");
            writeln!(output, "{id}: [{text}]")?;
        }
        eprintln!(
            "{} reason={:?} length={} expanded={} generated={} visited={} elapsed={:.3}s",
            id,
            result.reason,
            result.path.as_ref().map_or(0, Vec::len),
            result.expanded,
            result.generated,
            result.visited,
            result.elapsed.as_secs_f64()
        );
        if result.reason == StopReason::Solved {
            let mut state = State::new(
                &challenge.initial_relators[0],
                &challenge.initial_relators[1],
            );
            for movement in result.path.as_ref().unwrap() {
                state = apply_move(&state, *movement);
            }
            assert_eq!(state, State::new(&[1], &[2]));
        }
    }
    Ok(())
}
