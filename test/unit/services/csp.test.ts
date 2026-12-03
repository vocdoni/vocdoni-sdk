import { CspProofType, CspService, CspVote, EnvOptions, ICspInfoResponse, Vote, VocdoniSDKClient } from '../../../src';
import { CspAPI } from '../../../src/api/csp';
import { getBlindedPayload } from '../../../src/util/blind-signing';

const ELECTION_ID = '934234098f1c8d4b7d0c73f2f6b0d2b3a2f7b0e1c2d3e4f5a6b7c8d9e0f1a2b3';
const ADDRESS = '0x0000000000000000000000000000000000000001';
const OTHER_ADDRESS = '0x0000000000000000000000000000000000000002';

const CSP_INFO: ICspInfoResponse = {
  title: 'test',
  signatureType: ['ecdsa_blind_pidsalted'],
  authType: 'auth',
  authSteps: [],
};

// the unblinded signature is derived from the voter address, so each voter gets a distinct signature
jest.mock('../../../src/util/blind-signing', () => ({
  getBlindedPayload: jest.fn((_electionId, _token, address) => ({ hexBlinded: 'deadbeef', userSecretData: address })),
  CensusBlind: { unblind: jest.fn((_signature, address) => `unblinded-${address}`) },
}));

jest.mock('../../../src/api/csp', () => ({
  CspAPI: { sign: jest.fn(() => Promise.resolve({ signature: 'blinded-signature' })) },
}));

const mockedSign = jest.mocked(CspAPI.sign);
const mockedGetBlindedPayload = jest.mocked(getBlindedPayload);

const buildService = () => new CspService({ url: 'https://csp.example', info: CSP_INFO });

