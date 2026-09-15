use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{BufReader, BufWriter};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::state::{
    State, apply_move, canonical_state, inverse_path, invert, reduce_parts, replay,
};
use crate::target_table::TargetTable;

const CHECKPOINT_VERSION: u32 = 2;
const PER_PARENT: usize = 32;

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum SearchMode {
    Target,
    FindAny,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub enum TargetBallPolicy {
    Disabled,
    Enabled {
        depth: u8,
        boundary: TargetBallBoundary,
    },
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, PartialEq, Serialize)]
pub enum TargetBallBoundary {
    Complete,
    Explicit(usize),
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct HybridConfig {
    pub beam_width: usize,
    pub macro_depth: u16,
    pub max_word_length: usize,
    pub seed: u64,
    pub mode: SearchMode,
    pub target_ball: TargetBallPolicy,
    pub max_expanded: u64,
    pub time_limit_millis: Option<u64>,
}

#[derive(Clone, Debug)]
pub struct HybridOptions {
    pub config: HybridConfig,
    pub manifest_hash: String,
    pub challenge_id: String,
    pub checkpoint: Option<PathBuf>,
    pub resume: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct HybridResult {
    pub path: Option<Vec<u8>>,
    pub reason: String,
    pub expanded: u64,
    pub generated: u64,
    pub visited: usize,
    pub macro_depth: u16,
    pub peak_total_length: usize,
    pub closure: Option<String>,
    pub oracle_suffix_length: Option<usize>,
    #[serde(skip)]
    pub elapsed: Duration,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
struct BeamNode {
    state: State,
    path: Vec<u8>,
    recent: [u8; 4],
}

#[derive(Debug, Deserialize, Serialize)]
struct Checkpoint {
    version: u32,
    manifest_hash: String,
    challenge_id: String,
    config: HybridConfig,
    depth: u16,
    beam: Vec<BeamNode>,
    visited: HashMap<State, usize>,
    expanded: u64,
    generated: u64,
    peak_total_length: usize,
}

#[derive(Clone, Copy, Debug)]
struct Descriptor {
    inv0: bool,
    inv1: bool,
    rot0: usize,
    rot1: usize,
    replace: u8,
}

fn conjugation_move(relator: usize, generator: i8) -> u8 {
    match (relator, generator) {
        (0, 1) => 6,
        (0, -1) => 7,
        (0, 2) => 8,
        (0, -2) => 9,
        (1, 1) => 10,
        (1, -1) => 11,
        (1, 2) => 12,
        (1, -2) => 13,
        _ => unreachable!(),
    }
}

fn cyclic_reduce(mut word: Vec<i8>) -> Vec<i8> {
    while word.len() >= 2 && word[0] == -word[word.len() - 1] {
        word.remove(0);
        word.pop();
    }
    word
}

fn cyclic_reduce_relator(mut state: State, relator: usize) -> (State, Vec<u8>) {
    let mut path = Vec::new();
    loop {
        let word = if relator == 0 { state.r0() } else { state.r1() };
        if word.len() < 2 || word[0] != -word[word.len() - 1] {
            break;
        }
        let m = conjugation_move(relator, -word[0]);
        state = apply_move(&state, m);
        path.push(m);
    }
    (state, path)
}

pub fn normalize(mut state: State) -> (State, Vec<u8>) {
    let mut path = Vec::new();
    for r in 0..2 {
        let (next, edge) = cyclic_reduce_relator(state, r);
        state = next;
        path.extend(edge);
    }
    (state, path)
}

/// Construct the shortest suffix using only independent inversion and
/// conjugation moves. The ordered cores must be exactly x^(+/-1), y^(+/-1).
pub fn independent_suffix(state: &State) -> Option<Vec<u8>> {
    let mut suffix = Vec::new();
    let mut cores = [0i8; 2];
    for (relator, core) in cores.iter_mut().enumerate() {
        let word = if relator == 0 { state.r0() } else { state.r1() };
        if word.iter().any(|letter| !matches!(letter, -2 | -1 | 1 | 2))
            || word.windows(2).any(|pair| pair[0] == -pair[1])
        {
            return None;
        }
        let (mut left, mut right) = (0usize, word.len());
        while right - left >= 2 && word[left] == -word[right - 1] {
            suffix.push(conjugation_move(relator, -word[left]));
            left += 1;
            right -= 1;
        }
        if right - left != 1 {
            return None;
        }
        *core = word[left];
    }
    match cores {
        [1, 2] => {}
        [-1, 2] => suffix.push(0),
        [1, -2] => suffix.push(1),
        [-1, -2] => suffix.extend([0, 1]),
        _ => return None,
    }
    assert_eq!(
        replay(state.clone(), &suffix),
        State::new(&[1], &[2]),
        "independent suffix replay failed"
    );
    Some(suffix)
}

fn variant(mut state: State, relator: usize, inv: bool, rotation: usize) -> (State, Vec<u8>) {
    let mut path = Vec::new();
    if inv {
        state = apply_move(&state, relator as u8);
        path.push(relator as u8);
    }
    for _ in 0..rotation {
        let first = if relator == 0 {
            state.r0()[0]
        } else {
            state.r1()[0]
        };
        let m = conjugation_move(relator, -first);
        state = apply_move(&state, m);
        path.push(m);
    }
    (state, path)
}

fn materialize(state: &State, d: Descriptor) -> (State, Vec<u8>) {
    let (mut work, p0) = variant(state.clone(), 0, d.inv0, d.rot0);
    let (next, p1) = variant(work, 1, d.inv1, d.rot1);
    work = next;
    let mut path = p0;
    path.extend(p1);
    let left = work.r0().to_vec();
    let restore;
    if d.replace == 0 {
        work = apply_move(&work, 2);
        path.push(2);
        restore =
            inverse_path(&path[path.len() - 1 - d.rot1 - usize::from(d.inv1)..path.len() - 1]);
    } else {
        work = apply_move(&work, 4);
        path.push(4);
        for &letter in left.iter().rev() {
            let m = conjugation_move(1, letter);
            work = apply_move(&work, m);
            path.push(m);
        }
        let p0_len = d.rot0 + usize::from(d.inv0);
        restore = inverse_path(&path[..p0_len]);
    }
    for &m in &restore {
        work = apply_move(&work, m);
        path.push(m);
    }
    let (work, tail) = cyclic_reduce_relator(work, d.replace as usize);
    path.extend(tail);
    (work, path)
}

fn descriptors(state: &State) -> Vec<(State, Descriptor)> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for inv0 in [false, true] {
        let w0 = if inv0 {
            invert(state.r0())
        } else {
            state.r0().to_vec()
        };
        for inv1 in [false, true] {
            let w1 = if inv1 {
                invert(state.r1())
            } else {
                state.r1().to_vec()
            };
            for rot0 in 0..w0.len() {
                for rot1 in 0..w1.len() {
                    let a: Vec<_> = w0[rot0..].iter().chain(&w0[..rot0]).copied().collect();
                    let b: Vec<_> = w1[rot1..].iter().chain(&w1[..rot1]).copied().collect();
                    if a.last().copied() != b.first().map(|x| -*x) {
                        continue;
                    }
                    let product = cyclic_reduce(reduce_parts(&[&a, &b]));
                    for replace in 0..=1 {
                        let next = if replace == 0 {
                            State::new(&product, state.r1())
                        } else {
                            State::new(state.r0(), &product)
                        };
                        if next != *state && seen.insert(next.clone()) {
                            out.push((
                                next,
                                Descriptor {
                                    inv0,
                                    inv1,
                                    rot0,
                                    rot1,
                                    replace,
                                },
                            ));
                        }
                    }
                }
            }
        }
    }
    out
}

/// Reference-facing certificate seam used by cross-language differential tests.
pub fn substitution_successors(state: &State) -> Vec<(State, Vec<u8>)> {
    let (normalized, prefix) = normalize(state.clone());
    descriptors(&normalized)
        .into_iter()
        .map(|(expected, descriptor)| {
            let (actual, edge) = materialize(&normalized, descriptor);
            assert_eq!(actual, expected);
            let mut path = prefix.clone();
            path.extend(edge);
            assert_eq!(replay(state.clone(), &path), actual);
            (actual, path)
        })
        .collect()
}

pub fn build_target_ball(depth: u8, boundary: TargetBallBoundary) -> TargetTable {
    match boundary {
        TargetBallBoundary::Complete => TargetTable::build_complete(depth),
        TargetBallBoundary::Explicit(max_word) => TargetTable::build(depth, max_word),
    }
}

fn splitmix(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9e3779b97f4a7c15);
    let mut z = x;
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
    z ^ (z >> 31)
}

fn gumbel(seed: u64, depth: u16, index: usize) -> f64 {
    let bits = splitmix(seed ^ ((depth as u64) << 32) ^ index as u64);
    let u = ((bits >> 11) as f64 + 0.5) / ((1u64 << 53) as f64);
    -(-u.ln()).ln()
}

fn signature(n: &BeamNode) -> (usize, usize, [[i16; 2]; 2], [u8; 4]) {
    (
        n.state.r0().len(),
        n.state.r1().len(),
        n.state.exponent_sums(),
        n.recent,
    )
}

fn stable_node_cmp(a: &BeamNode, b: &BeamNode) -> std::cmp::Ordering {
    (a.state.total_len(), a.state.max_word_len(), a.path.len())
        .cmp(&(b.state.total_len(), b.state.max_word_len(), b.path.len()))
        .then_with(|| a.state.cmp(&b.state))
        .then_with(|| a.path.cmp(&b.path))
        .then_with(|| a.recent.cmp(&b.recent))
}

fn select(mut candidates: Vec<BeamNode>, width: usize, seed: u64, depth: u16) -> Vec<BeamNode> {
    let mut best: HashMap<State, BeamNode> = HashMap::new();
    for n in candidates.drain(..) {
        let key = canonical_state(&n.state);
        if best.get(&key).is_none_or(|old| {
            (n.path.len(), &n.state, &n.path, n.recent)
                < (old.path.len(), &old.state, &old.path, old.recent)
        }) {
            best.insert(key, n);
        }
    }
    let mut pool: Vec<_> = best.into_values().collect();
    pool.sort_by(stable_node_cmp);
    pool.truncate(width.saturating_mul(4));
    let q_len = width / 2;
    let q_novel = width / 4;
    let mut chosen = Vec::new();
    let mut used = HashSet::new();
    for n in pool.iter().take(q_len) {
        used.insert(canonical_state(&n.state));
        chosen.push(n.clone());
    }
    let mut sig_count = HashMap::new();
    for n in &pool {
        *sig_count.entry(signature(n)).or_insert(0usize) += 1;
    }
    let mut novelty = pool.clone();
    novelty.sort_by(|a, b| {
        sig_count[&signature(a)]
            .cmp(&sig_count[&signature(b)])
            .then_with(|| stable_node_cmp(a, b))
    });
    for n in novelty {
        if chosen.len() >= q_len + q_novel {
            break;
        }
        if used.insert(canonical_state(&n.state)) {
            chosen.push(n);
        }
    }
    let mut random: Vec<_> = pool.into_iter().enumerate().collect();
    random.sort_by(|(ia, a), (ib, b)| {
        let sa = -(a.state.total_len() as f64) + gumbel(seed, depth, *ia);
        let sb = -(b.state.total_len() as f64) + gumbel(seed, depth, *ib);
        sb.total_cmp(&sa).then_with(|| stable_node_cmp(a, b))
    });
    for (_, n) in random {
        if chosen.len() >= width {
            break;
        }
        if used.insert(canonical_state(&n.state)) {
            chosen.push(n);
        }
    }
    chosen
}

fn save_checkpoint(path: &Path, cp: &Checkpoint) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("tmp");
    let file = File::create(&tmp).map_err(|e| e.to_string())?;
    let mut encoder = zstd::Encoder::new(BufWriter::new(file), 3).map_err(|e| e.to_string())?;
    bincode::serialize_into(&mut encoder, cp).map_err(|e| e.to_string())?;
    encoder.finish().map_err(|e| e.to_string())?;
    fs::rename(tmp, path).map_err(|e| e.to_string())
}

