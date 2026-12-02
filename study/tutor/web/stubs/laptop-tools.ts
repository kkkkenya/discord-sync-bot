// Web seam for the laptop-only tools (fixplan-j D10): the learner file tools, run_code, the sub-agent jobs, the
// hub and solution tools, show_image, the desktop bridge and the headless figure checker. The synced registries
// import them; server.ts drops them from every agent, so none of these is ever called.
const none = { name: "unavailable_on_web" } as never;

export const readTool = none;
export const lsTool = none;
export const findTool = none;
export const grepTool = none;
export const runCodeTool = none;
export const hubTools = {};
export const solutionTool = none;
export const createShowImageTool = (_ctx: unknown) => none;
export const createReadTool = (_model: unknown) => none;
export const cruxDesktopConnected = (): boolean => false;
export const jobTools = (_ctx: unknown): Record<string, any> => ({ research: none, pdf: none, demo: none, visual: none });
export const proberGraphTools = (_ctx: unknown): Record<string, never> => ({});
export const figureProblems = async (_figure: unknown): Promise<string[]> => [];
export type DemoInput = never;
export type PdfInput = never;
export type ResearchInput = never;
export type VisualInput = never;
export type GraphToolContext = never;
export type JobToolContext = never;
export type ExtractionPipeline = never;
