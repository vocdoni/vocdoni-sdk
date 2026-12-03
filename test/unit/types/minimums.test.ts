import {
  ApprovalElection,
  BudgetElection,
  CensusType,
  Election,
  ElectionResultsTypeNames,
  EnvOptions,
  IVoteType,
  MultiChoiceElection,
  PublishedCensus,
  PublishedElection,
  QuadraticElection,
  Vote,
  VocdoniSDKClient,
} from '../../../src';

const census = new PublishedCensus(
  '43cbda11b9d1a322c03eac325eb8a7b72779b46a76f8a727cff94b539ed9b903',
  'ipfs://QmeowUvr4Q9SMBSB942QVzFAqQQYukbjLYXxwANH3oTxbf',
  CensusType.WEIGHTED
);

const baseParams = (voteType?: IVoteType) => ({
  title: 'Minimums',
  endDate: new Date().getTime() + 10000000,
  census,
  voteType,
});

const choices = [{ title: 'A' }, { title: 'B' }, { title: 'C' }];

describe('Ballot minimums', () => {
  describe('vote options', () => {
    it('should send no minimums by default', () => {
      const election = Election.from(baseParams());
      election.addQuestion('Q', 'D', choices);
      expect(election.generateVoteOptions()).toEqual({
        maxCount: 1,
        maxValue: 2,
        maxVoteOverwrites: 0,
        maxTotalCost: 0,
        costExponent: 1,
        minValue: 0,
        minTotalCost: 0,
      });
    });
    it('should send the minimums of the vote type', () => {
      const election = Election.from(baseParams({ minValue: 1, minTotalCost: 2, maxTotalCost: 4 }));
      election.addQuestion('Q', 'D', choices);
      expect(election.generateVoteOptions()).toMatchObject({ maxTotalCost: 4, minValue: 1, minTotalCost: 2 });
    });
    it('should send the minimums of typed elections', () => {
      const budget = BudgetElection.from({
        ...baseParams({ minTotalCost: 10 }),
        useCensusWeightAsBudget: false,
        maxBudget: 10,
      });
      budget.addQuestion('Q', 'D', choices);
      expect(budget.generateVoteOptions()).toMatchObject({ maxTotalCost: 10, minTotalCost: 10, minValue: 0 });

      const approval = ApprovalElection.from(baseParams({ minTotalCost: 1 }));
      approval.addQuestion('Q', 'D', choices);
      expect(approval.generateVoteOptions()).toMatchObject({ maxValue: 1, minTotalCost: 1 });
    });
    it('should reject a min value greater than the max value', () => {
      const election = Election.from(baseParams({ minValue: 3 }));
      election.addQuestion('Q', 'D', choices);
      expect(() => election.generateVoteOptions()).toThrow('Min value (3) cannot be greater than max value (2)');
    });
    it('should reject a min total cost greater than the max total cost', () => {
      const budget = BudgetElection.from({
        ...baseParams({ minTotalCost: 11 }),
        useCensusWeightAsBudget: false,
        maxBudget: 10,
      });
      budget.addQuestion('Q', 'D', choices);
      expect(() => budget.generateVoteOptions()).toThrow(
        'Min total cost (11) cannot be greater than max total cost (10)'
      );
    });
    it('should accept any min total cost when there is no max total cost', () => {
      const quadratic = QuadraticElection.from({ ...baseParams({ minTotalCost: 50 }), useCensusWeightAsBudget: true });
      quadratic.addQuestion('Q', 'D', choices);
      expect(quadratic.generateVoteOptions()).toMatchObject({ maxTotalCost: 0, minTotalCost: 50, costExponent: 2 });
    });
    it('should reject a cost exponent over 8 with a min total cost', () => {
      const election = Election.from(baseParams({ minTotalCost: 1, costExponent: 9 }));
      election.addQuestion('Q', 'D', choices);
      expect(() => election.generateVoteOptions()).toThrow(
        'Cost exponent cannot be greater than 8 when min total cost is set'
      );
      election.voteType.minTotalCost = 0;
      expect(election.generateVoteOptions()).toMatchObject({ costExponent: 9, minTotalCost: 0 });
    });
    it('should reject a min total cost no distinct-value ballot can reach', () => {
      const multichoice = MultiChoiceElection.from({
        ...baseParams({ minTotalCost: 4 }),
        maxNumberOfChoices: 2,
        canRepeatChoices: false,
      });
      multichoice.addQuestion('Q', 'D', choices);
      expect(() => multichoice.generateVoteOptions()).toThrow(
        'Min total cost (4) cannot be greater than the highest reachable ballot cost (3)'
      );

      const allChoices = MultiChoiceElection.from({
        ...baseParams({ minTotalCost: 3 }),
        maxNumberOfChoices: 3,
        canRepeatChoices: false,
      });
      allChoices.addQuestion('Q', 'D', choices);
      expect(allChoices.generateVoteOptions()).toMatchObject({ maxCount: 3, maxValue: 2, minTotalCost: 3 });
    });
    it('should reject a min value that makes every full ballot cost more than the max total cost', () => {
      const budget = BudgetElection.from({
        ...baseParams({ minValue: 4 }),
        useCensusWeightAsBudget: false,
        maxBudget: 10,
      });
      budget.addQuestion('Q', 'D', choices);
      expect(() => budget.generateVoteOptions()).toThrow(
        'Min value (4) makes every ballot cost at least 12, above max total cost (10)'
      );

      budget.voteType.minValue = 3;
      expect(budget.generateVoteOptions()).toMatchObject({ maxTotalCost: 10, minValue: 3 });
    });
    it('should reject a non-integer max total cost with a minimum', () => {
      const budget = BudgetElection.from({
        ...baseParams({ minValue: 1 }),
        useCensusWeightAsBudget: false,
        maxBudget: 10.5,
      });
      budget.addQuestion('Q', 'D', choices);
      expect(() => budget.generateVoteOptions()).toThrow('Max total cost must be a non-negative integer');
    });
    it('should bound the reachable cost search by the min total cost', () => {
      const election = Election.from(
        baseParams({ uniqueChoices: true, maxCount: 3e7, maxValue: 3e7, minTotalCost: 4294967295 })
      );
      election.addQuestion('Q', 'D', choices);
      expect(election.generateVoteOptions()).toMatchObject({ maxCount: 3e7, maxValue: 3e7, minTotalCost: 4294967295 });
    });
    it('should reject a non-integer cost exponent with a minimum before computing any power', () => {
      const election = Election.from(baseParams({ minTotalCost: 1, costExponent: 1.5 }));
      election.addQuestion('Q', 'D', choices);
      expect(() => election.generateVoteOptions()).toThrow('Cost exponent must be a non-negative integer');

      election.voteType.minTotalCost = 0;
      expect(election.generateVoteOptions()).toMatchObject({ costExponent: 1.5, minTotalCost: 0 });
    });
    it('should reject a min value or min total cost greater than the uint32 max', () => {
      const withMinValue = Election.from(baseParams({ minValue: 2 ** 32 }));
      withMinValue.addQuestion('Q', 'D', choices);
      expect(() => withMinValue.generateVoteOptions()).toThrow(
        'Min value (4294967296) cannot be greater than 4294967295'
      );

      const withMinTotalCost = Election.from(baseParams({ minTotalCost: 2 ** 32 }));
      withMinTotalCost.addQuestion('Q', 'D', choices);
      expect(() => withMinTotalCost.generateVoteOptions()).toThrow(
        'Min total cost (4294967296) cannot be greater than 4294967295'
      );

      const atMax = Election.from(baseParams({ minTotalCost: 4294967295 }));
      atMax.addQuestion('Q', 'D', choices);
      expect(() => atMax.generateVoteOptions()).toThrow(
        'Min total cost (4294967295) cannot be greater than the highest'
      );
    });
    it('should reject a min total cost no ballot can reach', () => {
      const approval = ApprovalElection.from(baseParams({ minTotalCost: 5 }));
      approval.addQuestion('Q', 'D', choices);
      expect(() => approval.generateVoteOptions()).toThrow(
        'Min total cost (5) cannot be greater than the highest reachable ballot cost (3)'
      );
      approval.voteType.minTotalCost = 3;
      expect(approval.generateVoteOptions()).toMatchObject({ maxValue: 1, minTotalCost: 3 });

      const election = Election.from(baseParams({ minTotalCost: 5, costExponent: 2 }));
      election.addQuestion('Q', 'D', choices);
      expect(() => election.generateVoteOptions()).toThrow(
        'Min total cost (5) cannot be greater than the highest reachable ballot cost (4)'
      );
    });
    it('should only count values from min value up when bounding unique ballots', () => {
      const params = { uniqueChoices: true, maxCount: 3, maxValue: 5, minValue: 5, minTotalCost: 10 };
      const election = Election.from(baseParams(params));
      election.addQuestion('Q', 'D', choices);
      expect(() => election.generateVoteOptions()).toThrow(
        'Min total cost (10) cannot be greater than the highest reachable ballot cost (5)'
      );
      election.voteType.minValue = 4;
      expect(() => election.generateVoteOptions()).toThrow('highest reachable ballot cost (9)');
      election.voteType.minValue = 3;
      expect(election.generateVoteOptions()).toMatchObject({ minValue: 3, minTotalCost: 10 });
    });
    it('should skip the reachable cost check when there is no max value', () => {
      const quadratic = QuadraticElection.from({ ...baseParams({ minTotalCost: 50 }), useCensusWeightAsBudget: true });
      quadratic.addQuestion('Q', 'D', choices);
      expect(quadratic.generateVoteOptions()).toMatchObject({ maxValue: 0, minTotalCost: 50 });
    });
    it('should reject negative or non-integer minimums', () => {
      const election = Election.from(baseParams({ minValue: -1 }));
      election.addQuestion('Q', 'D', choices);
      expect(() => election.generateVoteOptions()).toThrow('Min value must be a non-negative integer');
      election.voteType.minValue = 0;
      election.voteType.minTotalCost = 1.5;
      expect(() => election.generateVoteOptions()).toThrow('Min total cost must be a non-negative integer');
    });
  });

  describe('create election', () => {
    it('should reject an election without questions before any vote option is generated', async () => {
      const client = new VocdoniSDKClient({ env: EnvOptions.DEV });
      const approval = ApprovalElection.from(baseParams());
      await expect(client.createElectionSteps(approval).next()).rejects.toThrow(
        'The metadata needs to have at least one question'
      );
    });
    it('should reject an abstaining multichoice election without questions with the metadata error', async () => {
      const client = new VocdoniSDKClient({ env: EnvOptions.DEV });
      const multichoice = MultiChoiceElection.from({ ...baseParams(), maxNumberOfChoices: 2, canAbstain: true });
      await expect(client.createElectionSteps(multichoice).next()).rejects.toThrow(
        'The metadata needs to have at least one question'
      );
    });
  });

  describe('checkVote', () => {
    const voteType: IVoteType = {
      uniqueChoices: false,
      maxCount: 3,
      maxValue: 5,
      costExponent: 1,
      minValue: 0,
      minTotalCost: 0,
    };

    it('should accept any ballot without minimums', () => {
      expect(PublishedElection.checkVote(new Vote([]), voteType)).toBeUndefined();
      expect(PublishedElection.checkVote(new Vote([0, 0, 0]), voteType)).toBeUndefined();
    });
    it('should reject a value below the min value', () => {
      const withMin = { ...voteType, minValue: 1 };
      expect(PublishedElection.checkVote(new Vote([1, 5]), withMin)).toBeUndefined();
      expect(PublishedElection.checkVote(new Vote([]), withMin)).toBeUndefined();
      expect(() => PublishedElection.checkVote(new Vote([1, 0]), withMin)).toThrow(
        'Invalid choice value, minimum is 1'
      );
    });
    it('should reject a total cost below the min total cost', () => {
      const withMin = { ...voteType, minTotalCost: 3 };
      expect(PublishedElection.checkVote(new Vote([1, 2]), withMin)).toBeUndefined();
      expect(() => PublishedElection.checkVote(new Vote([1, 1]), withMin)).toThrow(
        'Total cost is below the minimum of 3'
      );
      expect(() => PublishedElection.checkVote(new Vote([]), withMin)).toThrow('Total cost is below the minimum of 3');
    });
    it('should reject non-integer values only when a minimum is enforced', () => {
      expect(PublishedElection.checkVote(new Vote([1.5]), voteType)).toBeUndefined();
      expect(() => PublishedElection.checkVote(new Vote([1.5]), { ...voteType, minValue: 1 })).toThrow(
        'Invalid choice value, values must be integers'
      );
      expect(() => PublishedElection.checkVote(new Vote([1.5]), { ...voteType, minTotalCost: 1 })).toThrow(
        'Invalid choice value, values must be integers'
      );
      expect(PublishedElection.checkVote(new Vote([BigInt(2)]), { ...voteType, minValue: 1 })).toBeUndefined();
    });
    it('should count every field with cost exponent 0, as 0^0 = 1', () => {
      const withMin = { ...voteType, costExponent: 0, minTotalCost: 2 };
      expect(PublishedElection.checkVote(new Vote([0, 0]), withMin)).toBeUndefined();
      expect(() => PublishedElection.checkVote(new Vote([0]), withMin)).toThrow('Total cost is below the minimum of 2');
    });
    it('should apply the minimums in typed elections', () => {
      const resultsType = {
        name: ElectionResultsTypeNames.QUADRATIC,
        properties: { useCensusWeightAsBudget: false, maxBudget: 20, forceFullBudget: false, minStep: 1 },
      } as any;
      const quadratic = { ...voteType, maxValue: 0, maxTotalCost: 20, costExponent: 2, minTotalCost: 9 };
      expect(QuadraticElection.checkVote(new Vote([3, 0, 0]), resultsType, quadratic)).toBeUndefined();
      expect(() => QuadraticElection.checkVote(new Vote([2, 2, 0]), resultsType, quadratic)).toThrow(
        'Total cost is below the minimum of 9'
      );

      const approval = { ...voteType, maxValue: 1, minTotalCost: 1 };
      expect(ApprovalElection.checkVote(new Vote([0, 1, 0]), approval)).toBeUndefined();
      expect(() => ApprovalElection.checkVote(new Vote([0, 0, 0]), approval)).toThrow(
        'Total cost is below the minimum of 1'
      );
    });
  });
});
