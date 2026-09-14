use std::io::{self, BufRead, BufWriter, Write};

use acc_bfs::hybrid::substitution_successors;
use acc_bfs::{State, canonical_state};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
struct Input {
    state: [Vec<i8>; 2],
}

#[derive(Serialize)]
struct Output {
    canonical: [Vec<i8>; 2],
    successors: Vec<([Vec<i8>; 2], Vec<u8>)>,
}

fn pair(state: &State) -> [Vec<i8>; 2] {
    [state.r0().to_vec(), state.r1().to_vec()]
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut stdout = BufWriter::new(io::stdout().lock());
    for line in io::stdin().lock().lines() {
        let input: Input = serde_json::from_str(&line?)?;
        let state = State::new(&input.state[0], &input.state[1]);
        let canonical = pair(&canonical_state(&state));
        let successors = substitution_successors(&state)
            .into_iter()
            .map(|(s, p)| (pair(&s), p))
            .collect();
        serde_json::to_writer(
            &mut stdout,
            &Output {
                canonical,
                successors,
            },
        )?;
        writeln!(stdout)?;
    }
    Ok(())
}
