// Where the pod runs (execOrigin.ts), as WebCode chooses it (its web/src/pods.ts).
import { Pod } from "@webpodjs/sdk";
import { executionOrigin } from "virtual:webpod";
import { mode } from "./embed";
import { chooseExecutionOrigin } from "./execOrigin";

const params = new URL(location.href).searchParams;

// The build's execution origin, or the one on WebDSH's own site where the build has one (in Safari and on iPhone and
// iPad by default, WEBDSH_EXEC_SAME_SITE): WebPod refuses that one unless told, as its code could then set cookies for
// WebDSH's site. ?execOrigin=same-site|cross-site: for tests only (with ?e2e).
// Embedded in another site's page: the build's, as the top level is that site, of which neither is.
export const execution = chooseExecutionOrigin(__WEBDSH_EXEC_SAME_SITE__, navigator, location.hostname, params.has("e2e") ? params.get("execOrigin") : mode.kind === "page" ? null : "cross-site");
if (execution.sameSite) Pod.allowSameSiteExecutionOrigin = true;
/** The exec-frame.html of the execution origin the pod runs in, where it keeps its files; undefined: this page. */
export const executionFrame = execution.frame ?? executionOrigin ?? undefined;
