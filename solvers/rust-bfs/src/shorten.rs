use std::collections::HashMap;

use crate::state::{INVERSE_MOVE, State, apply_move, replay};
use crate::target_table::TargetTable;

pub fn cancel_adjacent(path: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(path.len());
    for &m in path {
        if out.last().is_some_and(|&p| INVERSE_MOVE[m as usize] == p) {
            out.pop();
        } else {
            out.push(m);
        }
    }
    out
}

fn bounded_path(start: &State, goal: &State, max_depth: usize, max_word: usize) -> Option<Vec<u8>> {
    if start == goal {
        return Some(Vec::new());
    }
    const NODE_LIMIT: usize = 50_000;
    fn ball(root: &State, depth: usize, max_word: usize, limit: usize) -> HashMap<State, Vec<u8>> {
        let mut paths = HashMap::from([(root.clone(), Vec::new())]);
        let mut layer = vec![root.clone()];
        for _ in 0..depth {
            let mut following = Vec::new();
            for state in layer {
                let path = paths[&state].clone();
                for m in 0..14u8 {
                    if path.last().is_some_and(|&p| INVERSE_MOVE[m as usize] == p) {
                        continue;
                    }
                    let next = apply_move(&state, m);
                    if next == state || next.max_word_len() > max_word || paths.contains_key(&next)
                    {
                        continue;
                    }
                    let mut next_path = path.clone();
                    next_path.push(m);
                    paths.insert(next.clone(), next_path);
                    following.push(next);
                    if paths.len() >= limit {
                        return paths;
                    }
                }
            }
            layer = following;
        }
        paths
    }
    let left_depth = max_depth / 2;
    let left = ball(start, left_depth, max_word, NODE_LIMIT / 2);
    let right = ball(goal, max_depth - left_depth, max_word, NODE_LIMIT / 2);
    left.iter()
        .filter_map(|(meeting, prefix)| {
            right.get(meeting).map(|suffix| {
                let mut path = prefix.clone();
                path.extend(crate::state::inverse_path(suffix));
                path
            })
        })
        .min_by(|a, b| a.len().cmp(&b.len()).then_with(|| a.cmp(b)))
}

/// Strictly shorten exact path windows, preserving both endpoints by replay.
pub fn shorten_path(initial: &State, input: &[u8], max_window: usize, max_word: usize) -> Vec<u8> {
    let mut path = cancel_adjacent(input);
    let max_window = max_window.clamp(6, 12);
    loop {
        let mut states = Vec::with_capacity(path.len() + 1);
        states.push(initial.clone());
        for &m in &path {
            states.push(apply_move(states.last().unwrap(), m));
        }
        let mut changed = false;
        'scan: for width in (6..=max_window.min(path.len())).rev() {
            for begin in 0..=path.len() - width {
                if let Some(replacement) =
                    bounded_path(&states[begin], &states[begin + width], width - 1, max_word)
                    && replacement.len() < width
                {
                    path.splice(begin..begin + width, replacement);
                    changed = true;
                    break 'scan;
                }
            }
        }
        if !changed {
            break;
        }
    }
    debug_assert_eq!(
        replay(initial.clone(), &path),
        replay(initial.clone(), input)
    );
    path
}

/// Replace a suffix by an exact shortest suffix from a complete target table.
///
/// This proves optimality only for the replacement suffix, not for the
/// retained prefix or the complete path.
pub fn shorten_with_target_table(initial: &State, input: &[u8], table: &TargetTable) -> Vec<u8> {
    let mut best = input.to_vec();
    let mut state = initial.clone();
    for prefix_length in 0..=input.len() {
        if let Some(suffix) = table.suffix(&state)
            && prefix_length + suffix.len() < best.len()
        {
            best = input[..prefix_length]
                .iter()
                .copied()
                .chain(suffix)
                .collect();
        }
        if let Some(&movement) = input.get(prefix_length) {
            state = apply_move(&state, movement);
        }
    }
    debug_assert_eq!(replay(initial.clone(), &best), State::new(&[1], &[2]));
    best
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cancellation_preserves_endpoint() {
        let s = State::new(&[1, 2], &[2]);
        let p = [6, 7, 3];
        let short = shorten_path(&s, &p, 6, 20);
        assert!(short.len() < p.len());
        assert_eq!(replay(s.clone(), &short), replay(s, &p));
    }

    #[test]
    fn target_table_replaces_a_nonoptimal_suffix() {
        let target = State::new(&[1], &[2]);
        let table = TargetTable::build_complete(2);
        let input = [6, 7];
        let short = shorten_with_target_table(&target, &input, &table);
        assert!(short.is_empty());
        assert_eq!(replay(target, &short), State::new(&[1], &[2]));
    }
}
