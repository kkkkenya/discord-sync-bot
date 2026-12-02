// Web seam for src/agent/models.ts: the Harness picks its model from the user's settings and key files.
// On the web the caller always injects an engine (fauxEngine here, the relay engine in U7).
export const APP_IDENTITY = Object.freeze({
	userAgent: Object.freeze({ custom: "crux-web" }),
	attribution: Object.freeze({ name: "crux", url: "https://crux.engineeringhub.site" }),
});

export interface PiEngine {
	model: unknown;
	streamFn: unknown;
	level?: unknown;
}

export function piEngineFor(_role: string): never {
	throw new Error("The web tutor needs an injected engine; there is no default model.");
}
