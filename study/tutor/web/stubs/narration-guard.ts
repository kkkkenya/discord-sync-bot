// Web seam: the narration guard is for Claude subscription models on the desktop. The web tutor never applies it.
export const SEND_TO_USER_DELIVERY_RULE = "";
export function narrationGuardApplies(..._args: unknown[]): boolean {
	return false;
}
export function makeNarrationGuard(): Record<string, never> {
	return {};
}
