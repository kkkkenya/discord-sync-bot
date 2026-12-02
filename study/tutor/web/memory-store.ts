// The Harness ChatStore port (src/core/ports.ts) over ONE in-memory record (fixplan-j D4). The route loads the
// session row into this, runs the turn, and writes `record` back when `dirty`. Methods that belong to the desktop's
// many-chat file store (create, list, delete) are not used by a turn and fail loudly or return nothing.
interface Rec {
	id: string;
	messages: unknown[];
	[key: string]: unknown;
}

export class MemoryChatStore {
	record: Rec;
	dirty = false;

	constructor(record: Rec) {
		this.record = record;
	}

	getChat(id: string): any {
		return id === this.record.id ? this.record : null;
	}

	listChats(): never[] {
		return [];
	}

	createChat(): never {
		throw new Error("MemoryChatStore holds one session; it cannot create another.");
	}

	deleteChat(): boolean {
		return false;
	}

	private own(id: string): Rec {
		if (id !== this.record.id) throw new Error(`Unknown session ${id}`);
		this.dirty = true;
		return this.record;
	}

	saveMessages(id: string, messages: any[]): void {
		const r = this.own(id);
		r.messages = messages;
		r.updatedAt = new Date().toISOString();
	}

	saveImageSnapshot(id: string, snapshotId: string, image: unknown): void {
		const r = this.own(id);
		r.imageSnapshots = { ...((r.imageSnapshots as object) ?? {}), [snapshotId]: image };
	}

	saveTree(id: string, tree: unknown): void {
		this.own(id).tree = tree;
	}

	appendTurnUsage(id: string, entry: { turnId?: string }): void {
		const r = this.own(id);
		const turns = ((r.turns as Array<{ turnId?: string }>) ?? []).slice();
		if (entry.turnId && turns.some((t) => t.turnId === entry.turnId)) return;
		turns.push(entry);
		r.turns = turns;
	}

	appendExtractionUsage(): void {}

	saveSettings(id: string, settings: unknown): void {
		this.own(id).settings = settings;
	}

	renameChat(id: string, title: string): any {
		const r = this.own(id);
		r.title = title;
		return r;
	}
}
