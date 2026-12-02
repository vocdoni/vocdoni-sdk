import { CAbundle, ProofCA, ProofCA_Type, Tx, VoteEnvelope } from '@vocdoni/proto/vochain';
import { VoteCore } from '../../../../src/core/vote';
import { CspProofType } from '../../../../src/services/csp';
import { CspCensus, Vote } from '../../../../src/types';
import { CensusTypeEnum } from '../../../../src/api/election';
import { CensusType, CspCensusProof, PublishedElection } from '../../../../src';

const ELECTION_ID = '934234098f1c8d4b7d0c73f2f6b0d2b3a2f7b0e1c2d3e4f5a6b7c8d9e0f1a2b3';
const ADDRESS = '0x0000000000000000000000000000000000000001';
const CENSUS_ROOT = '0x02' + 'a1'.repeat(32);
const CSP_URL = 'https://csp.example/v1';

describe('Vote core tests', () => {
  describe('encodeVoteWeight', () => {
    const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
    const RANGE_ERROR = 'Vote weight must be an integer in the range [1, 2^160)';

    it('should encode the weight as minimal big-endian bytes, like Go big.Int.Bytes()', () => {
      expect(hex(VoteCore.encodeVoteWeight(1n))).toEqual('01');
      expect(hex(VoteCore.encodeVoteWeight(10n))).toEqual('0a');
      expect(hex(VoteCore.encodeVoteWeight(256n))).toEqual('0100');
    });
    it('should accept token-scale weights that exceed 64 bits', () => {
      // 20 tokens at 18 decimals: above 2^64-1, well inside the chain's 2^160 bound
      expect(hex(VoteCore.encodeVoteWeight(20_000000000000000000n))).toEqual('01158e460913d00000');
    });
    it('should encode the largest weight the chain accepts', () => {
      const max = (1n << 160n) - 1n;
      expect(hex(VoteCore.encodeVoteWeight(max))).toEqual('ff'.repeat(20));
    });
    it('should accept safe integers given as number', () => {
      expect(hex(VoteCore.encodeVoteWeight(5 as unknown as bigint))).toEqual('05');
    });
    it('should throw when the weight is out of the range the chain accepts', () => {
      expect(() => VoteCore.encodeVoteWeight(1n << 160n)).toThrow(RANGE_ERROR);
      expect(() => VoteCore.encodeVoteWeight(-1n)).toThrow(RANGE_ERROR);
    });
    it('should reject a zero weight instead of encoding it', () => {
      expect(() => VoteCore.encodeVoteWeight(0n)).toThrow(RANGE_ERROR);
    });
    it('should throw when the weight is not an integer', () => {
      expect(() => VoteCore.encodeVoteWeight(1.5 as unknown as bigint)).toThrow(RANGE_ERROR);
      expect(() => VoteCore.encodeVoteWeight('0x5' as unknown as bigint)).toThrow(RANGE_ERROR);
      expect(() => VoteCore.encodeVoteWeight('1.5' as unknown as bigint)).toThrow(RANGE_ERROR);
    });
    it('should accept decimal strings, as produced by serializing a bigint weight', () => {
      expect(hex(VoteCore.encodeVoteWeight('256' as unknown as bigint))).toEqual('0100');
      expect(hex(VoteCore.encodeVoteWeight('20000000000000000000' as unknown as bigint))).toEqual('01158e460913d00000');
    });
    it('should point to bigint or string for numbers that lost precision', () => {
      expect(() => VoteCore.encodeVoteWeight(2e19 as unknown as bigint)).toThrow(
        'Vote weight is outside the safe integer range and has lost precision as a number; pass it as a bigint or string'
      );
    });
  });

  describe('cspProofCA', () => {
    const WEIGHT_KEY = '02' + '11'.repeat(32);
    const WEIGHT_SIG = '22'.repeat(65);
    const PROOF_SIG = '33'.repeat(65);

    it('should produce ECDSA_BLIND type and include the weight certificate when one is given', () => {
      const proof = {
        address: ADDRESS,
        signature: PROOF_SIG,
        weight: 42n,
        weightCertificate: { weightKey: WEIGHT_KEY, signature: WEIGHT_SIG },
      };
      const ca = VoteCore.cspProofCA(ELECTION_ID, proof);
      expect(ca.type).toBe(ProofCA_Type.ECDSA_BLIND);
      expect(Buffer.from(ca.weightCertificate.weightKey).toString('hex')).toBe(WEIGHT_KEY);
      expect(Buffer.from(ca.weightCertificate.signature).toString('hex')).toBe(WEIGHT_SIG);
    });

    it('should produce ECDSA_BLIND_PIDSALTED with no weightCertificate when none is given', () => {
      const proof = { address: ADDRESS, signature: PROOF_SIG, weight: 42n };
      const ca = VoteCore.cspProofCA(ELECTION_ID, proof);
      expect(ca.type).toBe(ProofCA_Type.ECDSA_BLIND_PIDSALTED);
      expect(ca.weightCertificate).toBeUndefined();
    });

    it('should throw when a weight certificate is combined with a non-ECDSA_BLIND proof type', () => {
      const proof = {
        address: ADDRESS,
        signature: PROOF_SIG,
        weight: 42n,
        weightCertificate: { weightKey: WEIGHT_KEY, signature: WEIGHT_SIG },
        proof_type: CspProofType.ECDSA_BLIND_PIDSALTED,
      };
      expect(() => VoteCore.cspProofCA(ELECTION_ID, proof)).toThrow(
        'A weight certificate is only valid on an ECDSA_BLIND proof'
      );
    });

    it('should require the weight certificate on OFF_CHAIN_CA_V3_BLIND elections', () => {
      const proof = { address: ADDRESS, signature: PROOF_SIG, weight: 42n };
      expect(() => VoteCore.cspProofCA(ELECTION_ID, proof, CensusTypeEnum.OFF_CHAIN_CA_V3_BLIND)).toThrow(
        'OFF_CHAIN_CA_V3_BLIND elections require the weight certificate'
      );
    });

    it('should produce ECDSA_BLIND on OFF_CHAIN_CA_V3_BLIND elections with a weight certificate', () => {
      const proof = {
        address: ADDRESS,
        signature: PROOF_SIG,
        weight: 42n,
        weightCertificate: { weightKey: WEIGHT_KEY, signature: WEIGHT_SIG },
      };
      const ca = VoteCore.cspProofCA(ELECTION_ID, proof, CensusTypeEnum.OFF_CHAIN_CA_V3_BLIND);
      expect(ca.type).toBe(ProofCA_Type.ECDSA_BLIND);
    });

    it('should default to ECDSA on OFF_CHAIN_CA_V3_ECDSA elections', () => {
      const proof = { address: ADDRESS, signature: PROOF_SIG, weight: 42n };
      const ca = VoteCore.cspProofCA(ELECTION_ID, proof, CensusTypeEnum.OFF_CHAIN_CA_V3_ECDSA);
      expect(ca.type).toBe(ProofCA_Type.ECDSA);
    });

    it('should throw when a weight certificate is given on OFF_CHAIN_CA_V3_ECDSA elections', () => {
      const proof = {
        address: ADDRESS,
        signature: PROOF_SIG,
        weight: 42n,
        weightCertificate: { weightKey: WEIGHT_KEY, signature: WEIGHT_SIG },
      };
      expect(() => VoteCore.cspProofCA(ELECTION_ID, proof, CensusTypeEnum.OFF_CHAIN_CA_V3_ECDSA)).toThrow(
        'A weight certificate is only valid on OFF_CHAIN_CA_V3_BLIND elections'
      );
    });

    it('should default to ECDSA_BLIND_PIDSALTED on OFF_CHAIN_CA_V2 elections without a certificate', () => {
      const proof = { address: ADDRESS, signature: PROOF_SIG, weight: 42n };
      const ca = VoteCore.cspProofCA(ELECTION_ID, proof, CensusTypeEnum.OFF_CHAIN_CA_V2);
      expect(ca.type).toBe(ProofCA_Type.ECDSA_BLIND_PIDSALTED);
    });

    it('should reject a weight certificate given as a plain string', () => {
      const proof = { address: ADDRESS, signature: PROOF_SIG, weight: 42n, weightCertificate: 'abcd' as any };
      expect(() => VoteCore.cspProofCA(ELECTION_ID, proof)).toThrow(
        'Invalid weight certificate: expected { weightKey, signature }'
      );
    });

    it('should reject a non-hex weightKey', () => {
      const proof = {
        address: ADDRESS,
        signature: PROOF_SIG,
        weight: 42n,
        weightCertificate: { weightKey: '02' + 'zz'.repeat(32), signature: WEIGHT_SIG },
      };
      expect(() => VoteCore.cspProofCA(ELECTION_ID, proof)).toThrow('weightKey must be a hex string');
    });

    it('should reject a weightKey that is not 33 bytes', () => {
      const proof = {
        address: ADDRESS,
        signature: PROOF_SIG,
        weight: 42n,
        weightCertificate: { weightKey: '11'.repeat(32), signature: WEIGHT_SIG },
      };
      expect(() => VoteCore.cspProofCA(ELECTION_ID, proof)).toThrow('weightKey must be 33 bytes, got 32');
    });

    it('should reject a weight certificate signature that is not 65 bytes', () => {
      const proof = {
        address: ADDRESS,
        signature: PROOF_SIG,
        weight: 42n,
        weightCertificate: { weightKey: WEIGHT_KEY, signature: '22'.repeat(64) },
      };
      expect(() => VoteCore.cspProofCA(ELECTION_ID, proof)).toThrow('signature must be 65 bytes, got 64');
    });

    it('should accept a 0x-prefixed weightKey and signature', () => {
      const proof = {
        address: ADDRESS,
        signature: PROOF_SIG,
        weight: 42n,
        weightCertificate: { weightKey: '0x' + WEIGHT_KEY, signature: '0x' + WEIGHT_SIG },
      };
      const ca = VoteCore.cspProofCA(ELECTION_ID, proof);
      expect(Buffer.from(ca.weightCertificate.weightKey).toString('hex')).toBe(WEIGHT_KEY);
      expect(Buffer.from(ca.weightCertificate.signature).toString('hex')).toBe(WEIGHT_SIG);
    });

    it('should round-trip the weight certificate through protobuf encoding', () => {
      const proof = {
        address: ADDRESS,
        signature: PROOF_SIG,
        weight: 42n,
        weightCertificate: { weightKey: WEIGHT_KEY, signature: WEIGHT_SIG },
      };
      const ca = VoteCore.cspProofCA(ELECTION_ID, proof);
      const decoded = ProofCA.decode(ProofCA.encode(ca).finish());
      expect(Buffer.from(decoded.weightCertificate.weightKey).toString('hex')).toBe(WEIGHT_KEY);
      expect(Buffer.from(decoded.weightCertificate.signature).toString('hex')).toBe(WEIGHT_SIG);
    });
  });

  describe('generateVoteTransaction', () => {
    it('should surface the reason when a V3_BLIND vote lacks its certificate', () => {
      const election = {
        id: ELECTION_ID,
        census: new CspCensus(CENSUS_ROOT, CSP_URL, CensusTypeEnum.OFF_CHAIN_CA_V3_BLIND),
      };
      expect(() =>
        VoteCore.generateVoteTransaction(
          election as any,
          { address: ADDRESS, signature: '33'.repeat(65) },
          new Vote([1])
        )
      ).toThrow(
        'The poll vote envelope could not be generated: OFF_CHAIN_CA_V3_BLIND elections require the weight certificate'
      );
    });
  });

  describe('cspCaBundle', () => {
    it('should build a bundle without weight when none is given', () => {
      const bundle = VoteCore.cspCaBundle(ELECTION_ID, ADDRESS);
      expect(Buffer.from(bundle.processId).toString('hex')).toEqual(ELECTION_ID);
      expect(Buffer.from(bundle.address).toString('hex')).toEqual(ADDRESS.slice(2));
      expect(bundle.voteWeight).toBeUndefined();
      const decoded = CAbundle.decode(VoteCore.encodeCspCaBundle(bundle));
      expect(decoded.voteWeight).toBeUndefined();
    });
    it('should include the minimal weight encoding in the bundle', () => {
      const bundle = VoteCore.cspCaBundle(ELECTION_ID, ADDRESS, 42n);
      expect(Buffer.from(bundle.voteWeight).toString('hex')).toEqual('2a');
    });
    it('should treat a null weight as no weight', () => {
      const bundle = VoteCore.cspCaBundle(ELECTION_ID, ADDRESS, null);
      expect(bundle.voteWeight).toBeUndefined();
    });
    it('should round trip through the protobuf encoding', () => {
      const bundle = VoteCore.cspCaBundle(ELECTION_ID, ADDRESS, 42n);
      const decoded = CAbundle.decode(VoteCore.encodeCspCaBundle(bundle));
      expect(Buffer.from(decoded.processId).toString('hex')).toEqual(Buffer.from(bundle.processId).toString('hex'));
      expect(Buffer.from(decoded.address).toString('hex')).toEqual(Buffer.from(bundle.address).toString('hex'));
      expect(Buffer.from(decoded.voteWeight).toString('hex')).toEqual('2a');
    });
    it('should encode weighted and unweighted bundles differently', () => {
      const unweighted = VoteCore.encodeCspCaBundle(VoteCore.cspCaBundle(ELECTION_ID, ADDRESS));
      const weighted = VoteCore.encodeCspCaBundle(VoteCore.cspCaBundle(ELECTION_ID, ADDRESS, 1n));
      expect(Buffer.from(weighted).toString('hex')).not.toEqual(Buffer.from(unweighted).toString('hex'));
    });
  });

  describe('generateVoteTransaction', () => {
    it('should refuse to build a vote for an anonymous election', () => {
      const election = { id: ELECTION_ID, electionType: { anonymous: true }, census: { type: 'weighted' } };
      expect(() => VoteCore.generateVoteTransaction(election as any, null, { votes: [0] } as any)).toThrow(
        'Anonymous voting is not supported'
      );
    });
    const METADATA_HASH = 'aa'.repeat(32);
    const cspProof: CspCensusProof = { address: ADDRESS, signature: 'bb'.repeat(65) };
    const election = (metadataHash?: string) =>
      ({ id: ELECTION_ID, census: { type: CensusType.CSP }, metadataHash } as unknown as PublishedElection);
    const decodeEnvelope = (tx: Uint8Array): VoteEnvelope => {
      const { payload } = Tx.decode(tx);
      if (payload?.$case !== 'vote') throw new Error('not a vote transaction');
      return payload.vote;
    };
    const hex = (bytes?: Uint8Array) => Buffer.from(bytes ?? []).toString('hex');

    it('should attest the election metadata hash', () => {
      const { tx } = VoteCore.generateVoteTransaction(election(METADATA_HASH), cspProof, new Vote([1]));
      expect(hex(decodeEnvelope(tx).metadataHash)).toEqual(METADATA_HASH);
    });
    it('should accept a 0x-prefixed metadata hash', () => {
      const { tx } = VoteCore.generateVoteTransaction(election('0x' + METADATA_HASH), cspProof, new Vote([1]));
      expect(hex(decodeEnvelope(tx).metadataHash)).toEqual(METADATA_HASH);
    });
    it('should leave the metadata hash empty for elections without one', () => {
      const { tx } = VoteCore.generateVoteTransaction(election(), cspProof, new Vote([1]));
      expect(hex(decodeEnvelope(tx).metadataHash)).toEqual('');
    });
    it('should attest the given metadata hash instead of the election one', () => {
      const shown = 'cc'.repeat(32);
      const { tx } = VoteCore.generateVoteTransaction(
        election(METADATA_HASH),
        cspProof,
        new Vote([1]),
        undefined,
        undefined,
        { metadataHash: shown }
      );
      expect(hex(decodeEnvelope(tx).metadataHash)).toEqual(shown);
    });
    it('should leave the metadata hash empty when given an empty one', () => {
      const { tx } = VoteCore.generateVoteTransaction(
        election(METADATA_HASH),
        cspProof,
        new Vote([1]),
        undefined,
        undefined,
        { metadataHash: '' }
      );
      expect(hex(decodeEnvelope(tx).metadataHash)).toEqual('');
    });
    it('should leave the parent metadata hash empty by default', () => {
      const { tx } = VoteCore.generateVoteTransaction(election(METADATA_HASH), cspProof, new Vote([1]));
      expect(hex(decodeEnvelope(tx).parentMetadataHash)).toEqual('');
    });
    it('should attest the given parent metadata hash alongside the election one', () => {
      const parent = 'dd'.repeat(32);
      const { tx } = VoteCore.generateVoteTransaction(
        election(METADATA_HASH),
        cspProof,
        new Vote([1]),
        undefined,
        undefined,
        { parentMetadataHash: '0x' + parent }
      );
      const envelope = decodeEnvelope(tx);
      expect(hex(envelope.metadataHash)).toEqual(METADATA_HASH);
      expect(hex(envelope.parentMetadataHash)).toEqual(parent);
    });
  });
});
