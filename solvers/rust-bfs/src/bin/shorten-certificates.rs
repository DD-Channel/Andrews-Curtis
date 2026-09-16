use std::collections::{BTreeMap, HashSet};
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::PathBuf;

use acc_bfs::shorten::{cancel_adjacent, shorten_path, shorten_with_target_table};
use acc_bfs::target_table::TargetTable;
use acc_bfs::{State, replay};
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
    manifest: PathBuf,
    input: PathBuf,
    target_table: PathBuf,
    output: PathBuf,
    windows: Vec<usize>,
    max_word_length: usize,
}

fn value(raw: &[String], index: &mut usize, option: &str) -> String {
    *index += 1;
    raw.get(*index)
        .unwrap_or_else(|| panic!("{option} needs a value"))
        .clone()
}

fn args() -> Args {
    let raw: Vec<String> = std::env::args().collect();
    let mut values = BTreeMap::new();
    let mut index = 1;
    while index < raw.len() {
        let option = raw[index].clone();
        values.insert(option.clone(), value(&raw, &mut index, &option));
        index += 1;
    }
    let required = |name: &str| {
        PathBuf::from(
            values
                .get(name)
                .unwrap_or_else(|| panic!("required: {name} FILE")),
        )
    };
    Args {
        manifest: required("--manifest"),
        input: required("--input"),
        target_table: required("--target-table"),
        output: required("--output"),
        windows: values.get("--windows").map_or_else(
            || vec![6],
            |value| value.split(',').map(|part| part.parse().unwrap()).collect(),
        ),
        max_word_length: values
            .get("--max-word-length")
            .map_or(10_000, |value| value.parse().unwrap()),
    }
}

fn parse_records(text: &str) -> Result<Vec<(String, Vec<u8>)>, String> {
    let mut records = Vec::new();
    let mut seen = HashSet::new();
    for (line_index, line) in text.lines().enumerate() {
        let content = line.split('#').next().unwrap().trim();
        if content.is_empty() {
            continue;
        }
        let (challenge_id, moves) = content
            .split_once(':')
            .ok_or_else(|| format!("line {}: missing colon", line_index + 1))?;
        let challenge_id = challenge_id.trim().to_string();
        if !challenge_id.starts_with("ac-") {
            continue;
        }
        if !seen.insert(challenge_id.clone()) {
            return Err(format!("duplicate challenge: {challenge_id}"));
        }
        let moves = serde_json::from_str::<Vec<u8>>(moves.trim())
            .map_err(|error| format!("line {}: {error}", line_index + 1))?;
        records.push((challenge_id, moves));
    }
    Ok(records)
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args = args();
    let manifest: Manifest = serde_json::from_reader(File::open(&args.manifest)?)?;
    let challenges: BTreeMap<_, _> = manifest
        .challenges
        .into_iter()
        .map(|challenge| (challenge.challenge_id.clone(), challenge))
        .collect();
    let table = TargetTable::load(&args.target_table)?;
    if !table.is_complete_depth_ball() {
        return Err("target table must be a complete depth ball".into());
    }
    let records = parse_records(&fs::read_to_string(&args.input)?)?;
    if records.is_empty() {
        return Err("input contains no AC certificates".into());
    }

    let mut output = BufWriter::new(File::create(&args.output)?);
    writeln!(
        output,
        "# Shortened AC certificates from {}.",
        args.input.display()
    )?;
    writeln!(
        output,
        "# Rust: inverse cancellation, exact depth-{} target suffix, local windows {:?}.",
        table.depth(),
        args.windows
    )?;
    writeln!(
        output,
        "# Every output path was replayed to the exact ordered target (x,y)."
    )?;

    let mut old_total = 0usize;
    let mut new_total = 0usize;
    let mut improved = 0usize;
    let mut certificate_count = 0usize;
    for (challenge_id, original) in records {
        let challenge = challenges
            .get(&challenge_id)
            .ok_or_else(|| format!("unknown challenge: {challenge_id}"))?;
        if challenge.move_spec_version != "ac-r2-v1" {
            return Err(format!("not an AC challenge: {challenge_id}").into());
        }
        let initial = State::new(
            &challenge.initial_relators[0],
            &challenge.initial_relators[1],
        );
        let target = State::new(&[1], &[2]);
        if replay(initial.clone(), &original) != target {
            return Err(format!("input replay failed: {challenge_id}").into());
        }
        let cancelled = cancel_adjacent(&original);
        let mut shortened = shorten_with_target_table(&initial, &cancelled, &table);
        for &window in &args.windows {
            shortened = shorten_path(&initial, &shortened, window, args.max_word_length);
            shortened = shorten_with_target_table(&initial, &shortened, &table);
        }
        if replay(initial, &shortened) != target {
            return Err(format!("output replay failed: {challenge_id}").into());
        }
        old_total += original.len();
        new_total += shortened.len();
        improved += usize::from(shortened.len() < original.len());
        certificate_count += 1;
        writeln!(
            output,
            "# {challenge_id} | original_length={} | shortened_length={} | saved={}",
            original.len(),
            shortened.len(),
            original.len() - shortened.len()
        )?;
        let moves = shortened
            .iter()
            .map(u8::to_string)
            .collect::<Vec<_>>()
            .join(", ");
        writeln!(output, "{challenge_id}: [{moves}]")?;
    }
    output.flush()?;
    eprintln!(
        "certificates={} improved={} original_moves={} shortened_moves={} saved={}",
        certificate_count,
        improved,
        old_total,
        new_total,
        old_total - new_total
    );
    Ok(())
}
