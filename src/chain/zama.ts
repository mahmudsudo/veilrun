import type { Eip1193Provider } from './walletTypes';

export type ZamaBrowserClient = {
  encrypt(input: {
    values: Array<{ value: number | bigint; type: 'euint8' | 'euint16' }>;
    contractAddress: string;
    userAddress: string;
  }, options?: { timeout?: number; signal?: AbortSignal }): Promise<{ encryptedValues: string[]; inputProof: string }>;
  decryption: {
    decryptValues(values: Array<{ encryptedValue: string; contractAddress: string }>): Promise<Record<string, bigint>>;
  };
};

let cached: { provider: Eip1193Provider; sdk: ZamaBrowserClient } | undefined;

export async function getZamaClient(provider: Eip1193Provider): Promise<ZamaBrowserClient> {
  if (cached?.provider === provider) return cached.sdk;
  const [{ ZamaSDK }, { createConfig }, { web }, { sepolia }] = await Promise.all([
    import('@zama-fhe/sdk'),
    import('@zama-fhe/sdk/ethers'),
    import('@zama-fhe/sdk/web'),
    import('@zama-fhe/sdk/chains'),
  ]);
  const config = createConfig({
    chains: [sepolia],
    ethereum: provider as never,
    relayers: { [sepolia.id]: web() },
  });
  const sdk = new ZamaSDK(config) as unknown as ZamaBrowserClient;
  cached = { provider, sdk };
  return sdk;
}
