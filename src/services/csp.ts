import { Service, ServiceProperties } from './service';
import invariant from 'tiny-invariant';
import { CensusType, CspVote, Election, Vote } from '../types';
import { CspAPI, ICspInfoResponse } from '../api/csp';
import { CensusBlind, getBlindedPayload } from '../util/blind-signing';
import { ProofCA_Type } from '@vocdoni/proto/vochain';
import { normalizeVoteWeight } from '../util/weight';

interface CspServiceProperties {
  info: ICspInfoResponse;
}

type CspServiceParameters = ServiceProperties & CspServiceProperties;

export enum CspProofType {
  ECDSA = ProofCA_Type.ECDSA,
  ECDSA_PIDSALTED = ProofCA_Type.ECDSA_PIDSALTED,
  ECDSA_BLIND = ProofCA_Type.ECDSA_BLIND,
  ECDSA_BLIND_PIDSALTED = ProofCA_Type.ECDSA_BLIND_PIDSALTED,
}

// Map from the string names the CSP wire protocol sends to the numeric enum values the SDK uses.
const CSP_PROOF_TYPE_NAMES: Partial<Record<string, CspProofType>> = {
  ECDSA: CspProofType.ECDSA,
  ECDSA_PIDSALTED: CspProofType.ECDSA_PIDSALTED,
  ECDSA_BLIND: CspProofType.ECDSA_BLIND,
  ECDSA_BLIND_PIDSALTED: CspProofType.ECDSA_BLIND_PIDSALTED,
};

/**
 * A weight certificate returned by a V3 per-election-key CSP: the 33-byte compressed weight key and
 * the 65-byte signature by the election key over the certificate message that binds the weight key
 * to one election and one vote weight. Both are hex strings.
 */
export type CspWeightCertificate = {
  weightKey: string;
  signature: string;
};

/**
 * A CSP signature together with the weight it was signed for (`undefined` if unweighted).
 *
 * The CSP signature is only valid against a bundle built with that exact weight, so `cspSign` returns
 * both and `cspVote` accepts them together: the weight travels with the signature wherever it goes.
 * To send it elsewhere as JSON (bigints are not JSON-serializable), serialize the weight with
 * `weight.toString()`: `cspVote` also accepts the weight as a decimal string.
 *
 * On V3 per-election-key elections the CSP additionally returns `proofType` and `weightCertificate`,
 * which `cspVote` uses automatically so callers don't need to look up the right enum value.
 */
export type CspSignature = {
  signature: string;
  weight?: bigint;
  weightCertificate?: CspWeightCertificate;
  proofType?: CspProofType;
};

/**
 * What `cspVote` accepts as a signature: a `CspSignature` as returned by `cspSign`, or one rebuilt from
 * JSON, where the weight was serialized with `weight.toString()` (or as a safe-integer number).
 */
export type CspSignatureInput = {
  signature: string;
  weight?: bigint | number | string;
  weightCertificate?: CspWeightCertificate;
  proofType?: CspProofType;
};

export class CspService extends Service implements CspServiceProperties {
  public info: ICspInfoResponse;

  /**
   * Instantiate the CSP service.
   *
   * @param params - The service parameters
   */
  constructor(params: Partial<CspServiceParameters>) {
    super();
    Object.assign(this, params);
  }

  static fetchUrlFromElection(election: Election): string {
    invariant(election || election.census.type === CensusType.CSP, 'Election set is not from CSP type');
    return election.census.censusURI;
  }

  setUrlFromElection(election: Election): string {
    return (this.url = CspService.fetchUrlFromElection(election));
  }

  async setInfo(): Promise<ICspInfoResponse> {
    invariant(this.url, 'No CSP URL set');

    return (this.info = await CspAPI.info(this.url));
  }

  async cspStep(electionId: string, stepNumber: number, data: any[], authToken?: string) {
    invariant(this.url, 'No CSP URL set');
    invariant(this.info, 'No CSP information set');

    return CspAPI.step(
      this.url,
      electionId,
      this.info.signatureType[0],
      this.info.authType,
      stepNumber,
      data,
      authToken
    );
  }