fn load_checkpoint(path: &Path, options: &HybridOptions) -> Result<Checkpoint, String> {
    let file = File::open(path).map_err(|e| e.to_string())?;
    let decoder = zstd::Decoder::new(BufReader::new(file)).map_err(|e| e.to_string())?;
    let cp: Checkpoint = bincode::deserialize_from(decoder)
        .map_err(|e| format!("checkpoint version mismatch or invalid checkpoint: {e}"))?;
    if cp.version != CHECKPOINT_VERSION {
        return Err("checkpoint version mismatch".into());
    }
    if cp.manifest_hash != options.manifest_hash {
        return Err("checkpoint manifest hash mismatch".into());
    }
    if cp.challenge_id != options.challenge_id {
        return Err("checkpoint challenge id mismatch".into());
    }
    if cp.config != options.config {
        return Err("checkpoint configuration mismatch".into());
    }
    Ok(cp)
}

pub fn hybrid_beam(initial: State, options: &HybridOptions) -> Result<HybridResult, String> {
    let ball = match options.config.target_ball {
        TargetBallPolicy::Disabled => None,
        TargetBallPolicy::Enabled { depth, boundary } => Some(build_target_ball(depth, boundary)),
    };
    hybrid_beam_with_target(initial, options, ball.as_ref())
}

