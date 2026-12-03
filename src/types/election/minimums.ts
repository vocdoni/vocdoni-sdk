import invariant from 'tiny-invariant';
import { IVoteType } from './election';
import { Vote } from '../vote';

/**
 * The highest `costExponent` the chain accepts when `minTotalCost` is set: the minimum cost has no early bound,
 * so the chain refuses to compute larger powers.
 */
export const MAX_COST_EXPONENT_WITH_MIN_TOTAL_COST = 8;

/**
 * The highest value the chain can encode for the ballot minimums, which are sent as proto uint32.
 */
export const MAX_UINT32 = 4294967295;

interface VoteOptions {
  maxCount: number;
  maxValue: number;
  maxVoteOverwrites: number;
  maxTotalCost: number;
  costExponent: number;
}

/**
 * The shape of the ballots an election accepts, as the vote options describe them.
 */
interface BallotShape {
  /** Whether every value of a ballot must be distinct */
  uniqueValues: boolean;
  /** Whether a ballot must have exactly maxCount fields */
  fullBallot: boolean;
}

/**
 * Adds the ballot minimums of the vote type to the vote options sent to the chain, rejecting the combinations
 * `NewProcessTx` refuses, and the ones the SDK rejects because no ballot can satisfy them.
 *
 * @param options - The vote options without minimums
 * @param voteType - The vote type holding the minimums
 * @param ballot - The ballot shape the election accepts
 */
export function withVoteMinimums(
  options: VoteOptions,
  voteType: IVoteType,
  ballot: BallotShape
): VoteOptions & { minValue: number; minTotalCost: number } {
  const minValue = voteType.minValue ?? 0;
  const minTotalCost = voteType.minTotalCost ?? 0;

  invariant(Number.isInteger(minValue) && minValue >= 0, 'Min value must be a non-negative integer');
  invariant(Number.isInteger(minTotalCost) && minTotalCost >= 0, 'Min total cost must be a non-negative integer');
  invariant(minValue <= MAX_UINT32, 'Min value (' + minValue + ') cannot be greater than ' + MAX_UINT32);
  invariant(minTotalCost <= MAX_UINT32, 'Min total cost (' + minTotalCost + ') cannot be greater than ' + MAX_UINT32);
  // The bounds below use BigInt powers, which only accept integers
  if (minValue > 0 || minTotalCost > 0) {
    invariant(Number.isInteger(options.maxCount) && options.maxCount >= 0, 'Max count must be a non-negative integer');
    invariant(Number.isInteger(options.maxValue) && options.maxValue >= 0, 'Max value must be a non-negative integer');
    invariant(
      Number.isInteger(options.costExponent) && options.costExponent >= 0,
      'Cost exponent must be a non-negative integer'
    );
    invariant(
      Number.isInteger(options.maxTotalCost) && options.maxTotalCost >= 0,
      'Max total cost must be a non-negative integer'
    );
  }
  invariant(
    !(options.maxValue > 0 && minValue > options.maxValue),
    'Min value (' + minValue + ') cannot be greater than max value (' + options.maxValue + ')'
  );
  invariant(
    !(options.maxTotalCost > 0 && minTotalCost > options.maxTotalCost),
    'Min total cost (' + minTotalCost + ') cannot be greater than max total cost (' + options.maxTotalCost + ')'
  );
  invariant(
    !(minTotalCost > 0 && options.costExponent > MAX_COST_EXPONENT_WITH_MIN_TOTAL_COST),
    'Cost exponent cannot be greater than ' + MAX_COST_EXPONENT_WITH_MIN_TOTAL_COST + ' when min total cost is set'
  );
  if (minTotalCost > 0 && options.maxValue > 0) {
    const maxReachableCost = highestBallotCost(options, ballot.uniqueValues, minValue, minTotalCost);
    invariant(
      BigInt(minTotalCost) <= maxReachableCost,
      'Min total cost (' +
        minTotalCost +
        ') cannot be greater than the highest reachable ballot cost (' +
        maxReachableCost +
        ')'
    );
  }
  // Every field of a full ballot is at least minValue, so the cheapest ballot is maxCount * minValue^costExponent.
  // 1^n is 1 for any n, otherwise the power is only computed for exponents the chain also accepts with minTotalCost
  if (
    ballot.fullBallot &&
    minValue > 0 &&
    options.maxTotalCost > 0 &&
    (minValue === 1 || options.costExponent <= MAX_COST_EXPONENT_WITH_MIN_TOTAL_COST)
  ) {
    const minBallotCost = BigInt(options.maxCount) * BigInt(minValue) ** BigInt(options.costExponent);
    invariant(
      minBallotCost <= BigInt(options.maxTotalCost),
      'Min value (' +
        minValue +
        ') makes every ballot cost at least ' +
        minBallotCost +
        ', above max total cost (' +
        options.maxTotalCost +
        ')'
    );
  }

  return { ...options, minValue, minTotalCost };
}

/**
 * The highest Σ value^costExponent of a ballot with values in [minValue, maxValue]. Without unique values every field
 * takes maxValue; with unique values the best ballot takes the k highest distinct values,
 * k = min(maxCount, maxValue - minValue + 1).
 * The sum stops once it reaches minTotalCost, which is all the caller compares it with.
 */
function highestBallotCost(
  options: VoteOptions,
  uniqueValues: boolean,
  minValue: number,
  minTotalCost: number
): bigint {
  const exponent = BigInt(options.costExponent);
  if (!uniqueValues) {
    return BigInt(options.maxCount) * BigInt(options.maxValue) ** exponent;
  }
  const distinctValues = Math.min(options.maxCount, options.maxValue - minValue + 1);
  // 0^0 = 1, so every distinct value costs 1 and the sum needs no loop
  if (exponent === BigInt(0)) {
    return BigInt(distinctValues);
  }
  const target = BigInt(minTotalCost);
  let cost = BigInt(0);
  for (let i = 0; i < distinctValues && cost < target; i++) {
    cost += BigInt(options.maxValue - i) ** exponent;
  }
  return cost;
}

/**
 * Checks a vote against the ballot minimums of the vote type, as the chain does: every value is at least
 * `minValue`, and Σ value^costExponent (with 0^0 = 1) is at least `minTotalCost`. A minimum of 0 is not enforced.
 *
 * @param vote - The vote to check
 * @param voteType - The vote type of the election
 */
export function checkVoteMinimums(vote: Vote, voteType: IVoteType): void {
  const minValue = voteType.minValue ?? 0;
  if (minValue > 0) {
    if (!vote.votes.every(isIntegerValue)) {
      throw new Error('Invalid choice value, values must be integers');
    }
    vote.votes.forEach((value) => {
      if (BigInt(value) < BigInt(minValue)) {
        throw new Error('Invalid choice value, minimum is ' + minValue);
      }
    });
  }

  const minTotalCost = voteType.minTotalCost ?? 0;
  if (minTotalCost > 0) {
    if (!vote.votes.every(isIntegerValue)) {
      throw new Error('Invalid choice value, values must be integers');
    }
    const exponent = BigInt(voteType.costExponent ?? 1);
    const totalCost = vote.votes.reduce<bigint>((acc, value) => acc + BigInt(value) ** exponent, BigInt(0));
    if (totalCost < BigInt(minTotalCost)) {
      throw new Error('Total cost is below the minimum of ' + minTotalCost);
    }
  }
}

/**
 * Votes hold `bigint` values as well as numbers, and a bigint is always an integer.
 */
function isIntegerValue(value: number | bigint): boolean {
  return typeof value === 'bigint' || Number.isInteger(value);
}