  /**
   * Asks the CSP to blind-sign the CA bundle for the given voter.
   *
   * For weighted votes, `weight` MUST match the weight submitted with the vote: the chain verifies the
   * CSP signature against the submitted bundle, which includes the weight. The returned `CspSignature`
   * carries that weight, so passing it as is to `cspVote` builds the vote with it.
   *
   * @param electionId - The election id
   * @param address - The voter address
   * @param token - The token granted by the CSP authentication steps
   * @param weight - The vote weight attested by the CSP
   */
  async cspSign(electionId: string, address: string, token: string, weight?: bigint): Promise<CspSignature> {
    invariant(this.url, 'No CSP URL set');
    invariant(this.info, 'No CSP information set');

    // normalized once, so the blinded bundle and the returned weight share the same value
    const signedWeight = weight == null ? undefined : normalizeVoteWeight(weight);
    const { hexBlinded: blindedPayload, userSecretData } = getBlindedPayload(electionId, token, address, signedWeight);

    const response = await CspAPI.sign(this.url, electionId, this.info.signatureType[0], blindedPayload, token);
    const unblinded = CensusBlind.unblind(response.signature, userSecretData);

    // A V3 per-election-key CSP returns both weightKey and weightCertificate together; having only one
    // of the two is a protocol error.
    const hasKey = response.weightKey != null;
    const hasCert = response.weightCertificate != null;
    if (hasKey !== hasCert) {
      throw new Error('CSP response has weightKey without weightCertificate or vice versa');
    }
    const weightCertificate =
      hasKey && hasCert ? { weightKey: response.weightKey, signature: response.weightCertificate } : undefined;

    let proofType: CspProofType | undefined;
    if (response.proofType != null) {
      proofType = CSP_PROOF_TYPE_NAMES[response.proofType];
      if (proofType == null) {
        throw new Error(`Unknown CSP proof type: ${response.proofType}`);
      }
    }

    return { signature: unblinded, weight: signedWeight, weightCertificate, proofType };
  }

  cspVote(vote: Vote, signature: string | CspSignatureInput, proof_type?: CspProofType, weight?: bigint): CspVote {
    return CspService.cspVote(vote, signature, proof_type, weight);
  }

  /**
   * Builds the `CspVote` to be submitted with the given CSP signature.
   *
   * When `signature` is a `CspSignature` (as returned by `cspSign`) and `weight` is omitted, the vote
   * uses the weight the signature was signed for, since the CSP signature is only valid against a
   * bundle built with that exact weight. Passing a `weight` that conflicts with it throws, rather than
   * silently preferring one of the two values. A plain signature string uses the given `weight` as is.
   *
   * @param vote - The vote to be cast
   * @param signature - The (unblinded) CSP signature, either as returned by `cspSign` or as a hex string
   * @param proof_type - The CSP proof type
   * @param weight - The vote weight; defaults to the weight carried by `signature`, if any
   */
  static cspVote(
    vote: Vote,
    signature: string | CspSignatureInput,
    proof_type?: CspProofType,
    weight?: bigint
  ): CspVote {
    if (typeof signature === 'string') {
      const cspVote = new CspVote(vote.votes, signature, proof_type, weight);
      cspVote.memo = vote.memo;
      return cspVote;
    }
    // a plain Error rather than tiny-invariant, which strips the message in production builds
    if (typeof signature?.signature !== 'string') {
      throw new Error('Invalid CSP signature: expected a hex string or the object returned by cspSign');
    }

    // normalize both sides: a CspSignature rebuilt from JSON may carry the weight as a number or string
    const signedWeight = signature.weight == null ? undefined : normalizeVoteWeight(signature.weight);
    if (weight != null && normalizeVoteWeight(weight) !== signedWeight) {
      throw new Error(
        `Vote weight (${weight}) does not match the weight signed by the CSP (${signedWeight ?? 'none'}). ` +
          'Pass the same weight to cspSign and cspVote, or omit it from cspVote to reuse the signed weight.'
      );
    }

    // prefer the caller's explicit type; fall back to the type the CSP dictated
    const effectiveProofType = proof_type ?? signature.proofType;
    const cspVote = new CspVote(
      vote.votes,
      signature.signature,
      effectiveProofType,
      signedWeight,
      signature.weightCertificate
    );
    cspVote.memo = vote.memo;
    return cspVote;
  }
}
