import {
  CAbundle,
  CAWeightCertificate,
  Proof,
  ProofArbo,
  ProofArbo_KeyType,
  ProofArbo_Type,
  ProofCA,
  ProofCA_Type,
  Tx,
  VoteEnvelope,
} from '@vocdoni/proto/vochain';
import { getHex, strip0x } from '../util/common';
import { normalizeVoteWeight } from '../util/weight';
import { arrayify, hexlify } from '@ethersproject/bytes';
import { Buffer } from 'buffer';
import { Asymmetric } from '../util/encryption';
import { CensusType, CspCensus, PublishedElection, Vote } from '../types';
import { CensusTypeEnum } from '../api/election';
import { TransactionCore } from './transaction';
import { CensusProof, CspCensusProof, CspWeightCertificate } from '../services';
import { TxMessage } from '../util/constants';

export type ProcessKeys = {
  encryptionPubKeys: { index: number; key: string }[];
  encryptionPrivKeys?: { index: number; key: string }[];
  commitmentKeys?: { index: number; key: string }[];
  revealKeys?: { index: number; key: string }[];
};

/**
 * The election metadata versions a vote attests to, as hex-encoded hashes ('' for none). The chain rejects the
 * vote unless each matches the current one.
 */
export type VoteMetadataAttestation = {
  /** The metadata hash of the election voted on. Defaults to the `metadataHash` of the election. */
  metadataHash?: string;
  /** The metadata hash of the election's parent, if it has one. Defaults to none. */
  parentMetadataHash?: string;
};

export type VoteValues = Array<number | bigint>;
export type VotePackage = {
  nonce: string;
  votes: VoteValues;
};

export abstract class VoteCore extends TransactionCore {
  /**
   * Cannot be constructed.
   */
  private constructor() {
    super();
  }

  /**
   * Builds a vote transaction.
   *
   * @param election - The election to vote on
   * @param censusProof - The census proof of the voter
   * @param vote - The vote
   * @param processKeys - The election encryption keys, for encrypted elections
   * @param votePackage - A prebuilt vote package, used instead of packaging `vote`
   * @param attestation - The election (and parent election) metadata hashes the vote attests to
   */
  public static generateVoteTransaction(
    election: PublishedElection,
    censusProof: CensusProof | CspCensusProof,
    vote: Vote,
    processKeys?: ProcessKeys,
    votePackage?: Buffer,
    attestation?: VoteMetadataAttestation
  ): { tx: Uint8Array; message: string } {
    if (election.electionType?.anonymous) {
      throw new Error('Anonymous voting is not supported');
    }
    const message = TxMessage.VOTE.replace('{processId}', strip0x(election.id));
    const txData = this.prepareVoteData(election, censusProof, vote, processKeys, votePackage, {
      metadataHash: attestation?.metadataHash ?? election.metadataHash,
      parentMetadataHash: attestation?.parentMetadataHash,
    });
    const voteEnvelope = VoteEnvelope.fromPartial(txData);
    const tx = Tx.encode({
      payload: { $case: 'vote', vote: voteEnvelope },
    }).finish();

    return { tx, message };
  }

  private static prepareVoteData(
    election: PublishedElection,
    censusProof: CensusProof | CspCensusProof,
    vote: Vote,
    processKeys: ProcessKeys,
    generatedVotePackage: Buffer,
    attestation: VoteMetadataAttestation
  ): object {
    try {
      const censusOrigin = election.census instanceof CspCensus ? election.census.censusOrigin : undefined;
      const proof = this.packageSignedProof(election.id, election.census.type, censusProof, censusOrigin);
      // const nonce = hexStringToBuffer(Random.getHex());
      const nonce = Buffer.from(strip0x(getHex()), 'hex');
      const { votePackage, keyIndexes } = this.packageVoteContent(vote.votes, processKeys);

      return {
        proof,
        processId: new Uint8Array(Buffer.from(strip0x(election.id), 'hex')),
        nonce: new Uint8Array(nonce),
        votePackage: new Uint8Array(generatedVotePackage ?? votePackage),
        encryptionKeyIndexes: keyIndexes || [],
        // an empty memo carries no information, so it is omitted from the envelope
        memo: vote.memo ? new Uint8Array(Buffer.from(vote.memo, 'utf8')) : undefined,
        // the chain only accepts the vote if these match the current metadata hashes of the election and its
        // parent, so a vote cast against metadata versions other than the ones the voter was shown is rejected
        metadataHash: this.hashBytes(attestation.metadataHash),
        parentMetadataHash: this.hashBytes(attestation.parentMetadataHash),
      };
    } catch (error) {
      throw new Error(`The poll vote envelope could not be generated: ${error?.message ?? error}`, { cause: error });
    }
  }

