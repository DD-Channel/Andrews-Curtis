use std::path::PathBuf;
use std::time::Instant;

use acc_bfs::target_table::TargetTable;

fn value(args: &[String], index: &mut usize, option: &str) -> String {
    *index += 1;
    args.get(*index)
        .unwrap_or_else(|| panic!("{option} needs a value"))
        .clone()
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();
    let command = args.get(1).map(String::as_str).unwrap_or("");
    let mut depth = None;
    let mut max_word_length = None::<String>;
    let mut output = None;
    let mut input = None;
    let mut index = 2;
    while index < args.len() {
        match args[index].as_str() {
            "--depth" => depth = Some(value(&args, &mut index, "--depth").parse::<u8>()?),
            "--max-word-length" => {
                max_word_length = Some(value(&args, &mut index, "--max-word-length"))
            }
            "--output" => output = Some(PathBuf::from(value(&args, &mut index, "--output"))),
            "--input" => input = Some(PathBuf::from(value(&args, &mut index, "--input"))),
            option => return Err(format!("unknown option: {option}").into()),
        }
        index += 1;
    }

    let started = Instant::now();
    let table = match command {
        "build" => {
            let depth = depth.ok_or("build requires --depth N")?;
            let max_word_length =
                max_word_length.ok_or("build requires --max-word-length auto|N")?;
            let output = output.ok_or("build requires --output FILE")?;
            let table = if max_word_length == "auto" {
                TargetTable::build_complete(depth)
            } else {
                TargetTable::build(depth, max_word_length.parse()?)
            };
            table.save(&output)?;
            table
        }
        "inspect" => TargetTable::load(&input.ok_or("inspect requires --input FILE")?)?,
        _ => {
            return Err(
                "usage: target-table build --depth N --max-word-length auto|N --output FILE\n       target-table inspect --input FILE"
                    .into(),
            );
        }
    };
    let mut stats = serde_json::to_value(table.stats())?;
    stats["elapsed_seconds"] = serde_json::json!(started.elapsed().as_secs_f64());
    println!("{}", serde_json::to_string_pretty(&stats)?);
    Ok(())
}
