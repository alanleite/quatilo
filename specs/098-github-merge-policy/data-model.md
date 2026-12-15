# Data model

A service can contain `merge: { method }`. A pull discovered for a merge step carries that method and the intended target branch when configured. The adapter compares the pull's current base and head to the expected values after reading policy. Previously persisted pulls have neither and follow the existing default. Preflight failure means no merge write occurred, so it is a definite refusal through the existing bounded path, distinct from an unknown write outcome. Pull identity and head guards stay unchanged.
