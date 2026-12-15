# Data model

The CodeHost pull-request observation retains lifecycle, head, mergeability, behind, blocked and individual commit statuses. Aggregate states other than `clean` or `behind` hold readiness unless a conflict or failed commit status takes precedence; `dirty` is a conflict. `behind` retains the update-before-wait behavior. No persistent state or migration is added.
