// The paths the Host serves (its webserver's routes): the page's requests for them go to the Host in the pod (the
// service worker, public/webdsh-sw.js, which has a copy of this test). Everything else is the page's own files.

/** Whether a path of the page's origin is the Host's. */
export function isHostPath(pathname: string): boolean {
	return /^\/(?:api|plugins|connect|open-in-app|inspector)(?:\/|$)/.test(pathname);
}
