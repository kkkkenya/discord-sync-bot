// Web seam: the send_to_user tool is for Claude subscription models on the desktop.
export function sendToUserApplies(..._args: unknown[]): boolean {
	return false;
}
export const sendToUserTool = { name: "send_to_user" } as never;
