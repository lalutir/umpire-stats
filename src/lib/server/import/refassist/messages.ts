// The Dutch text of a refused RefAssist upload.

import { fill } from '../../../i18n/format';
import { nl } from '../../../i18n/nl';
import { MAX_REFASSIST_MB } from '../limits';
import type { RefassistUploadError } from './parse';

export function refassistUploadMessage(error: RefassistUploadError): string {
	return fill(nl.importRefassist.errors[error.code], { mb: MAX_REFASSIST_MB });
}
