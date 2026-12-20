// Bounds of one PDF upload. The request body limit of the server (BODY_SIZE_LIMIT in the
// Dockerfile and docker-compose.yml) must stay above MAX_TOTAL_BYTES plus the multipart overhead.

/** Most files in one upload: the owner's three seasons hold about 260 forms. */
export const MAX_FILES = 300;
/** A feedback form is a few tens of KB; anything above this is not one. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_FILE_MB = MAX_FILE_BYTES / (1024 * 1024);
export const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
