use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::time::{Duration, Instant};

pub mod hybrid;
pub mod shorten;
pub mod state;
pub mod target_table;
pub use state::{INVERSE_MOVE, State, apply_move, canonical_state, inverse_path, replay};
const NONE: u32 = u32::MAX;

fn fingerprint(state: &State) -> u64 {
    let mut hasher = DefaultHasher::new();
    state.hash(&mut hasher);
    hasher.finish()
}

#[derive(Debug)]
struct Node {
    state: State,
    parent: u32,
    movement: u8,
    depth: u16,
    hash_next: u32,
}

struct Tree {
    nodes: Vec<Node>,
    heads: HashMap<u64, u32>,
    layer: Vec<u32>,
    depth: u16,
}

impl Tree {
    fn new(root: State) -> Self {
        let hash = fingerprint(&root);
        let node = Node {
            state: root,
            parent: NONE,
            movement: u8::MAX,
            depth: 0,
            hash_next: NONE,
        };
        Self {
            nodes: vec![node],
            heads: HashMap::from([(hash, 0)]),
            layer: vec![0],
            depth: 0,
        }
    }

    fn find(&self, state: &State) -> Option<u32> {
        let mut index = *self.heads.get(&fingerprint(state))?;
        loop {
            let node = &self.nodes[index as usize];
            if node.state == *state {
                return Some(index);
            }
            if node.hash_next == NONE {
                return None;
            }
            index = node.hash_next;
        }
    }

    fn insert(&mut self, state: State, parent: u32, movement: u8) -> (u32, bool) {
        if let Some(index) = self.find(&state) {
            return (index, false);
        }
        let hash = fingerprint(&state);
        let head = self.heads.get(&hash).copied().unwrap_or(NONE);
        let index = self.nodes.len() as u32;
        let depth = self.nodes[parent as usize].depth + 1;
        self.nodes.push(Node {
            state,
            parent,
            movement,
            depth,
            hash_next: head,
        });
        self.heads.insert(hash, index);
        (index, true)
    }
}

#[derive(Debug, PartialEq)]
pub enum StopReason {
    Solved,
    DepthExhausted,
    NodeBudget,
    TimeBudget,
    LengthBound,
}

#[derive(Debug)]
pub struct SearchResult {
    pub path: Option<Vec<u8>>,
    pub reason: StopReason,
    pub expanded: u64,
    pub generated: u64,
    pub visited: usize,
    pub elapsed: Duration,
}

pub struct Limits {
    pub max_depth: u16,
    pub max_expanded: u64,
    pub max_total_length: usize,
    pub time_limit: Option<Duration>,
}

fn path_from_root(tree: &Tree, mut index: u32) -> Vec<u8> {
    let mut path = Vec::new();
    while tree.nodes[index as usize].parent != NONE {
        let node = &tree.nodes[index as usize];
        path.push(node.movement);
        index = node.parent;
    }
    path.reverse();
    path
}

fn path_to_root(tree: &Tree, mut index: u32) -> Vec<u8> {
    let mut path = Vec::new();
    while tree.nodes[index as usize].parent != NONE {
        let node = &tree.nodes[index as usize];
        path.push(INVERSE_MOVE[node.movement as usize]);
        index = node.parent;
    }
    path
}

fn result(
    started: Instant,
    forward: &Tree,
    backward: &Tree,
    path: Option<Vec<u8>>,
    reason: StopReason,
    expanded: u64,
    generated: u64,
) -> SearchResult {
    let met = path.is_some();
    SearchResult {
        path,
        reason,
        expanded,
        generated,
        visited: forward.nodes.len() + backward.nodes.len() - usize::from(met),
        elapsed: started.elapsed(),
    }
}

pub fn bidirectional_bfs(initial: State, limits: &Limits) -> SearchResult {
    let started = Instant::now();
    let target = State::new(&[1], &[2]);
    if initial == target {
        return SearchResult {
            path: Some(vec![]),
            reason: StopReason::Solved,
            expanded: 0,
            generated: 0,
            visited: 1,
            elapsed: started.elapsed(),
        };
    }
    let mut forward = Tree::new(initial);
    let mut backward = Tree::new(target);
    let mut expanded = 0;
    let mut generated = 0;
    let mut length_pruned = false;

    while forward.depth + backward.depth < limits.max_depth {
        if forward.layer.is_empty() && backward.layer.is_empty() {
            break;
        }
        let expand_forward = backward.layer.is_empty()
            || (!forward.layer.is_empty() && forward.layer.len() <= backward.layer.len());
        let (tree, other) = if expand_forward {
            (&mut forward, &backward)
        } else {
            (&mut backward, &forward)
        };
        let layer = std::mem::take(&mut tree.layer);
        let mut following = Vec::new();
        for parent in layer {
            if expanded >= limits.max_expanded {
                return result(
                    started,
                    &forward,
                    &backward,
                    None,
                    StopReason::NodeBudget,
                    expanded,
                    generated,
                );
            }
            if limits
                .time_limit
                .is_some_and(|limit| started.elapsed() >= limit)
            {
                return result(
                    started,
                    &forward,
                    &backward,
                    None,
                    StopReason::TimeBudget,
                    expanded,
                    generated,
                );
            }
            expanded += 1;
            let incoming = tree.nodes[parent as usize].movement;
            let state = tree.nodes[parent as usize].state.clone();
            for movement in 0..14u8 {
                if incoming != u8::MAX && INVERSE_MOVE[movement as usize] == incoming {
                    continue;
                }
                let successor = apply_move(&state, movement);
                if successor == state {
                    continue;
                }
                generated += 1;
                if successor.total_len() > limits.max_total_length {
                    length_pruned = true;
                    continue;
                }
                let (child, inserted) = tree.insert(successor, parent, movement);
                if !inserted {
                    continue;
                }
                following.push(child);
                if let Some(other_index) = other.find(&tree.nodes[child as usize].state) {
                    let pair = if expand_forward {
                        (child, other_index)
                    } else {
                        (other_index, child)
                    };
                    let mut path = path_from_root(&forward, pair.0);
                    path.extend(path_to_root(&backward, pair.1));
                    return result(
                        started,
                        &forward,
                        &backward,
                        Some(path),
                        StopReason::Solved,
                        expanded,
                        generated,
                    );
                }
            }
        }
        tree.layer = following;
        tree.depth += 1;
    }
    let reason = if length_pruned {
        StopReason::LengthBound
    } else {
        StopReason::DepthExhausted
    };
    result(
        started, &forward, &backward, None, reason, expanded, generated,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn official_one_move_example() {
        let state = State::new(&[1, 2], &[2]);
        assert_eq!(apply_move(&state, 3), State::new(&[1], &[2]));
    }

    #[test]
    fn every_move_is_reversed_by_the_official_inverse() {
        let state = State::new(&[1, 2, -1], &[2, 1]);
        for movement in 0..14u8 {
            let moved = apply_move(&state, movement);
            assert_eq!(apply_move(&moved, INVERSE_MOVE[movement as usize]), state);
        }
    }

    #[test]
    fn proves_a_two_move_shortest_path() {
        let limits = Limits {
            max_depth: 1,
            max_expanded: 100,
            max_total_length: 100,
            time_limit: None,
        };
        assert_eq!(
            bidirectional_bfs(State::new(&[-1], &[-2]), &limits).reason,
            StopReason::DepthExhausted
        );
        let limits = Limits {
            max_depth: 2,
            ..limits
        };
        let found = bidirectional_bfs(State::new(&[-1], &[-2]), &limits);
        assert_eq!(found.path.as_ref().map(Vec::len), Some(2));
    }
}
