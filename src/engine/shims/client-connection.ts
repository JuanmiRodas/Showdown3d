/** Stand-in for the official client's `client-connection.ts` (only `Net` is imported by battle-log.ts). */
export function Net(_uri: string): any {
	return {
		get: () => Promise.reject(new Error('Net is disabled in the 3D engine bundle')),
		post: () => Promise.reject(new Error('Net is disabled in the 3D engine bundle')),
	};
}
