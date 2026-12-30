// The files the Host's xdg-open is asked for (packages/editor, its Host half): each reaches the editor's Client half,
// loaded into this page, as an event on window.
import { isOpenMessage, OPEN_EVENT, type OpenEventDetail } from "../../packages/editor/src/shared.ts";

/** The page's end of the Host process's IPC channel, as far as this needs it. */
interface HostChannel {
	on(event: "message", listener: (message: unknown) => void): () => void;
}

/**
 * Forwards the Host's requests to open a file until the returned function is called.
 * @param ipc - the Host process's IPC channel.
 * @returns the function that stops forwarding.
 */
export function forwardOpenRequests(ipc: HostChannel): () => void {
	return ipc.on("message", (message) => {
		if (isOpenMessage(message)) dispatchEvent(new CustomEvent<OpenEventDetail>(OPEN_EVENT, { detail: { path: message.path } }));
	});
}
