/** Exit code for a configuration the keeper refuses to run with (#157). */
export const CONFIG_ERROR_EXIT_CODE = 2;

/** Anything that can report the RPC's network passphrase (`rpc.Server` does). */
export interface NetworkSource {
    getNetwork(): Promise<{ passphrase: string }>;
}

/** Thrown when the RPC serves a different network than NETWORK_PASSPHRASE names. */
export class NetworkMismatchError extends Error {
    readonly exitCode = CONFIG_ERROR_EXIT_CODE;
    constructor(
        readonly expected: string,
        readonly actual: string,
    ) {
        super(
            `NETWORK_PASSPHRASE is "${expected}" but the RPC serves "${actual}". ` +
                "Refusing to start: fix STELLAR_RPC_URL or NETWORK_PASSPHRASE so they name the same network.",
        );
        this.name = "NetworkMismatchError";
    }
}

/**
 * Ask the RPC which network it serves and compare it with NETWORK_PASSPHRASE
 * (#157). Signing for one network and submitting to another either fails in
 * confusing ways or, worse, succeeds on the wrong network, so a mismatch is
 * fatal before any transaction is built.
 */
export async function assertSameNetwork(source: NetworkSource, expected: string): Promise<void> {
    const { passphrase } = await source.getNetwork();
    if (passphrase.trim() !== expected.trim()) {
        throw new NetworkMismatchError(expected, passphrase);
    }
}
