# Workspace session image

**Status**: Implemented

Companies choose their session environment by declaring an optional local image in their workspace. Studio and the Orchestrator carry it to the Runner. The Runner uses it without pulling, or its existing default when absent. A missing image fails with `image-missing`; credentials remain separately mounted.

Acceptance: fast tests verify selection, default compatibility, invalid names, and missing-image failure. The selected image must provide the existing OpenCode server interface.
