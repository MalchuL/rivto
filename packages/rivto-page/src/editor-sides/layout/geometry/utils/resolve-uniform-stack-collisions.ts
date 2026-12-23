/** Shares vertical displacement between stacks when a column uses "uniform" placement. */
import type { SideItemStack } from "../internal-types";

/**
 * Represents consecutive stacks that the "uniform" rule places together.
 * Each stack belongs to one block and can contain several side items.
 *
 * Imagine packing these stacks with exactly the requested gap. Each stack
 * has a preferred starting point for the whole group. For example, if the
 * second stack should start at 130px and needs 60px for the stack and gap
 * above it, its preferred group start is 70px. If the first stack prefers
 * 100px, their shared start is the average, 85px.
 *
 * All offsets use the same reference point, the start of the entire column.
 * The calculation subtracts the space for all earlier stacks, including
 * those outside this group, before comparing two neighboring groups.
 */
type UniformStackGroup = {
  /** Index of the first stack in this group, counting from zero in visual order. */
  readonly startIndex: number;
  /** Index just past the last stack. The group contains `endIndex - startIndex` stacks. */
  readonly endIndex: number;
  /** Sum of preferred starting points in CSS pixels. Each stack contributes once, regardless of item count. */
  readonly idealOffsetTotal: number;
  /** Average starting point. Add the space for preceding stacks to obtain each stack’s final top. */
  readonly meanOffset: number;
};

/**
 * Resolves collisions in "uniform" mode by moving neighboring stacks up or down
 * around their ideal positions until the required gap fits between them.
 *
 * Subtracting the height and gap of every preceding stack turns the minimum
 * spacing constraint into a simple ordering rule. Whenever two neighboring
 * offsets are out of order, use their mean weighted by the number of stacks.
 * Adding the preceding heights and gaps back restores the original coordinates.
 *
 * The resolved offsets form a monotonic sequence in this transformed space, so merging adjacent
 * conflicting groups visits and removes each group at most once.
 *
 * For example, two 50px stacks need 60px between their tops with a 10px gap.
 * Subtracting that distance exposes the conflict. The mean is taken per
 * stack, so A's two items have the same combined weight as B's one item.
 *
 * ```text
 *                         A (A1, A2)       B (B1)
 * Ideal top                  100             130
 * Subtract prefix          100 − 0         130 − 60
 *                            100      >       70
 *                              └─────┬───────┘
 * Shared offset               (100 + 70) / 2 = 85
 * Add prefix                85 + 0          85 + 60
 * Final top                   85             145
 * Shift                    ↑ 15px          ↓ 15px
 * ```
 *
 * @param stacks - Stacks in stable visual order with gaps included in each stack.
 * @param stackTops - Ideal stack positions replaced in place by their resolved tops.
 * @param gap - Minimum separation between consecutive stacks in CSS pixels.
 * @returns All stacks in a conflict group share a transformed offset, with individual tops restored in place.
 */
export function resolveUniformStackCollisions(
  stacks: readonly SideItemStack[],
  stackTops: number[],
  gap: number,
): void {
  // Each stack contains the items for one block. A uniform group spans one or
  // more consecutive stacks that need to move together to keep their gaps.
  const spaceBeforeStack: number[] = [];
  const stackGroups: UniformStackGroup[] = [];
  let precedingHeight = 0;
  for (const [index, stack] of stacks.entries()) {
    // precedingHeight is the space needed by all earlier stacks and their trailing gaps.
    // With 50px stacks and a 10px gap, the values in spaceBeforeStack are 0, 60, 120, ...
    spaceBeforeStack.push(precedingHeight);
    const idealOffset = stackTops[index]! - precedingHeight;
    stackGroups.push(createUniformStackGroup(index, index + 1, idealOffset));

    // After subtracting prefixes, equal offsets mean exactly one gap fits.
    // A smaller offset on the right means the two groups are too close.
    // Merging can pull the new group above its previous neighbor, so check again.
    while (
      stackGroups.length > 1 &&
      stackGroups.at(-2)!.meanOffset > stackGroups.at(-1)!.meanOffset
    ) {
      const rightGroup = stackGroups.pop()!;
      const leftGroup = stackGroups.pop()!;
      // Add totals so each stack gets one vote in the mean. Averaging the two
      // group means would give a single stack as much weight as a group of ten.
      stackGroups.push(
        createUniformStackGroup(
          leftGroup.startIndex,
          rightGroup.endIndex,
          leftGroup.idealOffsetTotal + rightGroup.idealOffsetTotal,
        ),
      );
    }
    precedingHeight += stack.height + gap;
  }

  // Restore each stack's own prefix. Stacks in one group share an offset
  // but end up at different tops, separated by the previous height and gap.
  for (const group of stackGroups) {
    for (let index = group.startIndex; index < group.endIndex; index += 1) {
      stackTops[index] = spaceBeforeStack[index]! + group.meanOffset;
    }
  }
}

/**
 * Groups consecutive stacks and calculates the shared offset that keeps them
 * as close as possible to their preferred positions under the "uniform" rule.
 *
 * Imagine the first two stacks in a column each contain one 50px note.
 * Note A should start at 100px and note B at 130px. With a 10px gap, their
 * tops must be 60px apart. Where should the pair start?
 *
 * - To keep A at 100px, the pair would start at 100px.
 * - To keep B at 130px, the pair would start at 130 − 50 − 10 = 70px.
 *
 * The mean, (100 + 70) / 2 = 85px, splits the 30px adjustment equally.
 *
 * ```text
 *          Preferred top     Final top       Movement
 * Note A       100px            85px          ↑ 15px
 * Note B       130px           145px          ↓ 15px
 * ```
 *
 * For any group size, the mean minimizes the sum of squared distances from
 * the stacks' preferred tops while keeping the required gaps between them.
 * When merging groups, add their totals and divide by the combined stack
 * count. This gives each stack equal weight even when the groups differ in size.
 *
 * @param startIndex - Index of the first stack in this group, counting from zero.
 * @param endIndex - Index just past the last stack. The group contains endIndex − startIndex stacks.
 * @param idealOffsetTotal - Sum of the preferred tops after subtracting the heights
 * and gaps of all stacks preceding each one in the column.
 * @returns A group with its index range, total and mean offset. Add the preceding
 * heights and gaps back to the mean to recover each stack's final top.
 */
function createUniformStackGroup(
  startIndex: number,
  endIndex: number,
  idealOffsetTotal: number,
): UniformStackGroup {
  return {
    startIndex,
    endIndex,
    idealOffsetTotal,
    meanOffset: idealOffsetTotal / (endIndex - startIndex),
  };
}