  private static hashBytes(hash?: string): Uint8Array | undefined {
    return hash ? new Uint8Array(Buffer.from(strip0x(hash), 'hex')) : undefined;
  }

  /** Packages the given parameters into a proof that can be submitted to the Vochain */
  private static packageSignedProof(
    electionId: string,
    type: CensusType,
    censusProof: CensusProof | CspCensusProof,
    censusOrigin?: CensusTypeEnum | string
  ): Proof {
    if (type == CensusType.WEIGHTED) {
      const proof = censusProof as CensusProof;
      // Check census proof
      if (typeof proof?.proof !== 'string' || !proof?.proof.match(/^(0x)?[0-9a-zA-Z]+$/)) {
        throw new Error('Invalid census proof (must be a hex string)');
      }

      const aProof = ProofArbo.fromPartial({
        siblings: Uint8Array.from(Buffer.from(proof.proof, 'hex')),
        type: ProofArbo_Type.BLAKE2B,
        availableWeight: new Uint8Array(Buffer.from(proof.value, 'hex')),
        keyType: ProofArbo_KeyType.ADDRESS,
      });

      return Proof.fromPartial({
        payload: { $case: 'arbo', arbo: aProof },
      });
    } else if (type == CensusType.CSP) {
      const proof = censusProof as CspCensusProof;

      return Proof.fromPartial({
        payload: { $case: 'ca', ca: this.cspProofCA(electionId, proof, censusOrigin) },
      });
    }
    // else if (censusOrigin.isErc20 || censusOrigin.isErc721 || censusOrigin.isErc1155 || censusOrigin.isErc777) {
    //   // Check census proof
    //   const resolvedProof = resolveEvmProof(censusProof)
    //   if (!resolvedProof) throw new Error("The proof is not valid")
    //
    //   if (typeof resolvedProof == "string") throw new Error("Invalid census proof for an EVM process")
    //   else if (typeof resolvedProof.key != "string" ||
    //       !Array.isArray(resolvedProof.proof) || typeof resolvedProof.value != "string")
    //     throw new Error("Invalid census proof (must be an object)")
    //
    //   let hexValue = resolvedProof.value
    //   if (resolvedProof.value.length % 2 !== 0) {
    //     hexValue = resolvedProof.value.replace("0x", "0x0")
    //   }
    //
    //   const siblings = resolvedProof.proof.map(sibling => new Uint8Array(hexStringToBuffer(sibling)))
    //
    //   const esProof = ProofEthereumStorage.fromPartial({
    //     key: new Uint8Array(hexStringToBuffer(resolvedProof.key)),
    //     value: new Uint8Array(hexStringToBuffer(hexValue)),
    //     siblings: siblings
    //   })
    //
    //   proof.payload = { $case: "ethereumStorage", ethereumStorage: esProof }
    // }
    else {
      throw new Error('This process type is not supported yet');
    }
  }

  /**
   * Builds a `ProofCA` from a `CspCensusProof`. A weight certificate requires ECDSA_BLIND and an
   * OFF_CHAIN_CA_V3_BLIND origin (which requires one); without one the type defaults to ECDSA on
   * V3_ECDSA and to ECDSA_BLIND_PIDSALTED otherwise.
   *
   * @param electionId - The election identifier
   * @param proof - The CSP census proof
   * @param censusOrigin - The election census origin, when known
   */
  public static cspProofCA(electionId: string, proof: CspCensusProof, censusOrigin?: CensusTypeEnum | string): ProofCA {
    const hasCertificate = proof.weightCertificate != null;
    if (censusOrigin === CensusTypeEnum.OFF_CHAIN_CA_V3_BLIND && !hasCertificate) {
      throw new Error(
        'OFF_CHAIN_CA_V3_BLIND elections require the weight certificate returned by cspSign: ' +
          'pass the object returned by cspSign to cspVote instead of a plain signature string'
      );
    }
    if (hasCertificate && censusOrigin != null && censusOrigin !== CensusTypeEnum.OFF_CHAIN_CA_V3_BLIND) {
      throw new Error(`A weight certificate is only valid on OFF_CHAIN_CA_V3_BLIND elections, not on ${censusOrigin}`);
    }

    let type: ProofCA_Type;
    if (proof.proof_type) {
      type = proof.proof_type as unknown as ProofCA_Type;
    } else if (hasCertificate) {
      type = ProofCA_Type.ECDSA_BLIND;
    } else if (censusOrigin === CensusTypeEnum.OFF_CHAIN_CA_V3_ECDSA) {
      type = ProofCA_Type.ECDSA;
    } else {
      type = ProofCA_Type.ECDSA_BLIND_PIDSALTED;
    }
    if (hasCertificate && type !== ProofCA_Type.ECDSA_BLIND) {
      throw new Error('A weight certificate is only valid on an ECDSA_BLIND proof');
    }

    return ProofCA.fromPartial({
      type,
      signature: new Uint8Array(Buffer.from(strip0x(proof.signature), 'hex')),
      bundle: this.cspCaBundle(electionId, proof.address, proof.weight),
      weightCertificate: hasCertificate ? this.encodeWeightCertificate(proof.weightCertificate) : undefined,
    });
  }

