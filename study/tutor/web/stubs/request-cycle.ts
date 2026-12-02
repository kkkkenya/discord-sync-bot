// Web seam: the ChatGPT and Claude subscription request cycles (desktop bridges) do not exist on the web.
export function usageWasAdmitted(_usage: object): boolean {
	return true;
}
export type ChatGPTRequestCycle = never;