pub fn hybrid_beam_with_target(
    initial: State,
    options: &HybridOptions,
    ball: Option<&TargetTable>,
) -> Result<HybridResult, String> {
    let started = Instant::now();
    let cfg = &options.config;
    let target_matches = match (cfg.target_ball, ball) {
        (TargetBallPolicy::Disabled, None) => true,
        (TargetBallPolicy::Enabled { depth, boundary }, Some(table)) => {
            table.depth() == depth
                && match boundary {
                    TargetBallBoundary::Complete => table.is_complete_depth_ball(),
                    TargetBallBoundary::Explicit(max_word) => {
                        !table.is_complete_depth_ball() && table.max_word_length() == max_word
                    }
                }
        }
        _ => false,
    };
    if !target_matches {
        return Err("target ball does not match configured policy".into());
    }
    let (normalized, prefix) = normalize(initial.clone());
    let mut cp = if options.resume {
        load_checkpoint(
            options
                .checkpoint
                .as_deref()
                .ok_or("--resume requires checkpoint")?,
            options,
        )?
    } else {
        let key = canonical_state(&normalized);
        Checkpoint {
            version: CHECKPOINT_VERSION,
            manifest_hash: options.manifest_hash.clone(),
            challenge_id: options.challenge_id.clone(),
            config: cfg.clone(),
            depth: 0,
            beam: vec![BeamNode {
                state: normalized,
                path: prefix,
                recent: [u8::MAX; 4],
            }],
            visited: HashMap::from([(key, 0)]),
            expanded: 0,
            generated: 0,
            peak_total_length: initial.total_len(),
        }
    };
    while cp.depth <= cfg.macro_depth {
        let mut closures = Vec::new();
        for node in &cp.beam {
            if cfg.mode == SearchMode::FindAny
                && let Some(suffix) = independent_suffix(&node.state)
            {
                let mut path = node.path.clone();
                let suffix_len = suffix.len();
                path.extend(suffix);
                if replay(initial.clone(), &path) != State::new(&[1], &[2]) {
                    return Err("internal replay failed".into());
                }
                closures.push((path, 0u8, "independent_suffix", Some(suffix_len)));
            }
            if let Some(suffix) = ball.and_then(|b| b.suffix(&node.state)) {
                let mut path = node.path.clone();
                path.extend(&suffix);
                if replay(initial.clone(), &path) != State::new(&[1], &[2]) {
                    return Err("internal replay failed".into());
                }
                closures.push((path, 1u8, "target_ball", None));
            }
        }
        if !closures.is_empty() {
            closures.sort_by(|a, b| (a.0.len(), a.1, &a.0).cmp(&(b.0.len(), b.1, &b.0)));
            let (path, _, closure, oracle_suffix_length) = closures.remove(0);
            return Ok(HybridResult {
                path: Some(path),
                reason: format!("solved_{closure}"),
                expanded: cp.expanded,
                generated: cp.generated,
                visited: cp.visited.len(),
                macro_depth: cp.depth,
                peak_total_length: cp.peak_total_length,
                closure: Some(closure.into()),
                oracle_suffix_length,
                elapsed: started.elapsed(),
            });
        }
        if cp.depth == cfg.macro_depth {
            break;
        }
        if cp.expanded >= cfg.max_expanded {
            return Ok(finish(cp, "node_budget", started));
        }
        if cfg
            .time_limit_millis
            .is_some_and(|ms| started.elapsed() >= Duration::from_millis(ms))
        {
            return Ok(finish(cp, "time_budget", started));
        }
        let mut candidates = Vec::new();
        for parent in &cp.beam {
            if cp.expanded >= cfg.max_expanded {
                return Ok(finish(cp, "node_budget", started));
            }
            if cfg
                .time_limit_millis
                .is_some_and(|ms| started.elapsed() >= Duration::from_millis(ms))
            {
                return Ok(finish(cp, "time_budget", started));
            }
            cp.expanded += 1;
            let mut local = descriptors(&parent.state);
            local.sort_by_key(|(s, d)| (s.total_len(), s.max_word_len(), d.rot0 + d.rot1));
            for (expected, descriptor) in local.into_iter().take(PER_PARENT) {
                cp.generated += 1;
                if expected.max_word_len() > cfg.max_word_length {
                    continue;
                }
                let (state, edge) = materialize(&parent.state, descriptor);
                if state != expected || replay(parent.state.clone(), &edge) != state {
                    return Err("substitution witness mismatch".into());
                }
                let mut path = parent.path.clone();
                path.extend(edge);
                let key = canonical_state(&state);
                if cp.visited.get(&key).is_some_and(|&old| old <= path.len()) {
                    continue;
                }
                cp.visited.insert(key, path.len());
                cp.peak_total_length = cp.peak_total_length.max(state.total_len());
                let mut recent = parent.recent;
                recent.rotate_left(1);
                recent[3] = descriptor.replace
                    | ((descriptor.inv0 as u8) << 1)
                    | ((descriptor.inv1 as u8) << 2);
                candidates.push(BeamNode {
                    state,
                    path,
                    recent,
                });
            }
        }
        cp.depth += 1;
        cp.beam = select(candidates, cfg.beam_width, cfg.seed, cp.depth);
        if let Some(path) = &options.checkpoint {
            save_checkpoint(path, &cp)?;
        }
        if cp.beam.is_empty() {
            return Ok(finish(cp, "frontier_exhausted", started));
        }
    }
    Ok(finish(cp, "macro_depth", started))
}

