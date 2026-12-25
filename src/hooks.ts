// Dutch addresses reach the English route folders (docs/decisions/0013-dutch-urls.md). Runs on the
// server and in the browser; event.url and page.url keep the public address.

import type { Reroute } from '@sveltejs/kit';
import { internalPathname } from '$lib/urls';

export const reroute: Reroute = ({ url }) => internalPathname(url.pathname);
