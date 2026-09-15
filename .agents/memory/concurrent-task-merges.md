---
name: Concurrent changes
description: Validation rule when another task merges changes into files being edited.
---

When another task merges into files under active work, treat earlier checks for those files as stale.

**Why:** A concurrent merge can alter shared structure after a passing check, leaving the combined work invalid even though each task passed independently.

**How to apply:** Inspect the combined diff and rerun the checks and endpoint verification affected by the merged files before completion.