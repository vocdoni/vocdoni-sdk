import { Census, CensusType } from './census';
import invariant from 'tiny-invariant';
import { CensusTypeEnum } from '../../api/election';

/**
 * Represents a published census
 */
export class CspCensus extends Census {
  private readonly _censusOrigin?: CensusTypeEnum | string;

  /**
   * Constructs a CSP census
   *
   * @param publicKey - The public
   * @param cspURI - The URI of the CSP server
   * @param censusOrigin - The on-chain census origin, when read from a published election
   */
  public constructor(publicKey: string, cspURI: string, censusOrigin?: CensusTypeEnum | string) {
    invariant(/^(0x)?[0-9a-fA-F]+$/.test(publicKey), 'Public key is missing or invalid');
    try {
      new URL(cspURI);
    } catch (_) {
      invariant(false, 'CSP URI is missing or invalid');
    }
    super(publicKey, cspURI, CensusType.CSP);
    this._censusOrigin = censusOrigin;
  }

  get censusOrigin(): CensusTypeEnum | string | undefined {
    return this._censusOrigin;
  }
}