describe('Csp service unit tests', () => {
  describe('CspService.cspVote (static)', () => {
    it('should forward an explicit weight into the resulting CspVote', () => {
      const vote = CspService.cspVote(new Vote([1]), 'signature', CspProofType.ECDSA_BLIND_PIDSALTED, 42n);
      expect(vote.weight).toEqual(42n);
    });
    it('should leave the weight undefined when none is given', () => {
      const vote = CspService.cspVote(new Vote([1]), 'signature', CspProofType.ECDSA_BLIND_PIDSALTED);
      expect(vote.weight).toBeUndefined();
    });
    it('should convert a safe integer number weight to bigint', () => {
      const vote = CspService.cspVote(new Vote([1]), 'signature', undefined, 5 as unknown as bigint);
      expect(vote.weight).toEqual(5n);
    });
    it('should reject an invalid weight when the vote is built', () => {
      expect(() => CspService.cspVote(new Vote([1]), 'signature', undefined, 0n)).toThrow(
        'Vote weight must be an integer in the range [1, 2^160)'
      );
      expect(() => CspService.cspVote(new Vote([1]), 'signature', undefined, 1.5 as unknown as bigint)).toThrow(
        'Vote weight must be an integer in the range [1, 2^160)'
      );
    });
  });

  describe('CspService.cspSign', () => {
    it('should return the signature together with the signed weight', async () => {
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token', 42n);
      expect(signed).toEqual({ signature: `unblinded-${ADDRESS}`, weight: 42n });
    });

    it('should return an undefined weight when signing unweighted', async () => {
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token');
      expect(signed).toEqual({ signature: `unblinded-${ADDRESS}`, weight: undefined });
    });

    it('should normalize a number weight once and blind the same value it returns', async () => {
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token', 42 as unknown as bigint);
      expect(signed.weight).toEqual(42n);
      expect(mockedGetBlindedPayload).toHaveBeenLastCalledWith(ELECTION_ID, 'token', ADDRESS, 42n);
    });

    it('should reject an invalid weight before contacting the CSP', async () => {
      mockedSign.mockClear();
      await expect(buildService().cspSign(ELECTION_ID, ADDRESS, 'token', 0n)).rejects.toThrow(
        'Vote weight must be an integer in the range [1, 2^160)'
      );
      expect(mockedSign).not.toHaveBeenCalled();
    });
  });

  describe('CspService.cspVote with a CspSignature', () => {
    it('should forward an explicit weight with a plain signature string', () => {
      const vote = buildService().cspVote(new Vote([1]), 'signature', CspProofType.ECDSA_BLIND_PIDSALTED, 7n);
      expect(vote.weight).toEqual(7n);
    });

    it('should reuse the weight carried by the signature returned by cspSign', async () => {
      const service = buildService();
      const signed = await service.cspSign(ELECTION_ID, ADDRESS, 'token', 42n);
      const vote = service.cspVote(new Vote([1]), signed);
      expect(vote.signature).toEqual(`unblinded-${ADDRESS}`);
      expect(vote.weight).toEqual(42n);
    });

    it('should reuse the signed weight on another instance or through the static builder', async () => {
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token', 42n);
      expect(buildService().cspVote(new Vote([1]), signed).weight).toEqual(42n);
      expect(CspService.cspVote(new Vote([1]), signed).weight).toEqual(42n);
    });

    it('should accept an explicit weight that matches the signed one, as bigint or number', async () => {
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token', 42n);
      expect(CspService.cspVote(new Vote([1]), signed, undefined, 42n).weight).toEqual(42n);
      expect(CspService.cspVote(new Vote([1]), signed, undefined, 42 as unknown as bigint).weight).toEqual(42n);
    });

    it('should throw when the explicit weight conflicts with the signed one', async () => {
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token', 42n);
      expect(() => CspService.cspVote(new Vote([1]), signed, undefined, 43n)).toThrow(/42.*43|43.*42/);
    });

    it('should throw when the signature was signed unweighted but a weight is given', async () => {
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token');
      expect(() => CspService.cspVote(new Vote([1]), signed, undefined, 5n)).toThrow();
    });

    it('should treat a null weight like an omitted one', async () => {
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token');
      expect(CspService.cspVote(new Vote([1]), signed, undefined, null).weight).toBeUndefined();
    });

    it('should accept a CspSignature that went through JSON with the weight as a string', async () => {
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token', 42n);
      const restored = JSON.parse(JSON.stringify({ ...signed, weight: signed.weight.toString() }));
      expect(CspService.cspVote(new Vote([1]), restored).weight).toEqual(42n);
      expect(CspService.cspVote(new Vote([1]), restored, undefined, 42n).weight).toEqual(42n);
    });

    it('should normalize a number weight carried by the signature before comparing', () => {
      const signed = { signature: 'signature', weight: 42 as unknown as bigint };
      expect(CspService.cspVote(new Vote([1]), signed, undefined, 42n).weight).toEqual(42n);
      expect(() => CspService.cspVote(new Vote([1]), signed, undefined, 43n)).toThrow(/42.*43|43.*42/);
    });

    it('should reject a CspSignature object passed straight to the CspVote constructor', async () => {
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token', 42n);
      expect(() => new CspVote([1], signed as unknown as string)).toThrow('Invalid CSP signature');
    });

    it('should keep each weight with its signature when voters sign concurrently', async () => {
      const service = buildService();
      const [signedA, signedB] = await Promise.all([
        service.cspSign(ELECTION_ID, ADDRESS, 'tokenA', 1n),
        service.cspSign(ELECTION_ID, OTHER_ADDRESS, 'tokenB', 2n),
      ]);
      expect(service.cspVote(new Vote([1]), signedA).weight).toEqual(1n);
      expect(service.cspVote(new Vote([1]), signedB).weight).toEqual(2n);
    });
  });

  describe('VocdoniSDKClient.cspVote', () => {
    it('should forward the weight to the underlying CspService', () => {
      const client = new VocdoniSDKClient({ env: EnvOptions.DEV });
      const vote = client.cspVote(new Vote([1]), 'signature', CspProofType.ECDSA_BLIND_PIDSALTED, 42n);
      expect(vote.weight).toEqual(42n);
    });

    it('should leave the weight undefined when none is passed', () => {
      const client = new VocdoniSDKClient({ env: EnvOptions.DEV });
      const vote = client.cspVote(new Vote([1]), 'signature');
      expect(vote.weight).toBeUndefined();
    });
  });

  describe('CspService weight certificate', () => {
    const WEIGHT_KEY = '02' + '11'.repeat(32);
    const WEIGHT_CERT = '22'.repeat(65);

    beforeEach(() => {
      mockedSign.mockResolvedValue({
        signature: 'blinded-signature',
        weightKey: WEIGHT_KEY,
        weightCertificate: WEIGHT_CERT,
      } as any);
    });

    afterEach(() => {
      mockedSign.mockResolvedValue({ signature: 'blinded-signature' });
    });

    it('should populate weightCertificate on CspSignature when the server returns both weightKey and weightCertificate', async () => {
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token', 42n);
      expect(signed.weightCertificate).toEqual({ weightKey: WEIGHT_KEY, signature: WEIGHT_CERT });
    });

    it('should leave weightCertificate undefined when the server returns neither', async () => {
      mockedSign.mockResolvedValue({ signature: 'blinded-signature' });
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token', 42n);
      expect(signed.weightCertificate).toBeUndefined();
    });

    it('should propagate weightCertificate from cspSign into cspVote', async () => {
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token', 42n);
      const vote = buildService().cspVote(new Vote([1]), signed);
      expect((vote as CspVote).weightCertificate).toEqual({ weightKey: WEIGHT_KEY, signature: WEIGHT_CERT });
    });

    it('should treat empty weightKey and weightCertificate as absent', async () => {
      mockedSign.mockResolvedValue({ signature: 'blinded-signature', weightKey: '', weightCertificate: '' } as any);
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token');
      expect(signed.weightCertificate).toBeUndefined();
    });

    it('should throw when only weightCertificate is non-empty', async () => {
      mockedSign.mockResolvedValue({
        signature: 'blinded-signature',
        weightKey: '',
        weightCertificate: WEIGHT_CERT,
      } as any);
      await expect(buildService().cspSign(ELECTION_ID, ADDRESS, 'token')).rejects.toThrow(
        'CSP response has weightKey without weightCertificate or vice versa'
      );
    });

    it('should reject an explicit non-ECDSA_BLIND proof_type with a weight certificate', async () => {
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token', 42n);
      expect(() => CspService.cspVote(new Vote([1]), signed, CspProofType.ECDSA_BLIND_PIDSALTED)).toThrow(
        'A weight certificate is only valid on an ECDSA_BLIND proof'
      );
    });

    it('should accept an explicit ECDSA_BLIND proof_type with a weight certificate', async () => {
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token', 42n);
      const vote = CspService.cspVote(new Vote([1]), signed, CspProofType.ECDSA_BLIND);
      expect(vote.proof_type).toBe(CspProofType.ECDSA_BLIND);
    });
  });

  describe('CspService proofType', () => {
    afterEach(() => {
      mockedSign.mockResolvedValue({ signature: 'blinded-signature' });
    });

    it('should populate proofType on CspSignature when the server returns a known type', async () => {
      mockedSign.mockResolvedValue({ signature: 'blinded-signature', proofType: 'ECDSA_BLIND' } as any);
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token');
      expect(signed.proofType).toBe(CspProofType.ECDSA_BLIND);
    });

    it('should leave proofType undefined when the server sends none', async () => {
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token');
      expect(signed.proofType).toBeUndefined();
    });

    it('should throw when the server returns an unknown proof type', async () => {
      mockedSign.mockResolvedValue({ signature: 'blinded-signature', proofType: 'UNKNOWN_TYPE' } as any);
      await expect(buildService().cspSign(ELECTION_ID, ADDRESS, 'token')).rejects.toThrow(
        'Unknown CSP proof type: UNKNOWN_TYPE'
      );
    });

    it('should use the CSP proofType in cspVote when no explicit type is given', async () => {
      mockedSign.mockResolvedValue({ signature: 'blinded-signature', proofType: 'ECDSA' } as any);
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token');
      const vote = CspService.cspVote(new Vote([1]), signed);
      expect(vote.proof_type).toBe(CspProofType.ECDSA);
    });

    it('should treat an empty proofType as absent', async () => {
      mockedSign.mockResolvedValue({ signature: 'blinded-signature', proofType: '' } as any);
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token');
      expect(signed.proofType).toBeUndefined();
    });

    it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])(
      'should throw on the prototype member name %s',
      async (name) => {
        mockedSign.mockResolvedValue({ signature: 'blinded-signature', proofType: name } as any);
        await expect(buildService().cspSign(ELECTION_ID, ADDRESS, 'token')).rejects.toThrow(
          `Unknown CSP proof type: ${name}`
        );
      }
    );

    it('should reject an explicit proof_type that conflicts with the CSP proofType', async () => {
      mockedSign.mockResolvedValue({ signature: 'blinded-signature', proofType: 'ECDSA' } as any);
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token');
      expect(() => CspService.cspVote(new Vote([1]), signed, CspProofType.ECDSA_PIDSALTED)).toThrow(
        'conflicts with the proof type dictated by the CSP'
      );
    });

    it('should accept an explicit proof_type that matches the CSP proofType', async () => {
      mockedSign.mockResolvedValue({ signature: 'blinded-signature', proofType: 'ECDSA' } as any);
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token');
      const vote = CspService.cspVote(new Vote([1]), signed, CspProofType.ECDSA);
      expect(vote.proof_type).toBe(CspProofType.ECDSA);
    });

    it('should use an explicit proof_type when the CSP dictates none', async () => {
      const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token');
      const vote = CspService.cspVote(new Vote([1]), signed, CspProofType.ECDSA_PIDSALTED);
      expect(vote.proof_type).toBe(CspProofType.ECDSA_PIDSALTED);
    });

    it('should propagate all known proof type strings correctly', async () => {
      const cases: [string, CspProofType][] = [
        ['ECDSA', CspProofType.ECDSA],
        ['ECDSA_PIDSALTED', CspProofType.ECDSA_PIDSALTED],
        ['ECDSA_BLIND', CspProofType.ECDSA_BLIND],
        ['ECDSA_BLIND_PIDSALTED', CspProofType.ECDSA_BLIND_PIDSALTED],
      ];
      for (const [name, expected] of cases) {
        mockedSign.mockResolvedValue({ signature: 'blinded-signature', proofType: name } as any);
        const signed = await buildService().cspSign(ELECTION_ID, ADDRESS, 'token');
        expect(signed.proofType).toBe(expected);
      }
    });
  });
});
