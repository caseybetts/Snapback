# Snapback project workflow

Snapback follows the systems engineering **V-model**. At the start of each task, identify the requirements section and the phase the human has requested. The human starts implementation and verification separately.

## Requirements and design

The human starts a cycle by adding a new section to [Requirements.md](Requirements.md). For that cycle, carry out the following steps in order.

1. Give each new requirement a unique, stable ID in the existing format (for example, `R01`). Check prior design mappings for IDs already assigned to unnumbered bullets. Reuse an existing mapping for the same requirement and continue the sequence for new ones. Preserve the human's wording.
2. Update [SystemDesign.md](SystemDesign.md). Trace the new IDs to the affected system behavior, constraints, and observable outcomes that system tests will check. Ask the human when ambiguity or a conflict requires a product decision. Record the answer where it affects the design.
3. Update [ComponentDesign.md](ComponentDesign.md) from the system design. Identify which components own each change, how their interfaces or interactions change, and how component tests will verify those interactions.
4. Update [UnitDesign.md](UnitDesign.md) from the component design. Describe the affected units, their expected behavior and edge cases, and their planned unit checks. Keep requirement IDs traceable through all affected design levels.

Proceed between design levels without waiting for approval unless further direction is needed. When the design is complete, summarize the changes and wait for the human to start coding.

## Implementation

When the human starts coding, implement all code changes required by the completed design. Once finished, stop and report what changed, which requirements it covers, and any outstanding issues. Wait for the human to start the testing goal.

## Verification and playtest

When the human starts testing, verify the implementation in this order. At each level, fix defects and rerun affected checks before advancing. If a later fix affects behavior already verified, rerun the relevant earlier checks as well.

1. Run unit tests against the unit design. Record results in [UnitTesting.md](UnitTesting.md).
2. Run component tests against the component design. Record results in [ComponentTesting.md](ComponentTesting.md).
3. Run system tests against the system design and requirements. Record results in [SystemTesting.md](SystemTesting.md).

For each run, identify the scenarios covered, fixes made, retest outcomes, and any failed or unverified checks. Stop after verification and report the results to the human. The human playtests the game and starts the next cycle by adding a new requirements section.