  public static cspCaBundle(electionId: string, address: string, weight?: bigint) {
    return CAbundle.fromPartial({
      processId: new Uint8Array(Buffer.from(strip0x(electionId), 'hex')),
      address: new Uint8Array(Buffer.from(strip0x(address), 'hex')),
      // `weight == null` also covers `null`, not just `undefined`: only the absence of a weight means "unweighted"
      voteWeight: weight == null ? undefined : this.encodeVoteWeight(weight),
    });
  }

  /**
   * Encodes a vote weight as minimal-length big-endian bytes, the same encoding Go CSPs produce with
   * `big.Int.Bytes()` (saas-backend, vocdoni-node's testcsp and apiclient).
   *
   * The chain verifies the CSP signature against the marshaled bundle, so for the non-blind proof types,
   * where the CSP builds and signs the bundle itself, the SDK must reproduce the CSP's bytes exactly.
   * The OFF_CHAIN_CA_V2 salt derivation parses the weight as an integer first, so it does not depend on
   * the encoding.
   *
   * @param weight - The vote weight
   */
  public static encodeVoteWeight(weight: bigint): Uint8Array {
    return arrayify(hexlify(normalizeVoteWeight(weight)));
  }

  // The chain requires a 33-byte compressed weight key and a 65-byte signature; Buffer.from(…, 'hex')
  // silently truncates at the first non-hex character, so validate before encoding.
  private static encodeWeightCertificate(certificate: CspWeightCertificate): CAWeightCertificate {
    if (typeof certificate !== 'object' || certificate === null) {
      throw new Error('Invalid weight certificate: expected { weightKey, signature } as returned by cspSign');
    }
    return CAWeightCertificate.fromPartial({
      weightKey: this.decodeWeightCertificateField(certificate.weightKey, 'weightKey', 33),
      signature: this.decodeWeightCertificateField(certificate.signature, 'signature', 65),
    });
  }

  private static decodeWeightCertificateField(value: unknown, name: string, length: number): Uint8Array {
    if (typeof value !== 'string' || !/^(0x)?([0-9a-fA-F]{2})+$/.test(value)) {
      throw new Error(`Invalid weight certificate: ${name} must be a hex string`);
    }
    const bytes = Buffer.from(strip0x(value), 'hex');
    if (bytes.length !== length) {
      throw new Error(`Invalid weight certificate: ${name} must be ${length} bytes, got ${bytes.length}`);
    }
    return new Uint8Array(bytes);
  }

  public static encodeCspCaBundle(bundle: CAbundle) {
    return CAbundle.encode(bundle).finish();
  }

  public static packageVoteContent(votes: VoteValues, processKeys?: ProcessKeys) {
    // produce a 8 byte nonce
    const nonce = getHex().substring(2, 18);

    const payload: VotePackage = {
      nonce,
      votes,
    };
    const strPayload = JSON.stringify(payload);

    if (processKeys && processKeys.encryptionPubKeys && processKeys.encryptionPubKeys.length) {
      // Sort key indexes
      processKeys.encryptionPubKeys.sort((a, b) => a.index - b.index);

      const publicKeys: string[] = [];
      const publicKeysIdx: number[] = [];
      // NOTE: Using all keys by now
      processKeys.encryptionPubKeys.forEach((entry) => {
        publicKeys.push(strip0x(entry.key));
        publicKeysIdx.push(entry.index);
      });

      let votePackage = Asymmetric.encryptRaw(Buffer.from(strPayload), publicKeys[0]);
      for (let i = 1; i < publicKeys.length; i++) {
        votePackage = Asymmetric.encryptRaw(votePackage, publicKeys[i]);
      }
      return { votePackage, keyIndexes: publicKeysIdx };
    } else {
      return { votePackage: Buffer.from(strPayload) };
    }
  }
}