fn finish(cp: Checkpoint, reason: &str, started: Instant) -> HybridResult {
    HybridResult {
        path: None,
        reason: reason.into(),
        expanded: cp.expanded,
        generated: cp.generated,
        visited: cp.visited.len(),
        macro_depth: cp.depth,
        peak_total_length: cp.peak_total_length,
        closure: None,
        oracle_suffix_length: None,
        elapsed: started.elapsed(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::{HashMap, VecDeque};

    #[test]
    fn independent_oracle_accepts_signed_and_nested_cores() {
        let cases = [
            (State::new(&[1], &[2]), vec![]),
            (State::new(&[-1], &[2]), vec![0]),
            (State::new(&[1], &[-2]), vec![1]),
            (State::new(&[-1], &[-2]), vec![0, 1]),
            (
                State::new(&[1, 2, -1, -2, -1], &[-1, 2, 1]),
                vec![7, 9, 10, 0],
            ),
        ];
        for (state, expected) in cases {
            let suffix = independent_suffix(&state).unwrap();
            assert_eq!(suffix, expected);
            assert_eq!(replay(state, &suffix), State::new(&[1], &[2]));
        }
    }

    #[test]
    fn independent_oracle_rejects_wrong_empty_and_swapped_cores() {
        for state in [
            State::new(&[], &[2]),
            State::new(&[1], &[]),
            State::new(&[2], &[1]),
            State::new(&[2], &[2]),
            State::new(&[1, 2], &[2]),
            State::new(&[3, 1, -3], &[2]),
            State::new(&[1, -1, 1], &[2]),
        ] {
            assert_eq!(independent_suffix(&state), None);
        }
    }

    #[test]
    fn independent_oracle_matches_restricted_bfs_distances() {
        const MOVES: [u8; 10] = [0, 1, 6, 7, 8, 9, 10, 11, 12, 13];
        let target = State::new(&[1], &[2]);
        let mut distances = HashMap::from([(target.clone(), 0usize)]);
        let mut queue = VecDeque::from([target]);
        while let Some(state) = queue.pop_front() {
            let distance = distances[&state];
            if distance == 4 {
                continue;
            }
            for movement in MOVES {
                let next = apply_move(&state, movement);
                if next.max_word_len() <= 9 && !distances.contains_key(&next) {
                    distances.insert(next.clone(), distance + 1);
                    queue.push_back(next);
                }
            }
        }
        assert!(distances.len() > 100);
        for (state, distance) in distances {
            let suffix = independent_suffix(&state).unwrap();
            assert_eq!(suffix.len(), distance, "state={state:?}");
            assert_eq!(replay(state, &suffix), State::new(&[1], &[2]));
        }
    }

    #[test]
    fn find_any_solves_without_a_target_ball() {
        let initial = State::new(&[2, 1, -2], &[-1, -2, 1]);
        let result = hybrid_beam(
            initial.clone(),
            &HybridOptions {
                config: HybridConfig {
                    beam_width: 1,
                    macro_depth: 0,
                    max_word_length: 8,
                    seed: 0,
                    mode: SearchMode::FindAny,
                    target_ball: TargetBallPolicy::Disabled,
                    max_expanded: 1,
                    time_limit_millis: None,
                },
                manifest_hash: "test".into(),
                challenge_id: "ac-test".into(),
                checkpoint: None,
                resume: false,
            },
        )
        .unwrap();
        assert_eq!(result.reason, "solved_independent_suffix");
        assert_eq!(result.closure.as_deref(), Some("independent_suffix"));
        assert_eq!(
            replay(initial, result.path.as_ref().unwrap()),
            State::new(&[1], &[2])
        );
    }

    #[test]
    fn enabled_target_ball_closes_and_oracle_wins_ties() {
        let base = HybridConfig {
            beam_width: 1,
            macro_depth: 0,
            max_word_length: 8,
            seed: 0,
            mode: SearchMode::Target,
            target_ball: TargetBallPolicy::Enabled {
                depth: 1,
                boundary: TargetBallBoundary::Complete,
            },
            max_expanded: 1,
            time_limit_millis: None,
        };
        let options = |config| HybridOptions {
            config,
            manifest_hash: "test".into(),
            challenge_id: "ac-test".into(),
            checkpoint: None,
            resume: false,
        };
        let target_result = hybrid_beam(State::new(&[-1], &[2]), &options(base.clone())).unwrap();
        assert_eq!(target_result.reason, "solved_target_ball");

        let tied = hybrid_beam(
            State::new(&[1], &[2]),
            &options(HybridConfig {
                mode: SearchMode::FindAny,
                ..base
            }),
        )
        .unwrap();
        assert_eq!(tied.reason, "solved_independent_suffix");
        assert_eq!(tied.oracle_suffix_length, Some(0));
    }

    #[test]
    fn canonical_symmetries_match() {
        let a = State::new(&[1, 2, 1], &[2, 2, -1]);
        let b = State::new(&invert(a.r1()), &[2, 1, 1]);
        assert_eq!(canonical_state(&a), canonical_state(&b));
    }
    #[test]
    fn every_materialized_candidate_replays() {
        let (s, _) = normalize(State::new(&[1, 2, -1], &[2, 1, -2]));
        for (expected, d) in descriptors(&s) {
            let (got, p) = materialize(&s, d);
            assert_eq!(got, expected);
            assert_eq!(replay(s.clone(), &p), got);
        }
    }

    #[test]
    fn beam_selection_is_independent_of_candidate_order() {
        let candidates: Vec<_> = [
            State::new(&[1, 2], &[2, 1]),
            State::new(&[2, 1], &[1, 2]),
            State::new(&[1, -2], &[2, 1]),
            State::new(&[2, -1], &[1, 2]),
        ]
        .into_iter()
        .enumerate()
        .map(|(index, state)| BeamNode {
            state,
            path: vec![index as u8],
            recent: [u8::MAX; 4],
        })
        .collect();
        let mut reversed = candidates.clone();
        reversed.reverse();
        let forward = select(candidates, 4, 17, 3);
        let backward = select(reversed, 4, 17, 3);
        assert_eq!(
            forward
                .iter()
                .map(|node| (&node.state, &node.path))
                .collect::<Vec<_>>(),
            backward
                .iter()
                .map(|node| (&node.state, &node.path))
                .collect::<Vec<_>>()
        );
    }

    #[test]
    fn checkpoint_resume_is_deterministic_and_rejects_drift() {
        let path =
            std::env::temp_dir().join(format!("acc-bfs-checkpoint-{}.zst", std::process::id()));
        let config = HybridConfig {
            beam_width: 8,
            macro_depth: 1,
            max_word_length: 12,
            seed: 7,
            mode: SearchMode::Target,
            target_ball: TargetBallPolicy::Enabled {
                depth: 0,
                boundary: TargetBallBoundary::Complete,
            },
            max_expanded: 100,
            time_limit_millis: None,
        };
        let initial = State::new(&[1, 2, 1], &[2, -1]);
        let options = HybridOptions {
            config: config.clone(),
            manifest_hash: "test-hash".into(),
            challenge_id: "ac-test".into(),
            checkpoint: Some(path.clone()),
            resume: false,
        };
        let first = hybrid_beam(initial.clone(), &options).unwrap();
        let resumed = hybrid_beam(
            initial.clone(),
            &HybridOptions {
                resume: true,
                ..options.clone()
            },
        )
        .unwrap();
        assert_eq!(
            (first.reason, first.expanded, first.generated),
            (resumed.reason, resumed.expanded, resumed.generated)
        );
        let mut drifted = options;
        drifted.resume = true;
        drifted.config.mode = SearchMode::FindAny;
        assert!(
            hybrid_beam(initial, &drifted)
                .unwrap_err()
                .contains("configuration mismatch")
        );
        std::fs::remove_file(path).unwrap();
    }
}
