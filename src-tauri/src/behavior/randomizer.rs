//! Tiny deterministic PRNG (xorshift64*) used by the behavior engine.
//!
//! A dependency-free generator keeps randomness testable with fixed seeds and
//! avoids pulling in a crate for a handful of random choices per minute.

#[derive(Debug, Clone)]
pub struct Rng {
    state: u64,
}

impl Rng {
    pub fn new(seed: u64) -> Self {
        // Zero is a fixed point of xorshift, so substitute a non-zero constant.
        Self {
            state: if seed == 0 { 0x9E37_79B9_7F4A_7C15 } else { seed },
        }
    }

    pub fn next_u64(&mut self) -> u64 {
        let mut x = self.state;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.state = x;
        x.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }

    /// Uniform inclusive range `[low, high]`.
    pub fn range(&mut self, low: u64, high: u64) -> u64 {
        if high <= low {
            return low;
        }
        low + self.next_u64() % (high - low + 1)
    }

    /// Picks one name using weighted probabilities. Returns `None` when the
    /// list is empty or every weight is zero.
    pub fn pick_weighted<'a>(&mut self, items: &[(&'a str, u32)]) -> Option<&'a str> {
        let total: u32 = items.iter().map(|(_, weight)| *weight).sum();
        if total == 0 {
            return None;
        }
        let mut roll = (self.next_u64() % total as u64) as u32;
        for (name, weight) in items {
            if roll < *weight {
                return Some(name);
            }
            roll -= *weight;
        }
        items.last().map(|(name, _)| *name)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_seed_gives_same_sequence() {
        let mut a = Rng::new(42);
        let mut b = Rng::new(42);
        for _ in 0..10 {
            assert_eq!(a.next_u64(), b.next_u64());
        }
    }

    #[test]
    fn range_stays_within_bounds() {
        let mut rng = Rng::new(7);
        for _ in 0..500 {
            let value = rng.range(10, 20);
            assert!((10..=20).contains(&value));
        }
        assert_eq!(rng.range(5, 5), 5);
    }

    #[test]
    fn weighted_pick_respects_weights_and_skips_zero() {
        let mut rng = Rng::new(1234);
        let mut a = 0;
        let mut b = 0;
        for _ in 0..1000 {
            match rng.pick_weighted(&[("a", 3), ("b", 1), ("never", 0)]) {
                Some("a") => a += 1,
                Some("b") => b += 1,
                other => panic!("unexpected pick: {other:?}"),
            }
        }
        // Expect 75% a / 25% b; allow generous statistical slack.
        assert!(a > 650 && a < 850, "a={a}");
        assert!(b > 150 && b < 350, "b={b}");
        assert_eq!(rng.pick_weighted(&[]), None);
        assert_eq!(rng.pick_weighted(&[("x", 0)]), None);
    }
}
